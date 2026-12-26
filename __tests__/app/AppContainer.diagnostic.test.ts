import * as pulumi from '@pulumi/pulumi';

const diagInputs: Record<string, any> = {};
pulumi.runtime.setMocks({
  newResource: (args: pulumi.runtime.MockResourceArgs) => {
    if (args.type === 'azure-native:monitor:DiagnosticSetting') diagInputs[args.name] = args.inputs;
    return {
      id: `/subscriptions/s/resourceGroups/rg/providers/x/${args.name}`,
      state: { ...args.inputs, name: args.name },
    };
  },
  call: (args: pulumi.runtime.MockCallArgs) => args.inputs,
});

import { AppContainer } from '../../src/app/AppContainer';
import { AppJob } from '../../src/app/AppJob';

const base = {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  managedEnvironmentId: '/env',
  template: { containers: [{ image: 'nginx' }] },
};
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

describe('Container App and Job diagnostic setting', () => {
  test('sends AllMetrics to the workspace by default, and the given categories when set', async () => {
    const app = new AppContainer('ca-diag', { ...base, logWorkspace: { id: '/law' } } as any);
    const job = new AppJob('job-diag', {
      ...base,
      configuration: { triggerType: 'Manual' },
      logWorkspace: { id: '/law' },
      metricCategories: [],
      logCategories: ['SomeLogs'],
    } as any);
    new AppContainer('ca-nodiag', base as any);
    await pulumi.all([app.id, job.id]).promise();
    await settle();

    expect(diagInputs['ca-diag-diag']).toMatchObject({
      workspaceId: '/law',
      resourceUri: expect.stringContaining('ca-diag'),
      metrics: [{ category: 'AllMetrics', enabled: true }],
      logs: [],
    });
    expect(diagInputs['job-diag-diag']).toMatchObject({
      workspaceId: '/law',
      logs: [{ category: 'SomeLogs', enabled: true }],
    });
    expect(diagInputs['job-diag-diag'].metrics).toBeUndefined();
    expect(diagInputs['ca-nodiag-diag']).toBeUndefined();
  }, 15000);
});
