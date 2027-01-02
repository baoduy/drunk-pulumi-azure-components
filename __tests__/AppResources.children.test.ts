import { quietStackHooks } from './testUtils/pulumiMocks';
import { deploy } from './sonarCleanup/harness';

/**
 * DRK-3120: AppResources creates each configured child component as its own child, named after the child's `name`
 * or after AppResources itself. Pins `createChild`, which replaced one ternary per child.
 */
describe('AppResources child components', () => {
  quietStackHooks();

  test('each configured child is parented to AppResources, with its own name or the AppResources name', async () => {
    const { registered } = await deploy('../../src/AppResources', 'AppResources', 'apps', {
      rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
      appConfig: {},
      iotHub: { name: 'hub1', sku: { name: 'S1', capacity: 1 } },
    });
    const children = registered
      .filter((r) => r.type === 'drunk:azure:AppConfig' || r.type === 'drunk:azure:IoTHub')
      .map((r) => ({ type: r.type, name: r.name, parent: (r.parent as any)?.__name }));

    expect(children).toEqual([
      { type: 'drunk:azure:AppConfig', name: 'apps', parent: 'apps' },
      { type: 'drunk:azure:IoTHub', name: 'hub1', parent: 'apps' },
    ]);
  });
});
