import { withStack, quietStackHooks } from '../testUtils/pulumiMocks';

/** DRK-2601 rework round 1: the Managed Redis zone comes from the target's `hostName`, so a target without one is refused. */
describe('PrivateEndpoint — managedRedis target without hostName', () => {
  quietStackHooks();

  test('throws at construction, before the endpoint is created', async () => {
    const { pulumi, PrivateEndpoint, captured } = withStack('dev', (p) => ({
      pulumi: p,
      PrivateEndpoint: require('../../src/vnet').PrivateEndpoint,
    }));
    const resourceInfo = new pulumi.CustomResource('test:index:Target', 'mr1', {});

    expect(
      () =>
        new PrivateEndpoint('mr1', {
          rsGroup: { resourceGroupName: 'rg' },
          type: 'managedRedis',
          resourceInfo,
          subnetInfo: { subnetId: 'snet-id' },
        }),
    ).toThrow(new Error("PrivateEndpoint 'mr1': a managedRedis target must have a `hostName` output."));
    // Let the component's pending registration land on this case's mock monitor.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(captured.map((c) => c.type)).not.toContain('azure-native:network:PrivateEndpoint');
  });
});
