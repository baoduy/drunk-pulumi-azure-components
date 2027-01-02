import * as postgresql from '@pulumi/azure-native/dbforpostgresql';
import * as pulumi from '@pulumi/pulumi';
import { AzRole, UserAssignedIdentity } from '../azAd';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { azureEnv } from '../helpers';
import * as types from '../types';
import * as vnet from '../vnet';
import { convertToIpRange } from './helpers';

export interface PostgresArgs
  extends
    CommonBaseArgs,
    types.WithEncryptionEnabler,
    types.WithNetworkArgs,
    Pick<postgresql.ServerArgs, 'administratorLogin'>,
    Partial<
      Pick<postgresql.ServerArgs, 'storage' | 'maintenanceWindow' | 'backup' | 'highAvailability' | 'availabilityZone'>
    > {
  /** Narrowed from azure-native's Input<string | undefined> so the generated fallback stays a string. */
  administratorLogin?: pulumi.Input<string>;
  version: pulumi.Input<string | postgresql.PostgresMajorVersion>;
  sku: {
    /** The name of postgres: Standard_B2ms,  */
    name: pulumi.Input<string>;
    /**
     * The tier of the particular SKU, e.g. Burstable.
     */
    tier: postgresql.SkuTier;
  };
  enableAzureADAdmin: boolean;
  enablePasswordAuth?: boolean;
  databases?: Array<{ name: string }>;
  /** Members of the server's own Entra admin group. It is never linked to the env `groupRoles`. */
  groupMembers?: types.GroupMembersArgs<'admin'>;
}

export class Postgres extends BaseResourceComponent<PostgresArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;
  public readonly credentials: types.DbCredentialsType;

  constructor(name: string, args: PostgresArgs, opts?: pulumi.ComponentResourceOptions) {
    super('Postgres', name, args, opts);

    const { server, credentials } = this.createPostgres();
    this.createNetwork(server);
    this.enableADAdmin(server);
    this.createDatabases(server, credentials);

    this.id = server.id;
    this.resourceName = server.name;
    // The admin login is the break-glass path, so it is exposed even when password auth is off.
    this.credentials = { ...credentials, password: pulumi.secret(credentials.password) };

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs & { credentials: types.DbCredentialsType } {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      credentials: this.credentials,
    };
  }

  private createPostgres() {
    const {
      rsGroup,
      enableResourceIdentity,
      enableEncryption,
      administratorLogin,
      enableAzureADAdmin,
      enablePasswordAuth,
      network,
      defaultUAssignedId,
    } = this.args;

    const adminLogin = administratorLogin ?? pulumi.interpolate`${this.name}-admin-${this.createRandomString().value}`;
    const password = this.createPassword();
    const encryptionKey = enableEncryption ? this.getEncryptionKey() : undefined;
    const uAssignedId = this.getUAssignedId();
    const availabilityZone = this.args.availabilityZone ?? (azureEnv.isPrd ? '3' : '1');

    const server = new postgresql.Server(
      this.name,
      {
        ...this.args,
        ...rsGroup,

        administratorLogin: adminLogin,
        administratorLoginPassword: password.value,
        storage: this.args.storage ?? { storageSizeGB: 32 },

        // platform limit: postgresql.IdentityType has no SystemAssigned_UserAssigned, and CMK needs a
        // user-assigned identity, so `enableResourceIdentity` attaches `uAssignedId` (the caller's, else
        // one this component creates). CMK opens the gate too, since it references the same identity.
        identity:
          enableResourceIdentity || defaultUAssignedId || encryptionKey?.id
            ? {
                type: postgresql.IdentityType.UserAssigned,
                userAssignedIdentities: pulumi.output(uAssignedId.id).apply((id) => ({ [id]: {} })),
              }
            : undefined,

        dataEncryption: encryptionKey?.id
          ? {
              type: postgresql.DataEncryptionType.AzureKeyVault,
              primaryUserAssignedIdentityId: uAssignedId.id,
              primaryKeyURI: encryptionKey.id,
            }
          : undefined, // { type: 'SystemManaged' },

        maintenanceWindow: this.args.maintenanceWindow ?? {
          customWindow: 'Enabled',
          dayOfWeek: 0, //0 is Sunday
          startHour: 0,
          startMinute: 0,
        },

        authConfig: {
          activeDirectoryAuth: enableAzureADAdmin ? 'Enabled' : 'Disabled',
          passwordAuth: enablePasswordAuth ? 'Enabled' : 'Disabled',
          tenantId: azureEnv.tenantId,
        },

        //Backups stay inside the region by default: geo-redundant backup off in every environment.
        backup: this.args.backup ?? {
          geoRedundantBackup: 'Disabled',
          backupRetentionDays: azureEnv.isPrd ? 30 : 7,
        },

        highAvailability: this.getHighAvailability(availabilityZone),

        availabilityZone,

        network: {
          publicNetworkAccess: network?.privateLink && !network.publicNetworkAccess ? 'Disabled' : 'Enabled',
        },
      },
      {
        ...this.opts,
        parent: this,
      },
    );

    const credentials: types.DbCredentialsType = {
      host: pulumi.interpolate`${server.name}.postgres.database.azure.com`,
      port: '5432',
      username: adminLogin,
      password: password.value,
    };

    this.addSecrets({
      [`${this.name}-postgres-host`]: credentials.host,
      [`${this.name}-postgres-port`]: credentials.port,
      [`${this.name}-postgres-login`]: credentials.username,
      [`${this.name}-postgres-pass`]: credentials.password,
    });

    return { server, credentials };
  }

  private createNetwork(server: postgresql.Server) {
    const { rsGroup, network } = this.args;

    if (network?.allowAllInbound) {
      new postgresql.FirewallRule(
        `${this.name}-firewall-allow-all`,
        {
          ...rsGroup,
          serverName: server.name,
          startIpAddress: '0.0.0.0',
          endIpAddress: '255.255.255.255',
        },
        { dependsOn: server, parent: this },
      );
    } else if (network?.ipRules) {
      pulumi.output(network.ipRules).apply((ips) =>
        convertToIpRange(ips).map(
          (f, i) =>
            new postgresql.FirewallRule(
              `${this.name}-firewall-${i}`,
              {
                ...rsGroup,
                serverName: server.name,
                startIpAddress: f.start,
                endIpAddress: f.end,
              },
              { dependsOn: server, parent: this },
            ),
        ),
      );
    }

    if (network?.privateLink) {
      new vnet.PrivateEndpoint(
        this.name,
        {
          ...network.privateLink,
          rsGroup,
          type: 'postgres',
          resourceInfo: server,
        },
        { dependsOn: server, parent: this },
      );
    }
  }

  /** The server's own Entra admin group, like `AzSql.createAdminGroupRole`. */
  private createAdminGroupRole() {
    const n = this.name.toLowerCase().includes('postgres') ? `${this.name}-ADMIN` : `${this.name}-POSTGRES-ADMIN`;
    const adminGroup = new AzRole(
      n,
      {
        preventDuplicateNames: true,
        description: `The Admin Group for Azure Postgres ${this.name}`,
        members: this.args.groupMembers?.admin,
      },
      { ...this.childOpts, parent: this },
    );

    return adminGroup.getOutputs();
  }

  /** Registers the server's own admin group as its Microsoft Entra administrator when Entra auth is enabled. */
  private enableADAdmin(server: postgresql.Server) {
    const { rsGroup, enableAzureADAdmin } = this.args;
    if (!enableAzureADAdmin) return undefined;

    const adminGroup = this.createAdminGroupRole();

    return new postgresql.AdministratorsMicrosoftEntra(
      this.name,
      {
        ...rsGroup,
        serverName: server.name,
        objectId: adminGroup.objectId,
        principalName: adminGroup.displayName,
        principalType: postgresql.PrincipalType.Group,
        tenantId: azureEnv.tenantId,
      },
      { dependsOn: server, parent: this },
    );
  }

  private createDatabases(server: postgresql.Server, cred: types.DbCredentialsType) {
    const { rsGroup, databases } = this.args;
    if (!databases) return undefined;

    return databases.map((d) => {
      const db = new postgresql.Database(
        `${this.name}-${d.name}`,
        {
          ...rsGroup,
          serverName: server.name,
          databaseName: d.name,
        },
        { dependsOn: server, parent: this },
      );

      // Password auth off means every string below is unusable, so none of them reaches the vault.
      if (this.args.enablePasswordAuth) this.addConnectionStrings(d.name, cred);

      return db;
    });
  }

  private addConnectionStrings(dbName: string, cred: types.DbCredentialsType) {
    // Create connection strings in multiple formats for different platforms
    const connStrings: { [key: string]: pulumi.Input<string> } = {};

    // .NET / ADO.NET format
    connStrings[`${this.name}-${dbName}-postgres-conn-dotnet`] =
      pulumi.interpolate`Host=${cred.host};Database=${dbName};Username=${cred.username};Password=${cred.password};SslMode=Require;Ssl=true;TrustServerCertificate=true`;

    // Node.js / JavaScript URI format
    connStrings[`${this.name}-${dbName}-postgres-conn-nodejs`] =
      pulumi.interpolate`postgresql://${cred.username}:${cred.password}@${cred.host}:${cred.port}/${dbName}?sslmode=require`;

    // Python / psycopg2 format
    //connStrings[`${this.name}-${dbName}-postgres-conn-python`] = pulumi.interpolate`postgresql://${cred.username}:${cred.password}@${cred.host}:${cred.port}/${dbName}`;

    // JDBC / Java format
    //connStrings[`${this.name}-${dbName}-postgres-conn-jdbc`] = pulumi.interpolate`jdbc:postgresql://${cred.host}:${cred.port}/${dbName}?user=${cred.username}&password=${cred.password}&sslmode=require`;

    // Generic/standard format
    connStrings[`${this.name}-${dbName}-postgres-conn`] =
      pulumi.interpolate`Host=${cred.host};Database=${dbName};Username=${cred.username};Password=${cred.password};SslMode=Require;Ssl=true;TrustServerCertificate=true`;

    // Add all connection strings at once
    this.addSecrets(connStrings);
  }

  /** PRD makes non-Burstable servers zone-redundant unless the caller sets `highAvailability`. */
  private getHighAvailability(
    availabilityZone: pulumi.Input<string | undefined>,
  ): postgresql.ServerArgs['highAvailability'] {
    if (this.args.sku?.tier === 'Burstable') return undefined;
    return (
      this.args.highAvailability ??
      (azureEnv.isPrd
        ? {
            mode: 'ZoneRedundant',
            // The standby must sit in a different zone from the primary.
            standbyAvailabilityZone: pulumi.output(availabilityZone).apply((z) => (z === '1' ? '2' : '1')),
          }
        : undefined)
    );
  }

  private getUAssignedId() {
    const { defaultUAssignedId, rsGroup, vaultInfo } = this.args;
    if (defaultUAssignedId) return defaultUAssignedId;

    const uid = new UserAssignedIdentity(this.name, { rsGroup, vaultInfo }, { ...this.childOpts, parent: this });
    // This identity only unwraps the CMK key, so it joins the vault's read-only group, not the env one.
    this.addMemberToVaultRole('readOnly', uid.principalId);
    return uid;
  }
}
