import * as pulumi from '@pulumi/pulumi';
import * as redis from '@pulumi/azure-native/redisenterprise';
import * as vnet from '../vnet';

import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { azureEnv, networkGuard } from '../helpers';
import * as types from '../types';

/** The single database a Managed Redis cluster holds; Azure only accepts this name. */
const DATABASE_NAME = 'default';
const PORT = 10000;

export interface ManagedRedisArgs extends CommonBaseArgs {
  /** Defaults to `Balanced_B0`. */
  sku?: { name: pulumi.Input<string> };
  /** Unset: enabled in prd, disabled elsewhere. */
  highAvailability?: boolean;
  /** Defaults to `EnterpriseCluster`. Cannot be changed once the database exists. */
  clusteringPolicy?: 'EnterpriseCluster' | 'OSSCluster';
  /** Access keys are off (Entra ID only) unless this is `true`. */
  enableAccessKeyAuthentication?: boolean;
  additionalUserAssignedIds?: Array<{
    name: string;
    /** The principal object ID of the identity, not its client ID. */
    principalId: pulumi.Input<string>;
  }>;
  network?: Pick<types.NetworkArgs, 'privateLink' | 'publicNetworkAccess'>;
}

/**
 * Azure Managed Redis (`Microsoft.Cache/redisEnterprise`): a cluster with one TLS-only database on port 10000.
 * Writes the same Key Vault secret names as `Redis`. In prd it must be private-link-only.
 */
export class ManagedRedis extends BaseResourceComponent<ManagedRedisArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;
  public privateLink: ReturnType<vnet.PrivateEndpoint['getOutputs']> | undefined;
  /** `password` is the database access key; absent when access-key auth is disabled. */
  public readonly credentials: { host: pulumi.Output<string>; port: string; password?: pulumi.Output<string> };

  constructor(name: string, args: ManagedRedisArgs, opts?: pulumi.ComponentResourceOptions) {
    super('ManagedRedis', name, args, opts);
    networkGuard.assertPrdNetworkRestricted('ManagedRedis', name, args.network, { privateLinkOnly: true });

    const cluster = this.createCluster();
    const database = this.createDatabase(cluster);
    this.createPrivateLink(cluster);
    this.createAccessPolicyAssignments(cluster, database);
    this.credentials = this.getCredentials(cluster, database);
    this.addSecretsToVault();

    this.id = cluster.id;
    this.resourceName = cluster.name;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs & Pick<ManagedRedis, 'privateLink' | 'credentials'> {
    const { id, resourceName, privateLink, credentials } = this;
    return {
      id,
      resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      privateLink,
      credentials,
    };
  }

  private createCluster() {
    const { rsGroup, enableResourceIdentity, defaultUAssignedId, network, sku, highAvailability } = this.args;
    const identityType = defaultUAssignedId
      ? enableResourceIdentity
        ? redis.ManagedServiceIdentityType.SystemAssigned_UserAssigned
        : redis.ManagedServiceIdentityType.UserAssigned
      : redis.ManagedServiceIdentityType.SystemAssigned;

    return new redis.RedisEnterprise(
      this.name,
      {
        ...rsGroup,
        sku: sku ?? { name: 'Balanced_B0' },
        highAvailability: Boolean(highAvailability ?? azureEnv.isPrd)
          ? redis.HighAvailability.Enabled
          : redis.HighAvailability.Disabled,
        minimumTlsVersion: redis.TlsVersion.TlsVersion_1_2,
        publicNetworkAccess: network?.publicNetworkAccess
          ? redis.PublicNetworkAccess.Enabled
          : network?.privateLink
            ? redis.PublicNetworkAccess.Disabled
            : redis.PublicNetworkAccess.Enabled,
        identity:
          enableResourceIdentity || defaultUAssignedId
            ? {
                type: identityType,
                userAssignedIdentities: defaultUAssignedId ? [defaultUAssignedId.id] : undefined,
              }
            : undefined,
      },
      { ...this.opts, parent: this },
    );
  }

  private createDatabase(cluster: redis.RedisEnterprise) {
    const { rsGroup, clusteringPolicy, enableAccessKeyAuthentication } = this.args;
    return new redis.Database(
      this.name,
      {
        resourceGroupName: rsGroup.resourceGroupName,
        clusterName: cluster.name,
        databaseName: DATABASE_NAME,
        clientProtocol: redis.Protocol.Encrypted,
        port: PORT,
        clusteringPolicy: clusteringPolicy ?? redis.ClusteringPolicy.EnterpriseCluster,
        accessKeysAuthentication: enableAccessKeyAuthentication
          ? redis.AccessKeysAuthentication.Enabled
          : redis.AccessKeysAuthentication.Disabled,
      },
      { parent: this, deletedWith: cluster },
    );
  }

  private createPrivateLink(cluster: redis.RedisEnterprise) {
    const { rsGroup, network } = this.args;
    if (!network?.privateLink) return;

    this.privateLink = new vnet.PrivateEndpoint(
      this.name,
      { ...network.privateLink, rsGroup, type: 'managedRedis', resourceInfo: cluster },
      { dependsOn: cluster, parent: this },
    ).getOutputs();
  }

  // Like Redis: an assignment's objectId is treated as immutable, so a change replaces it.
  private createAccessPolicyAssignments(cluster: redis.RedisEnterprise, database: redis.Database) {
    const { rsGroup, defaultUAssignedId, additionalUserAssignedIds = [] } = this.args;
    const identities = defaultUAssignedId
      ? [{ name: 'default-uid', principalId: defaultUAssignedId.principalId }, ...additionalUserAssignedIds]
      : additionalUserAssignedIds;

    identities.forEach(
      (u) =>
        new redis.AccessPolicyAssignment(
          `${this.name}-${u.name}-policy`,
          {
            resourceGroupName: rsGroup.resourceGroupName,
            clusterName: cluster.name,
            databaseName: DATABASE_NAME,
            // Azure accepts only ^[A-Za-z0-9]{1,60}$ here, and Pulumi's autoname would add a dash.
            accessPolicyAssignmentName: u.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 60),
            accessPolicyName: 'default',
            user: { objectId: u.principalId },
          },
          {
            dependsOn: database,
            deletedWith: cluster,
            parent: this,
            replaceOnChanges: ['user.objectId'],
            deleteBeforeReplace: true,
          },
        ),
    );
  }

  private getCredentials(cluster: redis.RedisEnterprise, database: redis.Database): ManagedRedis['credentials'] {
    const { rsGroup, enableAccessKeyAuthentication } = this.args;
    return {
      host: cluster.hostName,
      port: `${PORT}`,
      password: enableAccessKeyAuthentication
        ? pulumi.secret(
            redis.listDatabaseKeysOutput(
              {
                clusterName: cluster.name,
                databaseName: DATABASE_NAME,
                resourceGroupName: rsGroup.resourceGroupName,
              },
              { dependsOn: database },
            ).primaryKey,
          )
        : undefined,
    };
  }

  private addSecretsToVault() {
    // Collected synchronously: registerOutputs() writes them to the vault once, and skips it without `vaultInfo`.
    const { host: h, port, password: key } = this.credentials;
    const userInfo = key ? pulumi.interpolate`:${key}@` : '';
    const passwordPart = key ? pulumi.interpolate`password=${key},` : '';
    const url = pulumi.interpolate`rediss://${userInfo}${h}:${port}`;
    const stackExchange = pulumi.interpolate`${h}:${port},${passwordPart}ssl=True,abortConnect=False`;

    this.addSecrets({
      [`${this.name}-redis-host`]: h,
      [`${this.name}-redis-port`]: port,
      ...(key ? { [`${this.name}-redis-pass`]: key } : {}),
      [`${this.name}-redis-conn-nodejs`]: url,
      [`${this.name}-redis-conn-dotnet`]: stackExchange,
      [`${this.name}-redis-conn-python`]: url,
      [`${this.name}-redis-conn`]: stackExchange,
    });
  }
}
