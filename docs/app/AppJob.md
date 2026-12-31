# AppJob

Creates an Azure Container Apps job (manual, scheduled or event-driven) in an existing managed environment, with one replica, one retry and a 30-minute timeout by default, secrets wired to environment variables, and an optional metrics diagnostic setting.

```typescript
import { AppJob } from '@drunk-pulumi/azure-components/app';
```

> **Status:** stable
> **Also created by:** `AppContainerEnv.containerJobs` (and so `AppResources.appContainerEnv.containerJobs`)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack. `env` is an [AppContainerEnv](AppContainerEnv.md).

```typescript
import { AppJob } from '@drunk-pulumi/azure-components/app';

const job = new AppJob('hello-job', {
  rsGroup: rs.rsGroup.getOutputs(),
  managedEnvironmentId: env.id,
  template: { containers: [{ image: 'mcr.microsoft.com/k8se/quickstart-jobs:latest' }] },
  configuration: { triggerType: 'Manual', manualTriggerConfig: {} },
});

export const outputs = job.getOutputs();
```

## 🏭 Production example

```typescript
const job = new AppJob('nightly', {
  ...rs.getOutputs(),               // rsGroup, vaultInfo, defaultUAssignedId…
  managedEnvironmentId: env.id,
  template: { containers: [{ image: 'myacr.azurecr.io/batch:1.0.0' }] },
  configuration: {
    triggerType: 'Schedule',
    scheduleTriggerConfig: { cronExpression: '0 2 * * *' },
    replicaTimeout: 3600,
    secrets: [{ name: 'db-conn', keyVaultUrl: 'https://kv.vault.azure.net/secrets/db-conn/0123' }], // read with defaultUAssignedId
  },
  logWorkspace: { id: '<log analytics workspace id>' }, // AllMetrics diagnostic setting
});
```

## 🧩 Through AppResources / ResourceBuilder

Jobs are usually created as `containerJobs` entries of an [AppContainerEnv](AppContainerEnv.md), directly or through `AppResources.appContainerEnv`. The entry takes the same inputs minus the shared ones and `managedEnvironmentId`.

```typescript
new AppContainerEnv('apps', {
  rsGroup: rs.rsGroup.getOutputs(),
  containerJobs: {
    nightly: {
      template: { containers: [{ image: 'myacr.azurecr.io/batch:1.0.0' }] },
      configuration: { triggerType: 'Schedule', scheduleTriggerConfig: { cronExpression: '0 2 * * *' } },
    },
  },
});
```

### CI runner helpers

`appHelpers` builds ready `containerJobs` entries for self-hosted CI runners:

- **`createGitRunnerJob`** — a GitHub Actions runner: an `Event` job scaled by the KEDA `github-runner` scaler (0–5 executions, one per queued workflow run, repo scope). Your PAT is stored as secret `github-pat-secret` and passed as `GITHUB_PAT`; the job also gets `GH_URL` and `REGISTRATION_TOKEN_API_URL`. `replicaRetryLimit` is `0`, because a retried replica reuses a registration token that is already spent. Default resources: 2.5 CPU, `5.0Gi`.
- **`createAzureDevOpsAgentJob`** — an Azure Pipelines agent: an `Event` job scaled by the KEDA `azure-pipelines` scaler (0–10 executions, polling every 30 seconds). Your PAT is stored as secret `personal-access-token` (`AZP_TOKEN`), the organization URL as `organization-url` (`AZP_URL`, trailing slashes removed), and the pool name goes in `AZP_POOL`. Default resources: 2 CPU, `4.0Gi`. With `placeholder: true` it builds a `Manual` job (300-second timeout) that sets `AZP_PLACEHOLDER=1` and `AZP_AGENT_NAME=placeholder-agent` instead: start it once so the pool has an agent registered. The image must honour `AZP_PLACEHOLDER`.

```typescript
import { AppContainerEnv, appHelpers } from '@drunk-pulumi/azure-components/app';

new AppContainerEnv('runners', {
  rsGroup: rs.rsGroup.getOutputs(),
  containerJobs: {
    gh: appHelpers.createGitRunnerJob({
      configuration: {
        gitRepoOwner: 'my-org',
        gitRepoName: 'my-repo',
        gitPATSecret: { keyVaultUrl: 'https://kv.vault.azure.net/secrets/gh-pat/0123' },
      },
      container: { image: 'myacr.azurecr.io/gh-runner:latest' },
    }),
    azp: appHelpers.createAzureDevOpsAgentJob({
      configuration: {
        organizationUrl: 'https://dev.azure.com/my-org',
        poolName: 'aca',
        azpTokenSecret: { keyVaultUrl: 'https://kv.vault.azure.net/secrets/azp/0123' },
      },
      container: { image: 'myacr.azurecr.io/azp-agent:latest' },
    }),
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page. `workloadProfileName` and `extendedLocation` are passed through.

| Input | Type | Default | What it does |
|---|---|---|---|
| `managedEnvironmentId` | `string` | — (required) | The managed environment the job runs in. |
| `template.containers[]` | `Array<…>` | — (required) | `image` (required), `name` (default: the component name), `args`, `command`, `env`, `probes`, `volumeMounts`, `resources` (default `{ cpu: 0.25, memory: '0.5Gi' }`). |
| `template.containers[].env` | `EnvironmentVarArgs[]` | one `{ name, secretRef }` per `configuration.secrets` entry | When you set `env`, secrets are not mapped for you. |
| `template.initContainers[]` | `Array<…>` | — | `image` (required), `name` (default `<component>-init`), `args`, `command`, `env`, `volumeMounts`, `resources`. |
| `template.volumes` | `VolumeArgs[]` | — | Passed through. |
| `configuration.triggerType` | `'Manual' \| 'Schedule' \| 'Event'` | — (required) | |
| `configuration.replicaTimeout` | `number` | `1800` | Seconds. |
| `configuration.replicaRetryLimit` | `number` | `1` | |
| `configuration.manualTriggerConfig` | `{ replicaCompletionCount?, parallelism? }` | — | When set, both default to `1`. |
| `configuration.scheduleTriggerConfig` | `{ cronExpression, replicaCompletionCount?, parallelism? }` | — | When set, `cronExpression` is required and the other two default to `1`. |
| `configuration.eventTriggerConfig` | `{ replicaCompletionCount?, parallelism?, scale? }` | — | When set, the counts default to `1`; `scale` is passed through. |
| `configuration.registries` | `RegistryCredentialsArgs[]` | — | Passed through. |
| `configuration.secrets[]` | `AppSecretArgs` | — | `name` plus a plain `value` or a `keyVaultUrl`. `identity` defaults to `defaultUAssignedId.id`. |
| `configuration.identitySettings` | `IdentitySettingsArgs[]` | — | Per-identity settings, e.g. limit an identity to the `Init` or `Main` stage. |
| `logWorkspace` / `logStorage` | `{ id }` | — | Destination of a diagnostic setting; without either, none is created. |
| `logCategories` / `metricCategories` | `string[]` | none / `['AllMetrics']` | Replace the default lists. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Job resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |
| `outboundIpAddresses` | `Output<string[]>` | |
| `eventStreamEndpoint` | `Output<string>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `azure-native:app:Job` | always |
| `<name>-diag` (setting name `drunk-diag`) | `azure-native:monitor:DiagnosticSetting` | `logWorkspace` or `logStorage` is set |

## 🌍 dev vs prd

No difference: `AppJob` has no prd-specific defaults, checks or warnings.

## 🔐 Security and access

- **Identity:** `defaultUAssignedId` gives a user-assigned identity, `enableResourceIdentity` a system-assigned one, both together `SystemAssigned, UserAssigned`. Secrets read from Key Vault with `defaultUAssignedId` unless a secret names its own `identity`; this component does not grant that identity vault access.
- **Encryption:** none added by this component.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- `scheduleTriggerConfig` without a `cronExpression` throws at construction.
- The trigger config is not checked against `triggerType`: a `Schedule` job without `scheduleTriggerConfig` is only rejected by Azure.
- Unlike [AppContainer](AppContainer.md), a job gets no `SECRETS_HASH` env var.
- Setting a container's `env` turns off the automatic secret-to-env mapping for that container.

## 🔗 Reference

- Source: `src/app/AppJob.ts`, `src/app/appContainerHelper.ts`
- Related: [AppContainerEnv](AppContainerEnv.md), [AppContainer](AppContainer.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
