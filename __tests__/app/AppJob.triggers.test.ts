import { quietStackHooks } from '../testUtils/pulumiMocks';
import { deploy } from '../sonarCleanup/harness';

/**
 * DRK-3120: the job configuration AppJob sends for each trigger type and its secrets, so the class the SonarCloud
 * cleanup touched keeps its defaults (replica counts, timeouts, container resources).
 */

const JOB = 'azure-native:app:Job';

async function jobInputs(configuration: object, template: object = { containers: [{ image: 'nginx' }] }) {
  const { captured } = await deploy('../../src/app/AppJob', 'AppJob', 'job-test', {
    rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
    managedEnvironmentId: 'cae_id',
    template,
    configuration,
  });
  return captured.find((c) => c.type === JOB)!.inputs;
}

describe('AppJob configuration per trigger type', () => {
  quietStackHooks();

  test('a manual trigger gets 1 completion and 1 parallel replica, a 1800 s timeout and 1 retry by default', async () => {
    const inputs = await jobInputs({ triggerType: 'Manual', manualTriggerConfig: {} });

    expect(inputs.configuration).toEqual({
      triggerType: 'Manual',
      replicaTimeout: 1800,
      replicaRetryLimit: 1,
      manualTriggerConfig: { replicaCompletionCount: 1, parallelism: 1 },
    });
  });

  test('a schedule trigger keeps its cron expression and defaults its replica counts', async () => {
    const inputs = await jobInputs({ triggerType: 'Schedule', scheduleTriggerConfig: { cronExpression: '0 0 * * *' } });

    expect(inputs.configuration.scheduleTriggerConfig).toEqual({
      cronExpression: '0 0 * * *',
      replicaCompletionCount: 1,
      parallelism: 1,
    });
  });

  test('an event trigger keeps its scale rules and the given replica counts', async () => {
    const scale = { minExecutions: 0, maxExecutions: 5 };
    const inputs = await jobInputs({
      triggerType: 'Event',
      eventTriggerConfig: { replicaCompletionCount: 2, parallelism: 3, scale },
    });

    expect(inputs.configuration.eventTriggerConfig).toEqual({ replicaCompletionCount: 2, parallelism: 3, scale });
  });

  test('secrets become job secrets and the container env, with default resources and init container names', async () => {
    const inputs = await jobInputs(
      { triggerType: 'Manual', secrets: [{ name: 'db-pass', value: 's3cret' }] },
      { containers: [{ image: 'nginx' }], initContainers: [{ image: 'busybox' }] },
    );

    expect(inputs.configuration.secrets).toEqual([{ name: 'db-pass', value: 's3cret' }]);
    expect(inputs.template.containers).toEqual([
      {
        name: 'job-test',
        image: 'nginx',
        imageType: 'ContainerImage',
        resources: { cpu: 0.25, memory: '0.5Gi' },
        env: [{ name: 'db-pass', secretRef: 'db-pass' }],
      },
    ]);
    expect(inputs.template.initContainers).toEqual([
      { name: 'job-test-init', image: 'busybox', imageType: 'ContainerImage' },
    ]);
  });
});
