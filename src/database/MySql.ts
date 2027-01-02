import * as mysql from '@pulumi/azure-native/dbformysql';
import * as pulumi from '@pulumi/pulumi';
import { AzRole, UserAssignedIdentity } from '../azAd';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { azureEnv } from '../helpers';
import * as types from '../types';
import * as vnet from '../vnet';
import { convertToIpRange } from './helpers';

export interface MySqlArgs
  extends
    CommonBaseArgs,
    types.WithEncryptionEnabler,
    types.WithNetworkArgs,
    Pick<mysql.ServerArgs, 'administratorLogin'>,
    Partial<
      Pick<
        mysql.ServerArgs,
        'version' | 'storage' | 'maintenanceWindow' | 'backup' | 'highAvailability' | 'availabilityZone'
      >
    > {
  /** Narrowed from azure-native's Input<string | undefined> so the generated fallback stays a string. */
  administratorLogin?: pulumi.Input<string>;
  version?: pulumi.Input<string | mysql.ServerVersion>;
  sku: {
    /**
     * The name of the sku, e.g. Standard_D32s_v3.
     */
    name: pulumi.Input<string>;
    /**
     * The tier of the particular SKU, e.g. GeneralPurpose.
     */
    tier: mysql.ServerSkuTier;
  };
  enableAzureADAdmin: boolean;
  databases?: Array<{ name: string }>;
  /** Members of the server's own Entra admin group. It is never linked to the env `groupRoles`. */
  groupMembers?: types.GroupMembersArgs<'admin'>;
}

export class MySql extends BaseResourceComponent<MySqlArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;
  public readonly credentials: types.DbCredentialsType;

  constructor(name: string, args: MySqlArgs, opts?: pulumi.ComponentResourceOptions) {
    super('MySql', name, args, opts);

    const uAssignedId = this.getUAssignedId();
    const { server, credentials } = this.createMySql(uAssignedId);
    this.createNetwork(server);
    this.enableADAdmin(server, uAssignedId);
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

  private createMySql(uid: types.UserAssignedIdentityInputs) {
    const { rsGroup, enableResourceIdentity, enableEncryption, administratorLogin, network, defaultUAssignedId } =
      this.args;

    const adminLogin = administratorLogin ?? pulumi.interpolate`${this.name}-admin-${this.createRandomString().value}`;
    const password = this.createPassword();
    const encryptionKey = enableEncryption ? this.getEncryptionKey() : undefined;
    const availabilityZone = this.args.availabilityZone ?? (azureEnv.isPrd ? '3' : '1');

    const server = new mysql.Server(
      this.name,
      {
        ...this.args,
        ...rsGroup,
        //serverName: this.name,
        administratorLogin: adminLogin,
        administratorLoginPassword: password.value,
        storage: this.args.storage ?? { storageSizeGB: 30 },

        // platform limit: mysql.ManagedServiceIdentityType only offers UserAssigned, so `enableResourceIdentity`
        // attaches `uid` (the caller's, else one this component creates) instead of a system identity.
        // CMK and the Entra admin both need that identity, so they open the gate too.
        identity:
          enableResourceIdentity || defaultUAssignedId || encryptionKey || this.args.enableAzureADAdmin
            ? {
                type: mysql.ManagedServiceIdentityType.UserAssigned,
                userAssignedIdentities: [uid.id],
              }
            : undefined,

        dataEncryption: encryptionKey
          ? {
              type: mysql.DataEncryptionType.AzureKeyVault,
              primaryUserAssignedIdentityId: uid.id,
              primaryKeyURI: encryptionKey.id,
            }
          : undefined, //{ type: mysql.DataEncryptionType.SystemManaged },

        maintenanceWindow:
          this.args.sku.tier !== 'Burstable'
            ? (this.args.maintenanceWindow ?? {
                customWindow: 'Enabled',
                dayOfWeek: 0, //0 is Sunday
                startHour: 0,
                startMinute: 0,
              })
            : undefined,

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
        dependsOn: this.opts?.dependsOn,
        ignoreChanges: this.opts?.ignoreChanges,
        parent: this,
      },
    );

    const credentials: types.DbCredentialsType = {
      host: pulumi.interpolate`${server.name}.mysql.database.azure.com`,
      port: '3306',
      username: adminLogin,
      password: password.value,
    };

    this.addSecrets({
      [`${this.name}-mysql-host`]: credentials.host,
      [`${this.name}-mysql-port`]: credentials.port,
      [`${this.name}-mysql-login`]: credentials.username,
      [`${this.name}-mysql-pass`]: credentials.password,
    });

    return { server, credentials };
  }

  private createNetwork(server: mysql.Server) {
    const { rsGroup, network } = this.args;

    if (network?.allowAllInbound) {
      new mysql.FirewallRule(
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
            new mysql.FirewallRule(
              `${this.name}-firewall-${i}`,
              {
                ...rsGroup,
                //firewallRuleName: `${this.name}-firewall-${i}`,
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
          type: 'mysql',
          resourceInfo: server,
        },
        { dependsOn: server, parent: this },
      );
    }
  }

  /** The server's own Entra admin group, like `AzSql.createAdminGroupRole`. */
  private createAdminGroupRole() {
    const n = this.name.toLowerCase().includes('mysql') ? `${this.name}-ADMIN` : `${this.name}-MYSQL-ADMIN`;
    const adminGroup = new AzRole(
      n,
      {
        preventDuplicateNames: true,
        description: `The Admin Group for Azure MySql ${this.name}`,
        members: this.args.groupMembers?.admin,
      },
      { ...this.childOpts, parent: this },
    );

    return adminGroup.getOutputs();
  }

  private enableADAdmin(server: mysql.Server, uid: types.UserAssignedIdentityInputs) {
    const { rsGroup, enableAzureADAdmin } = this.args;
    if (!enableAzureADAdmin) return undefined;

    const adminGroup = this.createAdminGroupRole();

    return new mysql.AzureADAdministrator(
      this.name,
      {
        ...rsGroup,
        administratorName: 'activeDirectory',
        serverName: server.name,
        login: adminGroup.displayName,
        administratorType: 'ActiveDirectory',
        sid: adminGroup.objectId,
        tenantId: azureEnv.tenantId,
        identityResourceId: uid.id,
      },
      { dependsOn: server, parent: this },
    );
  }

  private createDatabases(server: mysql.Server, cred: types.DbCredentialsType) {
    const { rsGroup, databases } = this.args;
    if (!databases) return undefined;

    return databases.map((d) => {
      const db = new mysql.Database(
        `${this.name}-${d.name}`,
        {
          ...rsGroup,
          serverName: server.name,
          databaseName: d.name,
        },
        { dependsOn: server, parent: this },
      );

      // Create connection strings in multiple formats for different platforms
      const connStrings: { [key: string]: pulumi.Input<string> } = {};

      // .NET / ADO.NET format
      connStrings[`${this.name}-${d.name}-mysql-conn-dotnet`] =
        pulumi.interpolate`Server=${cred.host};Database=${d.name};Uid=${cred.username};Pwd=${cred.password};SslMode=Require;Encrypt=True;TrustServerCertificate=true`;

      // Node.js / JavaScript format
      connStrings[`${this.name}-${d.name}-mysql-conn-nodejs`] =
        pulumi.interpolate`mysql://${cred.username}:${cred.password}@${cred.host}:${cred.port}/${d.name}?ssl=true&tls=true`;

      // Generic/standard format
      connStrings[`${this.name}-${d.name}-mysql-conn`] =
        pulumi.interpolate`Server=${cred.host};Database=${d.name};Uid=${cred.username};Pwd=${cred.password};SslMode=Require;Encrypt=True;TrustServerCertificate=true`;

      // Add all connection strings at once
      this.addSecrets(connStrings);

      return db;
    });
  }

  /** PRD makes non-Burstable servers zone-redundant unless the caller sets `highAvailability`. */
  private getHighAvailability(
    availabilityZone: pulumi.Input<string | undefined>,
  ): mysql.ServerArgs['highAvailability'] {
    if (this.args.sku.tier === 'Burstable') return undefined;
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
