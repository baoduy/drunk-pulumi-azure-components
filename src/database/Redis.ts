import * as pulumi from '@pulumi/pulumi';
import * as redis from '@pulumi/azure-native/redis';
import * as vault from '../vault';
import * as vnet from '../vnet';

import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { convertToIpRange } from './helpers';
import { zoneHelper } from '../helpers';
import * as types from '../types';

/**
 * @deprecated Azure Cache for Redis retires (Basic, Standard and Premium on 30 Sep 2028; Enterprise on 31 Mar 2027).
 * Use `ManagedRedis` / `ManagedRedisArgs` (Azure Managed Redis) instead.
 */
export interface RedisArgs
  extends
    CommonBaseArgs,
    Partial<
      Pick<
        redis.RedisArgs,
        'zones' | 'redisVersion' | 'replicasPerMaster' | 'replicasPerPrimary' | 'tenantSettings' | 'redisConfiguration'
      >
    >,
    Partial<Pick<redis.PatchScheduleArgs, 'scheduleEntries'>> {
  sku: {
    /**
     * The size of the Redis cache to deploy. Valid values: for C (Basic/Standard) family (0, 1, 2, 3, 4, 5, 6), for P (Premium) family (1, 2, 3, 4).
     */
    capacity: pulumi.Input<number>;
    /**
     * The SKU family to use. Valid values: (C, P). (C = Basic/Standard, P = Premium).
     */
    family: 'C' | 'P';
    /**
     * The type of Redis cache to deploy. Valid values: (Basic, Standard, Premium)
     */
    name: 'Basic' | 'Standard' | 'Premium';
  };
  disableAccessKeyAuthentication: boolean;
  additionalUserAssignedIds?: Array<{
    name: string;
    accessPolicy: 'Data Owner' | 'Data Contributor' | 'Data Reader';
    /** The principal object ID of the identity, not its client ID. */
    principalId: pulumi.Input<string>;
  }>;
  network?: Omit<types.NetworkArgs, 'vnetRules'> & {
    subnetId?: pulumi.Input<string>;
    staticIP?: pulumi.Input<string>;
  };
}

/**
 * @deprecated Azure Cache for Redis retires (Basic, Standard and Premium on 30 Sep 2028; Enterprise on 31 Mar 2027).
 * Use `ManagedRedis` (Azure Managed Redis) instead.
 */
export class Redis extends BaseResourceComponent<RedisArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;
  public privateLink: ReturnType<vnet.PrivateEndpoint['getOutputs']> | undefined;
  /** `password` is the primary access key; absent when access-key auth is disabled. */
  public readonly credentials: { host: pulumi.Output<string>; port: string; password?: pulumi.Output<string> };

  constructor(name: string, args: RedisArgs, opts?: pulumi.ComponentResourceOptions) {
    super('Redis', name, args, opts);

    const server = this.createRedis();
    this.createNetwork(server);
    this.createMaintenance(server);
    this.AccessPolicyAssignments(server);
    this.credentials = this.getCredentials(server);
    this.addSecretsToVault();

    this.id = server.id;
    this.resourceName = server.name;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs & {
    privateLink?: ReturnType<vnet.PrivateEndpoint['getOutputs']>;
    credentials: Redis['credentials'];
  } {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      privateLink: this.privateLink,
      credentials: this.credentials,
    };
  }

  private createRedis() {
    const { rsGroup, enableResourceIdentity, network, defaultUAssignedId, ...props } = this.args;

    const sku = props.sku ?? { name: 'Basic', family: 'C', capacity: 0 };
    let identityType: redis.ManagedServiceIdentityType = redis.ManagedServiceIdentityType.SystemAssigned;
    if (defaultUAssignedId)
      identityType = enableResourceIdentity
        ? redis.ManagedServiceIdentityType.SystemAssigned_UserAssigned
        : redis.ManagedServiceIdentityType.UserAssigned;

    return new redis.Redis(
      this.name,
      {
        ...props,
        ...rsGroup,
        sku,
        redisVersion: props.redisVersion ?? '6.0',
        minimumTlsVersion: '1.2',
        enableNonSslPort: false,

        subnetId: network?.subnetId,
        staticIP: network?.staticIP,
        publicNetworkAccess: network?.privateLink && !network.publicNetworkAccess ? 'Disabled' : 'Enabled',

        updateChannel: redis.UpdateChannel.Stable,
        zones: sku.name === 'Premium' ? zoneHelper.getDefaultZones(props.zones) : undefined,

        identity:
          enableResourceIdentity || defaultUAssignedId
            ? {
                type: identityType,
                userAssignedIdentities: defaultUAssignedId ? [defaultUAssignedId.id] : undefined,
              }
            : undefined,
      },
      { ...this.opts, parent: this, ignoreChanges: ['name'] },
    );
  }

  // Azure treats an assignment's objectId as immutable: an in-place change comes back as
  // "InvalidAccessPolicyAssignment ... duplicate entries", so it must be replaced instead.
  private AccessPolicyAssignments(server: redis.Redis) {
    const { rsGroup, defaultUAssignedId, additionalUserAssignedIds } = this.args;
    if (defaultUAssignedId)
      new redis.AccessPolicyAssignment(
        `${this.name}-default-uid-policy`,
        {
          ...rsGroup,
          accessPolicyName: 'Data Contributor',
          cacheName: server.name,
          objectId: defaultUAssignedId.principalId,
          objectIdAlias: defaultUAssignedId.resourceName,
        },
        {
          dependsOn: server,
          deletedWith: server,
          parent: this,
          replaceOnChanges: ['objectId'],
          deleteBeforeReplace: true,
        },
      );

    if (additionalUserAssignedIds) {
      additionalUserAssignedIds.forEach((u) => {
        return new redis.AccessPolicyAssignment(
          `${this.name}-${u.name}-${u.accessPolicy}`,
          {
            ...rsGroup,
            accessPolicyName: u.accessPolicy,
            cacheName: server.name,
            objectId: u.principalId,
            objectIdAlias: u.name,
          },
          {
            dependsOn: server,
            deletedWith: server,
            parent: this,
            replaceOnChanges: ['objectId'],
            deleteBeforeReplace: true,
          },
        );
      });
    }
  }

  private createMaintenance(rds: redis.Redis) {
    const { rsGroup, scheduleEntries } = this.args;

    // Use provided scheduleEntries or default to Sunday maintenance
    const schedule = scheduleEntries ?? [
      {
        dayOfWeek: redis.DayOfWeek.Sunday,
        startHourUtc: 0,
        maintenanceWindow: 'PT5H', // 5 hour maintenance window
      },
    ];

    return new redis.PatchSchedule(
      this.name,
      {
        ...rsGroup,
        name: rds.name,
        default: 'default',
        scheduleEntries: schedule,
      },
      { dependsOn: rds, deletedWith: rds, parent: this },
    );
  }

  private createNetwork(server: redis.Redis) {
    const { rsGroup, network } = this.args;
    const sanitizedName = this.name.replace(/[^a-zA-Z0-9_]/g, '_');

    if (network?.allowAllInbound) {
      new redis.FirewallRule(
        `${sanitizedName}-firewall-allow-all`,
        {
          ...rsGroup,
          ruleName: `${sanitizedName}_firewall_allow_all`,
          cacheName: server.name,
          startIP: '0.0.0.0',
          endIP: '255.255.255.255',
        },
        { dependsOn: server, parent: this },
      );
    } else if (network?.ipRules) {
      pulumi.output(network.ipRules).apply((ips) =>
        convertToIpRange(ips).map((f, i) => {
          return new redis.FirewallRule(
            `${sanitizedName}-firewall-${i}`,
            {
              ...rsGroup,
              ruleName: `${sanitizedName}_firewall_${i}`,
              cacheName: server.name,
              startIP: f.start,
              endIP: f.end,
            },
            { dependsOn: server, parent: this },
          );
        }),
      );
    }

    if (network?.privateLink) {
      this.privateLink = new vnet.PrivateEndpoint(
        this.name,
        {
          ...network.privateLink,
          rsGroup,
          type: 'redis',
          resourceInfo: server,
        },
        { dependsOn: server, parent: this },
      ).getOutputs();
    }
  }

  private getCredentials(server: redis.Redis): Redis['credentials'] {
    const { rsGroup, disableAccessKeyAuthentication } = this.args;
    return {
      host: server.hostName,
      port: '6380',
      password: disableAccessKeyAuthentication
        ? undefined
        : pulumi.secret(
            redis.listRedisKeysOutput({
              name: server.name,
              resourceGroupName: rsGroup.resourceGroupName,
            }).primaryKey,
          ),
    };
  }

  private addSecretsToVault() {
    if (!this.args.vaultInfo) return;

    // Secrets must be collected synchronously: registerOutputs() flushes them to the vault once.
    const { host: h, port, password: key } = this.credentials;
    const secrets: { [key: string]: pulumi.Input<string> } = {
      [`${this.name}-redis-host`]: h,
      [`${this.name}-redis-port`]: port,
    };

    if (!key) {
      secrets[`${this.name}-redis-conn-nodejs`] = pulumi.interpolate`rediss://${h}:6380`;
      secrets[`${this.name}-redis-conn-dotnet`] = pulumi.interpolate`${h}:6380,ssl=True,abortConnect=False`;
      secrets[`${this.name}-redis-conn-python`] = pulumi.interpolate`rediss://${h}:6380`;
      secrets[`${this.name}-redis-conn`] = pulumi.interpolate`${h}:6380,ssl=True,abortConnect=False`;
    } else {
      secrets[`${this.name}-redis-pass`] = key;
      // Node.js / JavaScript format
      secrets[`${this.name}-redis-conn-nodejs`] = pulumi.interpolate`rediss://:${key}@${h}:6380`;
      // .NET / StackExchange.Redis format
      secrets[`${this.name}-redis-conn-dotnet`] =
        pulumi.interpolate`${h}:6380,password=${key},ssl=True,abortConnect=False`;
      // Python format
      secrets[`${this.name}-redis-conn-python`] = pulumi.interpolate`rediss://:${key}@${h}:6380`;
      // Generic format
      secrets[`${this.name}-redis-conn`] = pulumi.interpolate`${h}:6380,password=${key},ssl=True,abortConnect=False`;
    }

    this.addSecrets(secrets);
  }
}
