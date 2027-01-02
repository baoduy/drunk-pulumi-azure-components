import { AppContainerArgs, AppSecretArgs } from './AppContainer';
import * as types from '../types';
import { AppJobArgs } from './AppJob';
import * as pulumi from '@pulumi/pulumi';
import * as inputs from '@pulumi/azure-native/types/input';

export type ContainerAppsArgs = Omit<AppContainerArgs, types.CommonProps | 'managedEnvironmentId'>;
export type ContainerJobsArgs = Omit<AppJobArgs, types.CommonProps | 'managedEnvironmentId'>;

export const createCloudflareTunnelApp = ({
  enableResourceIdentity,
  configuration,
  container,
}: types.WithResourceIdentityFlag & {
  configuration: {
    registries?: pulumi.Input<pulumi.Input<inputs.app.RegistryCredentialsArgs>[]>;
    cloudflareToken: Omit<AppSecretArgs, 'name'>;
  };
  container: {
    image: pulumi.Input<string>;
    resources?: pulumi.Input<inputs.app.ContainerResourcesArgs>;
  };
}): ContainerAppsArgs => {
  return {
    enableResourceIdentity,
    configuration: {
      registries: configuration.registries,
      maxInactiveRevisions: 5,
      activeRevisionsMode: 'Single',
      secrets: [
        {
          ...configuration.cloudflareToken,
          name: 'cf-tunnel-token',
        },
      ],
    },
    template: {
      containers: [
        {
          name: 'cloudflared',
          args: ['tunnel', '--no-autoupdate', 'run', '--token', '$(token)'],
          image: container.image,
          resources: container?.resources,
          env: [
            {
              name: 'token',
              secretRef: 'cf-tunnel-token',
            },
          ],
        },
      ],
    },
  };
};

export const createGitRunnerJob = ({
  enableResourceIdentity,
  configuration,
  container,
}: types.WithResourceIdentityFlag & {
  configuration: {
    gitRepoOwner: pulumi.Input<string>;
    gitRepoName: pulumi.Input<string>;
    registries?: pulumi.Input<pulumi.Input<inputs.app.RegistryCredentialsArgs>[]>;
    gitPATSecret: Omit<AppSecretArgs, 'name'>;
  };
  container: {
    image: pulumi.Input<string>;
    resources?: pulumi.Input<inputs.app.ContainerResourcesArgs>;
  };
}): ContainerJobsArgs => {
  return {
    enableResourceIdentity,
    configuration: {
      registries: configuration.registries,
      triggerType: 'Event',
      // A retried replica reuses an already-consumed registration token and can never register.
      replicaRetryLimit: 0,
      eventTriggerConfig: {
        parallelism: 1,
        replicaCompletionCount: 1,
        scale: {
          minExecutions: 0,
          maxExecutions: 5,
          rules: [
            {
              name: 'github-runner',
              type: 'github-runner',
              metadata: {
                githubAPIURL: 'https://api.github.com',
                owner: configuration.gitRepoOwner,
                runnerScope: 'repo',
                repos: configuration.gitRepoName,
                targetWorkflowQueueLength: '1',
              },
              auth: [
                {
                  triggerParameter: 'personalAccessToken',
                  secretRef: 'github-pat-secret',
                },
              ],
            },
          ],
        },
      },
      secrets: [
        {
          ...configuration.gitPATSecret,
          name: 'github-pat-secret',
        },
      ],
    },
    template: {
      containers: [
        {
          name: 'git-runner',
          image: container.image,
          // https://learn.microsoft.com/en-us/azure/container-apps/containers#allocations
          resources: container.resources ?? { cpu: 2.5, memory: '5.0Gi' },
          env: [
            {
              name: 'GITHUB_PAT',
              secretRef: 'github-pat-secret',
            },
            {
              name: 'GH_URL',
              value: pulumi.interpolate`https://github.com/${configuration.gitRepoOwner}/${configuration.gitRepoName}`,
            },
            {
              name: 'REGISTRATION_TOKEN_API_URL',
              value: pulumi.interpolate`https://api.github.com/repos/${configuration.gitRepoOwner}/${configuration.gitRepoName}/actions/runners/registration-token`,
            },
          ],
        },
      ],
    },
  };
};

/**
 * Self-hosted Azure Pipelines agent as an event-driven Container Apps job (KEDA `azure-pipelines` scaler).
 * https://learn.microsoft.com/en-us/azure/container-apps/tutorial-ci-cd-runners-jobs?pivots=container-apps-jobs-self-hosted-ci-cd-azure-pipelines
 *
 * Pipelines fail on a pool with no agent registered, so also create one job with `placeholder: true`
 * and start it once (`az containerapp job start`): it registers an offline agent and exits.
 * The PAT needs only "Agent Pools (Read & manage)". The image must honour AZP_PLACEHOLDER and run a single job.
 */
export const createAzureDevOpsAgentJob = ({
  enableResourceIdentity,
  configuration,
  container,
  placeholder,
}: types.WithResourceIdentityFlag & {
  configuration: {
    /** e.g. https://dev.azure.com/my-org */
    organizationUrl: pulumi.Input<string>;
    poolName: pulumi.Input<string>;
    registries?: pulumi.Input<pulumi.Input<inputs.app.RegistryCredentialsArgs>[]>;
    azpTokenSecret: Omit<AppSecretArgs, 'name'>;
  };
  container: {
    image: pulumi.Input<string>;
    resources?: pulumi.Input<inputs.app.ContainerResourcesArgs>;
  };
  /** Manual one-shot job that only registers the offline placeholder agent. */
  placeholder?: boolean;
}): ContainerJobsArgs => {
  const env: inputs.app.EnvironmentVarArgs[] = [
    { name: 'AZP_TOKEN', secretRef: 'personal-access-token' },
    { name: 'AZP_URL', secretRef: 'organization-url' },
    { name: 'AZP_POOL', value: configuration.poolName },
  ];
  if (placeholder) {
    env.push({ name: 'AZP_PLACEHOLDER', value: '1' }, { name: 'AZP_AGENT_NAME', value: 'placeholder-agent' });
  }

  return {
    enableResourceIdentity,
    configuration: {
      registries: configuration.registries,
      replicaRetryLimit: 0,
      ...(placeholder
        ? { triggerType: 'Manual', replicaTimeout: 300, manualTriggerConfig: {} }
        : {
            triggerType: 'Event',
            eventTriggerConfig: {
              scale: {
                minExecutions: 0,
                maxExecutions: 10,
                pollingInterval: 30,
                rules: [
                  {
                    name: 'azure-pipelines',
                    type: 'azure-pipelines',
                    metadata: { poolName: configuration.poolName, targetPipelinesQueueLength: '1' },
                    auth: [
                      { triggerParameter: 'personalAccessToken', secretRef: 'personal-access-token' },
                      { triggerParameter: 'organizationURL', secretRef: 'organization-url' },
                    ],
                  },
                ],
              },
            },
          }),
      secrets: [
        { ...configuration.azpTokenSecret, name: 'personal-access-token' },
        {
          name: 'organization-url',
          // The agent and the scaler both break on a trailing slash.
          value: pulumi.output(configuration.organizationUrl).apply(trimTrailingSlashes),
        },
      ],
    },
    template: {
      containers: [
        {
          name: 'azp-agent',
          image: container.image,
          resources: container.resources ?? { cpu: 2, memory: '4.0Gi' },
          env,
        },
      ],
    },
  };
};

/** `url` without its trailing `/` characters; a loop, not `/\/+$/`, so it runs in linear time. */
function trimTrailingSlashes(url: string): string {
  let end = url.length;
  while (url[end - 1] === '/') end--;
  return url.slice(0, end);
}
