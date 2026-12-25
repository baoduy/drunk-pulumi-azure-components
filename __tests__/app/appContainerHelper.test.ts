import * as pulumi from '@pulumi/pulumi';
import { createAzureDevOpsAgentJob, createGitRunnerJob } from '../../src/app/appContainerHelper';

const azp = (placeholder?: boolean) =>
  createAzureDevOpsAgentJob({
    placeholder,
    configuration: {
      organizationUrl: 'https://dev.azure.com/my-org/',
      poolName: 'container-apps',
      azpTokenSecret: { keyVaultUrl: 'https://kv.vault.azure.net/secrets/azp-pat', identity: 'System' },
    },
    container: { image: 'acr.azurecr.io/azure-pipelines-agent:1.0' },
  });

const envNames = (job: ReturnType<typeof azp>) => (job.template.containers[0].env as any[]).map((e) => e.name);

describe('createAzureDevOpsAgentJob', () => {
  test('agent job scales on the azure-pipelines queue and never retries', async () => {
    const job = azp();
    const c = job.configuration;
    expect(c.triggerType).toBe('Event');
    expect(c.replicaRetryLimit).toBe(0);
    const rule = (c.eventTriggerConfig!.scale as any).rules[0];
    expect(rule.type).toBe('azure-pipelines');
    expect(rule.metadata).toEqual({ poolName: 'container-apps', targetPipelinesQueueLength: '1' });
    expect(rule.auth.map((a: any) => a.secretRef)).toEqual(['personal-access-token', 'organization-url']);
    expect(envNames(job)).toEqual(['AZP_TOKEN', 'AZP_URL', 'AZP_POOL']);

    const secrets = c.secrets!;
    expect(secrets[0]).toMatchObject({ name: 'personal-access-token', identity: 'System' });
    const url = await new Promise((r) => pulumi.output(secrets[1].value).apply(r));
    expect(url).toBe('https://dev.azure.com/my-org');
  });

  test('placeholder job is manual, short-lived and registers the placeholder agent', () => {
    const job = azp(true);
    const c = job.configuration;
    expect(c.triggerType).toBe('Manual');
    expect(c.replicaTimeout).toBe(300);
    expect(c.manualTriggerConfig).toEqual({});
    expect(c.eventTriggerConfig).toBeUndefined();
    expect(envNames(job)).toEqual(['AZP_TOKEN', 'AZP_URL', 'AZP_POOL', 'AZP_PLACEHOLDER', 'AZP_AGENT_NAME']);
  });
});

test('createGitRunnerJob never retries a replica', () => {
  const job = createGitRunnerJob({
    configuration: { gitRepoOwner: 'o', gitRepoName: 'r', gitPATSecret: { value: 'x' } },
    container: { image: 'img' },
  });
  expect(job.configuration.replicaRetryLimit).toBe(0);
});
