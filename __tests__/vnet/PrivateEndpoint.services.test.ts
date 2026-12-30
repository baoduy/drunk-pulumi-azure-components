import { withStack, settle, quietStackHooks } from '../testUtils/pulumiMocks';

/** Group id and DNS zone per `PrivateEndpoint.type`, for the service types no component test reaches. */
describe('PrivateEndpoint — group id and DNS zone per service type', () => {
  quietStackHooks();

  const endpointFor = (args: object) => {
    const loaded = withStack(
      'dev',
      (p) => ({ pulumi: p, PrivateEndpoint: require('../../src/vnet').PrivateEndpoint }),
      () => ({ customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] }),
    );
    const resourceInfo = new loaded.pulumi.CustomResource('test:index:Target', 'svc1', {});
    const subnetInfo = { subnetId: '/subscriptions/s/resourceGroups/rg/providers/x/virtualNetworks/v/subnets/s' };
    const create = () =>
      new loaded.PrivateEndpoint('svc1', { rsGroup: { resourceGroupName: 'rg' }, resourceInfo, subnetInfo, ...args });
    return { ...loaded, create };
  };

  test.each([
    ['azApi', undefined, 'Gateway', 'svc1_id.privatelink.azure-api.net'],
    ['containerapp', undefined, 'containerApps', 'svc1_id.privatelink.azurecontainerapps.io'],
    ['mysql', undefined, 'mysql', 'svc1_id.mysql.database.azure.com'],
    ['signalR', undefined, 'signalr', 'svc1_id.privatelink.service.signalr.net'],
    ['sqlServer', undefined, 'sqlServer', 'svc1_id.privatelink.database.windows.net'],
    ['storage', 'blob', 'blob', 'svc1_id.privatelink.blob.core.windows.net'],
  ])('type %s (storageType %s) → group %s, zone %s', async (type, storageType, groupId, zoneName) => {
    const { pulumi, captured, create } = endpointFor({ type, storageType });
    await settle(pulumi, create().getOutputs().privateEndpoint.id);

    const endpoint = captured.find((c) => c.type === 'azure-native:network:PrivateEndpoint')!;
    expect(endpoint.inputs.privateLinkServiceConnections[0].groupIds).toEqual([groupId]);
    const zones = captured.filter((c) => c.type === 'azure-native:privatedns:PrivateZone');
    expect(zones.map((z) => z.inputs.privateZoneName)).toEqual([zoneName]);
  });

  test.each([
    [
      'storage without storageType',
      { type: 'storage' },
      'Storage type must be specified for storage private endpoints',
    ],
    ['an unknown type', { type: 'nope' }, 'Unsupported private endpoint type: nope'],
  ])('%s → throws before creating the endpoint', async (_l, args, message) => {
    const { captured, create } = endpointFor(args);
    expect(create).toThrow(new Error(message));
    // Let the component's pending registration land on this case's mock monitor before the next case swaps it.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(captured.filter((c) => c.type === 'azure-native:network:PrivateEndpoint')).toEqual([]);
  });
});
