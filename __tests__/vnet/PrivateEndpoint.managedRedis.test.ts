import { withStack, settle, quietStackHooks, registrationOf } from '../testUtils/pulumiMocks';

/**
 * DRK-2601 S7 — private endpoint for Managed Redis.
 *
 * `type: 'managedRedis'` links the endpoint in group `redisEnterprise` and names the DNS zone
 * `privatelink.redis.azure.net`; `type: 'redis'` (Azure Cache for Redis) keeps `redisCache` and
 * `privatelink.redis.cache.windows.net`. The zone is prefixed with the target's name, which the mocks
 * derive from its id (`cache1_id`).
 */

const SUBNET_ID = '/subscriptions/s/resourceGroups/rg/providers/Microsoft.Network/virtualNetworks/vnet/subnets/snet';

describe('S7 — private endpoint for Managed Redis', () => {
  quietStackHooks();

  test.each([
    ['managedRedis', 'redisEnterprise', 'cache1_id.privatelink.redis.azure.net'],
    ['redis', 'redisCache', 'cache1_id.privatelink.redis.cache.windows.net'],
  ])('type %s → group %s, DNS zone %s', async (type, groupId, zoneName) => {
    const { pulumi, PrivateEndpoint, captured } = withStack(
      'dev',
      (p) => ({ pulumi: p, PrivateEndpoint: require('../../src/vnet').PrivateEndpoint }),
      (args) =>
        args.type === 'azure-native:network:PrivateEndpoint'
          ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] }
          : {},
    );
    const target = new pulumi.CustomResource('test:index:Target', 'cache1', {});

    const endpoint = new PrivateEndpoint('cache1', {
      rsGroup: { resourceGroupName: 'rg' },
      type,
      resourceInfo: target,
      subnetInfo: { subnetId: SUBNET_ID },
    });
    await settle(pulumi, endpoint.getOutputs().privateEndpoint.id);

    const link = registrationOf(captured, 'azure-native:network:PrivateEndpoint', 'cache1');
    expect(link.privateLinkServiceConnections).toEqual([
      { name: 'cache1-conn', groupIds: [groupId], privateLinkServiceId: 'cache1_id' },
    ]);
    const zones = captured.filter((c) => c.type === 'azure-native:privatedns:PrivateZone');
    expect(zones.map((z) => z.inputs.privateZoneName)).toEqual([zoneName]);
  });
});
