# AppContainerEnv

Creates an Azure Container Apps managed environment with public network access off by default, a default maintenance window, and — from keyed records — its storages, Dapr components, certificates, Java and .NET components, container apps, jobs and HTTP routes, created in the order they depend on each other.

```typescript
import { AppContainerEnv } from '@drunk-pulumi/azure-components/app';
```

> **Status:** stable
> **Also created by:** `AppResources.appContainerEnv`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack, with one public app.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { AppContainerEnv } from '@drunk-pulumi/azure-components/app';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const env = new AppContainerEnv('apps', {
  rsGroup: rs.rsGroup.getOutputs(),
  publicNetworkAccess: 'Enabled', // the default is 'Disabled'
  containerApps: {
    hello: {
      template: { containers: [{ image: 'mcr.microsoft.com/k8se/quickstart:latest' }] },
      configuration: { ingress: { external: true, targetPort: 80 } },
    },
  },
});

export const outputs = env.getOutputs();
```

## 🏭 Production example

```typescript
const env = new AppContainerEnv('apps', {
  ...rs.getOutputs(),                                                  // rsGroup, vaultInfo, defaultUAssignedId…
  vnetConfiguration: { infrastructureSubnet: { id: '<subnet id>' } }, // prd: VNet-integrated → zoneRedundant defaults to true; internal defaults to true
  logs: { workspace: rs.logs?.getOutputs().workspace },               // app logs to Log Analytics instead of Azure Monitor
  certificates: {
    wildcard: { certificateKeyVaultProperties: { keyVaultUrl: 'https://kv.vault.azure.net/secrets/wildcard' } },
  },
  containerApps: {
    api: {
      template: { containers: [{ image: 'myacr.azurecr.io/api:1.0.0' }] },
      configuration: {
        ingress: { targetPort: 8080, customDomains: [{ name: 'api.example.com', certificateName: 'wildcard' }] },
        secrets: [{ name: 'db-conn', keyVaultUrl: 'https://kv.vault.azure.net/secrets/db-conn/0123' }],
      },
    },
  },
  containerJobs: {
    nightly: {
      template: { containers: [{ image: 'myacr.azurecr.io/batch:1.0.0' }] },
      configuration: { triggerType: 'Schedule', scheduleTriggerConfig: { cronExpression: '0 2 * * *' } },
    },
  },
  httpRoutes: {
    edge: { rules: [{ routes: [{ match: { prefix: '/api' } }], targets: [{ containerApp: 'api' }] }] },
  },
});
```

## 🧩 Through AppResources / ResourceBuilder

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  appContainerEnv: {
    containerApps: { api: { template: { containers: [{ image: 'mcr.microsoft.com/k8se/quickstart:latest' }] } } },
  },
});
```

`AppResources` names the component `appContainerEnv.name`, else the `AppResources` name, and always passes its own `vaultInfo`.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page. `customDomainConfiguration`, `infrastructureResourceGroup`, `peerAuthentication`, `peerTrafficConfiguration`, `daprAIConnectionString` and `daprAIInstrumentationKey` are passed to the environment as given.

| Input | Type | Default | What it does |
|---|---|---|---|
| `publicNetworkAccess` | `string` | `'Disabled'` | Environment public network access. |
| `workloadProfiles` | `WorkloadProfileArgs[]` | one `Consumption` profile named `Consumption` | |
| `zoneRedundant` | `boolean` | `true` in prd when `vnetConfiguration` is set, else `false` | |
| `vnetConfiguration.infrastructureSubnet` | `SubResourceInputs` | — | Subnet for the environment; only its `id` is used. |
| `vnetConfiguration.internal` | `boolean` | `true` | Internal-only environment (no public IP). |
| `vnetConfiguration.platformReservedCidr` / `platformReservedDnsIP` | `string` | — | Passed through. |
| `dapr.connectionString` / `dapr.instrumentationKey` | `string` | — | Dapr telemetry; wins over `daprAIConnectionString` / `daprAIInstrumentationKey`. |
| `logs.workspace` | `WorkspaceInputs` | — | Sends app logs to this Log Analytics workspace (its `customerId`). Without it, logs go to `azure-monitor`. |
| `logs.appInsight` | `AppInsightInputs` | — | Sets the environment's Application Insights connection string. |
| `logs.enableOpenTelemetry` | `boolean` | `false` | Turns on OpenTelemetry logs to `appInsights`. |
| `maintenanceSchedules` | `ScheduledEntryArgs[]` | Sunday, 00:00 UTC, 8 hours | Planned maintenance windows (`weekDay`, `startHourUtc` 0–23, `durationHours` 8–24). |
| `storages` | `Record<string, ManagedEnvironmentStoragePropertiesArgs>` | — | Environment storages; the key is the storage name apps mount with `volumes[].storageName`. |
| `daprComponents` | `Record<string, EnvDaprComponentArgs>` | — | Dapr components; the key is the component name. `resiliency` adds the component's `default` resiliency policy (preview API). |
| `daprSubscriptions` | `Record<string, DaprSubscriptionArgs>` | — | Dapr pub/sub subscriptions (preview API), created after the Dapr components. |
| `certificates` | `Record<string, EnvCertificateArgs>` | — | Uploaded certificates (Key Vault reference or PFX value); the key is the name apps use as `certificateName`. A Key Vault reference without `identity` uses `defaultUAssignedId.id`, else `'System'` when `enableResourceIdentity` is set. |
| `managedCertificates` | `Record<string, ManagedCertificatePropertiesArgs>` | — | Free managed certificates, created after every app and route (see Gotchas). |
| `javaComponents` | `Record<string, JavaComponentArgs>` | — | Managed Java components (Eureka, Config Server, Gateway…); the key is the component name. |
| `dotNetComponents` | `Record<string, DotNetComponentArgs>` | — | Managed .NET components (Aspire Dashboard, preview API). |
| `containerApps` | `Record<string, ContainerAppsArgs>` | — | One [AppContainer](AppContainer.md) per entry; the key is its name. Same inputs as `AppContainer` minus the shared ones and `managedEnvironmentId`. |
| `containerJobs` | `Record<string, ContainerJobsArgs>` | — | One [AppJob](AppJob.md) per entry; the key is its name. Same inputs as `AppJob` minus the shared ones and `managedEnvironmentId`. |
| `httpRoutes` | `Record<string, EnvHttpRouteArgs>` | — | Environment-level HTTP routing, created after the apps. A rule target's `containerApp` may be a `containerApps` key: it resolves to that app's Azure name. `customDomains` work as on [AppContainer](AppContainer.md) (`certificateName`). |

**What each app and job gets from the environment:** `rsGroup`, `vaultInfo`, `groupRoles`, the environment id, `enableResourceIdentity` (unless the entry sets its own) and `defaultUAssignedId` (unless the entry sets its own).

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Environment resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |
| `defaultDomain` | `Output<string>` | Environment default domain |
| `staticIp` | `Output<string>` | Environment static IP |

The apps and jobs it creates are not exposed as outputs.

## 🧱 What it creates

Child names are `<name>-<key>`, except apps and jobs, which are named by their key.

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `azure-native:app:ManagedEnvironment` | always |
| `<name>-maintenance` (config name `default`) | `azure-native:app:MaintenanceConfiguration` | always |
| `<name>-<key>` | `azure-native:app:ManagedEnvironmentsStorage` | per `storages` entry |
| `<name>-<key>` | `azure-native:app:DaprComponent` (+ `DaprComponentResiliencyPolicy` named `default`) | per `daprComponents` entry (policy when `resiliency` is set) |
| `<name>-<key>` | `azure-native:app:DaprSubscription` | per `daprSubscriptions` entry |
| `<name>-<key>` | `azure-native:app:Certificate` | per `certificates` entry |
| `<name>-<key>` | `azure-native:app:JavaComponent` / `DotNetComponent` | per `javaComponents` / `dotNetComponents` entry |
| `<key>` | [AppContainer](AppContainer.md) | per `containerApps` entry, after the environment and every storage, Dapr, certificate and component child |
| `<key>` | [AppJob](AppJob.md) | per `containerJobs` entry, same ordering as apps |
| `<name>-<key>` | `azure-native:app:HttpRouteConfig` | per `httpRoutes` entry, after the apps |
| `<name>-<key>` | `azure-native:app:ManagedCertificate` | per `managedCertificates` entry, after the apps and routes |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| `zoneRedundant` | `false` | `true` when `vnetConfiguration` is set, else `false` |

A value you set always wins. Nothing throws or warns.

## 🔐 Security and access

- **Network:** `publicNetworkAccess` defaults to `'Disabled'`; with `vnetConfiguration`, the environment is internal (no public IP) unless `internal: false`.
- **Identity:** `defaultUAssignedId` gives a user-assigned identity, `enableResourceIdentity` a system-assigned one, both together `SystemAssigned, UserAssigned`. The environment's identity reads Key Vault certificates, so it needs read access to that vault already — this component does not grant it.
- **Encryption:** none added by this component.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- With the default `publicNetworkAccess: 'Disabled'`, external ingress is not reachable from the internet. Set `publicNetworkAccess: 'Enabled'` for a public app.
- A maintenance configuration is always created; without `maintenanceSchedules` it is Sunday from 00:00 UTC for 8 hours.
- The environment is created with `deleteBeforeReplace: true`: a change that replaces it deletes it (and everything in it) first.
- A managed certificate is issued only for a hostname that is already on an app or route. Add the domain there with `bindingType: 'Auto'` and no certificate, and list the managed certificate in `managedCertificates`; the component creates it after the apps and routes.
- Apps and jobs are named by their record key alone, so two `AppContainerEnv` components in one stack cannot use the same `containerApps` / `containerJobs` key.

## 🔗 Reference

- Source: `src/app/AppContainerEnv.ts`
- Related: [AppContainer](AppContainer.md), [AppJob](AppJob.md), [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
