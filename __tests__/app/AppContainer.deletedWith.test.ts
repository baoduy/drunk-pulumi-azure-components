import * as pulumi from '@pulumi/pulumi';
import { captureResourceParents } from '../testUtils/pulumiParentSpy';

pulumi.runtime.setMocks({
  newResource: (args: pulumi.runtime.MockResourceArgs) => ({
    id: `/subscriptions/s/resourceGroups/rg/providers/x/${args.name}`,
    state: { ...args.inputs, name: args.name },
  }),
  call: (args: pulumi.runtime.MockCallArgs) => args.inputs,
});

import { AppContainerEnv } from '../../src/app/AppContainerEnv';

// deletedWith on the component itself, or on the environment, made Pulumi drop the Container App or Job from
// state without deleting it. Azure does not cascade either: it refuses to delete an environment holding apps.
describe('Container App and Job teardown', () => {
  test('the Container App and Job are deleted explicitly, after the environment depends on them', async () => {
    const { captured, restore } = captureResourceParents();
    try {
      const env = new AppContainerEnv('cae-del', {
        rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
        containerApps: { api: { template: { containers: [{ image: 'nginx' }] } } },
        containerJobs: {
          job: { configuration: { triggerType: 'Manual' }, template: { containers: [{ image: 'nginx' }] } },
        },
      } as any);
      await pulumi.output(env.id).promise();
      for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));

      const types = [
        'drunk:azure:AppContainer',
        'azure-native:app:ContainerApp',
        'drunk:azure:AppJob',
        'azure-native:app:Job',
      ];
      for (const t of types) {
        const regs = captured.filter((c) => c.type === t);
        expect(regs.length).toBeGreaterThan(0);
        regs.forEach((c) => expect(c.opts.deletedWith).toBeUndefined());
      }
    } finally {
      restore();
    }
  }, 15000);
});
