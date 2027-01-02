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
  /**
   * Object IDs of Entra users or service principals made Redis users of this cache, each with the `default`
   * access policy (full data access). A group object ID grants nobody: Redis does not support Entra groups, and
   * no Entra group is created. Pass plain-string IDs to keep each Redis user's name stable: an ID only known at
   * deploy time (an Output) is named by its list position (`admin<i>`). An ID listed twice fails the deploy.
   */
  groupMembers?: types.GroupMembersArgs<'admin'>;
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
    const identities = this.getAccessIdentities();

    const cluster = this.createCluster();
    const database = this.createDatabase(cluster);
    this.createPrivateLink(cluster);
    this.createAccessPolicyAssignments(identities, cluster, database);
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
    let identityType: redis.ManagedServiceIdentityType = redis.ManagedServiceIdentityType.SystemAssigned;
    if (defaultUAssignedId)
      identityType = enableResourceIdentity
        ? redis.ManagedServiceIdentityType.SystemAssigned_UserAssigned
        : redis.ManagedServiceIdentityType.UserAssigned;

    return new redis.RedisEnterprise(
      this.name,
      {
        ...rsGroup,
        sku: sku ?? { name: 'Balanced_B0' },
        highAvailability: Boolean(highAvailability ?? azureEnv.isPrd)
          ? redis.HighAvailability.Enabled
          : redis.HighAvailability.Disabled,
        minimumTlsVersion: redis.TlsVersion.TlsVersion_1_2,
        publicNetworkAccess:
          network?.privateLink && !network.publicNetworkAccess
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

  /**
   * The identities that get the `default` access policy, each with the assignment name Azure accepts
   * (`^[A-Za-z0-9]{1,60}$`, compared without case): the default identity, the extra app identities, then each
   * `groupMembers.admin` entry, named after its object ID so removing one admin never renames another.
   * Throws on an empty or shared name, or a plain-string object ID listed twice, before any resource exists. Every
   * object ID is checked again once resolved, and the admin assignments take their object ID from that check.
   */
  private getAccessIdentities() {
    const { defaultUAssignedId, additionalUserAssignedIds = [], groupMembers } = this.args;
    const admins = groupMembers?.admin ?? [];
    const identities = [
      ...(defaultUAssignedId
        ? [{ name: 'default-uid', label: 'defaultUAssignedId', principalId: defaultUAssignedId.principalId }]
        : []),
      ...additionalUserAssignedIds.map((u) => ({ ...u, label: u.name })),
      ...admins.map((principalId, i) => ({
        // shortcut: an unresolved object ID cannot name a resource, so it falls back to its list position;
        // plain-string IDs keep names stable. Upgrade if callers need stable names for Output IDs.
        name: typeof principalId === 'string' ? principalId.replace(/[^A-Za-z0-9]/g, '') : `admin${i}`,
        label: `groupMembers.admin[${i}]`,
        principalId,
      })),
    ].map((u) => ({ ...u, assignmentName: u.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 60) }));

    const firstAdmin = identities.length - admins.length;
    const seen = new Map<string, string>();
    const seenIds = new Map<string, string>();
    for (const [i, { label, assignmentName, principalId }] of identities.entries()) {
      if (!assignmentName)
        throw new Error(
          `ManagedRedis '${this.name}': identity '${label}' has no letter or digit for its access policy assignment name.`,
        );
      if (typeof principalId === 'string') this.trackObjectId(seenIds, label, principalId, i >= firstAdmin);
      const other = seen.get(assignmentName.toLowerCase());
      if (other)
        throw new Error(
          `ManagedRedis '${this.name}': '${other}' and '${label}' give the same access policy assignment name '${assignmentName}'. Rename one of them.`,
        );
      seen.set(assignmentName.toLowerCase(), label);
    }
    const checkedIds = pulumi.all(identities.map((u) => u.principalId)).apply((ids) => {
      const resolved = new Map<string, string>();
      ids.forEach((id, i) => this.trackObjectId(resolved, identities[i].label, id, i >= firstAdmin));
      return ids;
    });
    // Only admin assignments wait on the check: app identity assignments keep their inputs unchanged.
    return identities.map((u, i) => (i >= firstAdmin ? { ...u, principalId: checkedIds.apply((ids) => ids[i]) } : u));
  }

  /**
   * Records an object ID (GUIDs, compared without case) and throws when an admin repeats one already listed.
   * App identities sharing an object ID among themselves stay allowed, as before admins existed.
   */
  private trackObjectId(seen: Map<string, string>, label: string, objectId: string, isAdmin: boolean) {
    const key = objectId.toLowerCase();
    const other = seen.get(key);
    if (other === undefined) seen.set(key, label);
    else if (isAdmin)
      throw new Error(`ManagedRedis '${this.name}': object ID '${objectId}' is listed twice (${other}, ${label}).`);
  }

  // Like Redis: an assignment's objectId is treated as immutable, so a change replaces it.
  private createAccessPolicyAssignments(
    identities: ReturnType<ManagedRedis['getAccessIdentities']>,
    cluster: redis.RedisEnterprise,
    database: redis.Database,
  ) {
    const { rsGroup } = this.args;
    identities.forEach(
      (u) =>
        new redis.AccessPolicyAssignment(
          `${this.name}-${u.name}-policy`,
          {
            resourceGroupName: rsGroup.resourceGroupName,
            clusterName: cluster.name,
            databaseName: DATABASE_NAME,
            accessPolicyAssignmentName: u.assignmentName,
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
