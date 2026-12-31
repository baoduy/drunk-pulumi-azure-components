# AppContainer

Creates an Azure Container App in an existing managed environment, with internal-only ingress and small resource limits by default, secrets wired to environment variables, a new revision whenever a secret changes, and optional built-in authentication, resiliency policy and metrics diagnostics.

```typescript
import { AppContainer } from '@drunk-pulumi/azure-components/app';
```

> **Status:** stable
> **Also created by:** `AppContainerEnv.containerApps` (and so `AppResources.appContainerEnv.containerApps`)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack. `env` is an [AppContainerEnv](AppContainerEnv.md).

```typescript
import { AppContainer } from '@drunk-pulumi/azure-components/app';

const app = new AppContainer('hello', {
  rsGroup: rs.rsGroup.getOutputs(),
  managedEnvironmentId: env.id,
  template: { containers: [{ image: 'mcr.microsoft.com/k8se/quickstart:latest' }] },
  configuration: { ingress: { external: true, targetPort: 80 } },
});

export const fqdn = app.fqdn;
```

## 🏭 Production example

```typescript
const app = new AppContainer('api', {
  ...rs.getOutputs(),               // rsGroup, vaultInfo, defaultUAssignedId…
  managedEnvironmentId: env.id,
  template: {
    containers: [{ image: 'myacr.azurecr.io/api:1.0.0', resources: { cpu: 0.5, memory: '1Gi' } }],
    scale: { minReplicas: 2, maxReplicas: 10 },
  },
  configuration: {
    ingress: { external: false, targetPort: 8080 },                                     // reachable inside the environment only
    registries: [{ server: 'myacr.azurecr.io', identity: rs.defaultUAssignedId?.id }],   // pull with the identity, no registry password
    secrets: [{ name: 'db-conn', keyVaultUrl: 'https://kv.vault.azure.net/secrets/db-conn/0123' }], // versioned Key Vault URL
  },
  logWorkspace: { id: '<log analytics workspace id>' }, // AllMetrics diagnostic setting
});
```

## 🧩 Through AppResources / ResourceBuilder

Container apps are usually created as `containerApps` entries of an [AppContainerEnv](AppContainerEnv.md), directly or through `AppResources.appContainerEnv`. The entry takes the same inputs minus the shared ones and `managedEnvironmentId`.

```typescript
new AppContainerEnv('apps', {
  rsGroup: rs.rsGroup.getOutputs(),
  containerApps: {
    hello: {
      template: { containers: [{ image: 'mcr.microsoft.com/k8se/quickstart:latest' }] },
      configuration: { ingress: { external: true, targetPort: 80 } },
    },
  },
});
```

### Cloudflare tunnel helper

`appHelpers.createCloudflareTunnelApp` returns a ready `containerApps` entry that runs `cloudflared tunnel --no-autoupdate run --token $(token)`. It stores your token as secret `cf-tunnel-token`, maps it to env var `token`, names the container `cloudflared`, and sets `activeRevisionsMode: 'Single'` and `maxInactiveRevisions: 5`. It sets no ingress.

```typescript
import { AppContainerEnv, appHelpers } from '@drunk-pulumi/azure-components/app';

new AppContainerEnv('tunnel', {
  rsGroup: rs.rsGroup.getOutputs(),
  containerApps: {
    cloudflared: appHelpers.createCloudflareTunnelApp({
      configuration: { cloudflareToken: { keyVaultUrl: 'https://kv.vault.azure.net/secrets/cf-token/0123' } },
      container: { image: 'cloudflare/cloudflared:latest' },
    }),
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page. `workloadProfileName` and `extendedLocation` are passed through.

| Input | Type | Default | What it does |
|---|---|---|---|
| `managedEnvironmentId` | `string` | — (required) | The managed environment the app runs in. |
| `template.containers[]` | `Array<…>` | — (required) | `image` (required), `name`, `args`, `command`, `env`, `probes`, `volumeMounts`, `resources`. |
| `template.containers[].name` | `string` | the component name | |
| `template.containers[].resources` | `ContainerResourcesArgs` | `{ cpu: 0.25, memory: '0.5Gi' }` | |
| `template.containers[].env` | `EnvironmentVarArgs[]` | one `{ name, secretRef }` per `configuration.secrets` entry | When you set `env`, secrets are not mapped for you. |
| `template.initContainers[]` | `Array<…>` | — | `image` (required), `name` (default `<component>-init`), `args`, `command`, `env`, `volumeMounts`, `resources`. |
| `template.scale` / `volumes` / `revisionSuffix` | | — | Passed through. |
| `template.serviceBinds[]` | `ServiceBindArgs & { javaComponentName? }` | — | `javaComponentName` resolves to `<environment id>/javaComponents/<name>` when `serviceId` is not set. |
| `template.terminationGracePeriodSeconds` | `number` | `30` | |
| `configuration.activeRevisionsMode` | `ActiveRevisionsMode` | `'Single'` | Only applied when `configuration` is set. |
| `configuration.ingress` | `Partial<IngressArgs> & {…}` | no ingress | When set: `external` defaults to `false`, `targetPort` to `80`, `allowInsecure` to `false`. |
| `configuration.ingress.customDomains[]` | `AppCustomDomainArgs` | — | `certificateName` (an environment certificate) resolves to `<environment id>/certificates/<name>`. With a certificate, `bindingType` defaults to `'SniEnabled'`. |
| `configuration.dapr` | `Partial<DaprArgs> & { enabled? }` | Dapr off | Dapr is configured only when `enabled: true`. |
| `configuration.registries` | `RegistryCredentialsArgs[]` | — | Passed through. |
| `configuration.secrets[]` | `AppSecretArgs` | — | `name` plus a plain `value` or a `keyVaultUrl`. `identity` defaults to `defaultUAssignedId.id`. |
| `configuration.maxInactiveRevisions` | `number` | — | Passed through. |
| `authConfig` | `ContainerAppsAuthConfigArgs` | — | Built-in authentication (Easy Auth), created as the app's `current` auth config. |
| `resiliency` | `AppResiliencyArgs` | — | Service-discovery resiliency (preview API), created as the app's `default` policy. |
| `logWorkspace` / `logStorage` | `{ id }` | — | Destination of a diagnostic setting; without either, none is created. |
| `logCategories` / `metricCategories` | `string[]` | none / `['AllMetrics']` | Replace the default lists. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Container app resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |
| `fqdn` | `Output<string \| undefined>` | Ingress FQDN; `undefined` without ingress |
| `latestRevisionName` | `Output<string>` | |
| `outboundIpAddresses` | `Output<string[]>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `azure-native:app:ContainerApp` | always |
| `<name>-auth` (config name `current`) | `azure-native:app:ContainerAppsAuthConfig` | `authConfig` is set |
| `<name>-resiliency` (policy name `default`) | `azure-native:app:AppResiliency` | `resiliency` is set |
| `<name>-diag` (setting name `drunk-diag`) | `azure-native:monitor:DiagnosticSetting` | `logWorkspace` or `logStorage` is set |

## 🌍 dev vs prd

No difference: `AppContainer` has no prd-specific defaults, checks or warnings.

## 🔐 Security and access

- **Ingress:** internal-only (`external: false`) and HTTPS-only (`allowInsecure: false`) unless you set otherwise.
- **Identity:** `defaultUAssignedId` gives a user-assigned identity, `enableResourceIdentity` a system-assigned one, both together `SystemAssigned, UserAssigned`. Secrets read from Key Vault with `defaultUAssignedId` unless a secret names its own `identity`; this component does not grant that identity vault access.
- **Secret rollout:** when `configuration.secrets` is set, every container gets an extra env var `SECRETS_HASH` (a hash of the secret values and Key Vault URLs), so changing a secret starts a new revision.
- **Encryption:** none added by this component.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- `SECRETS_HASH` follows a Key Vault secret only through its URL. With an unversioned `keyVaultUrl`, a new secret version in the vault does not start a new revision.
- Setting a container's `env` turns off the automatic secret-to-env mapping for that container; add `{ name, secretRef }` entries yourself.
- Without `configuration`, the app gets no ingress, no secrets and no revision-mode setting.
- `authConfig` and `resiliency` are deleted with the app (`deletedWith`).

## 🔗 Reference

- Source: `src/app/AppContainer.ts`, `src/app/appContainerHelper.ts`
- Related: [AppContainerEnv](AppContainerEnv.md), [AppJob](AppJob.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
