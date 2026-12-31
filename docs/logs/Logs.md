# Logs

Creates, each only when asked, a Log Analytics workspace, a workspace-based Application Insights and a log-archive storage account, and adds the one Entra group allowed to query the logs, a daily ingestion cap outside prd, an Azure Monitor Private Link Scope with its DNS zones, a lifecycle rule that empties the archive, and the workspace id and instrumentation key in Key Vault.

```typescript
import { Logs } from '@drunk-pulumi/azure-components/logs';
```

> **Status:** stable
> **Also created by:** `ResourceBuilder.logsCreate`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: a workspace with App Insights, and one reader.

```typescript
import { RsGroup } from '@drunk-pulumi/azure-components/common';
import { Logs } from '@drunk-pulumi/azure-components/logs';

const rsGroup = new RsGroup('demo').getOutputs();

const logs = new Logs('demo', {
  rsGroup,
  workspace: { enabled: true, appInsightEnabled: true },
  groupMembers: { readOnly: ['<reader object id>'] },
});

export const outputs = logs.getOutputs();
```

## 🏭 Production example

No prd check throws. A prd stack warns when the archive has no Defender; this example turns it on and keeps everything private.

```typescript
const logs = new Logs('demo', {
  rsGroup,
  vaultInfo,                                   // the workspace id and instrumentation key go here
  retentionInDays: 90,
  privateLink: { subnetInfo: { subnetId: '<subnet id>' } }, // query private-only; ingestion stays public
  workspace: { enabled: true, appInsightEnabled: true },
  storage: {
    enabled: true,
    retentionInDays: 365,                      // archive outlives the workspace
    defender: { enabled: true, malwareScanning: { enabled: true } }, // prd: warns without these
  },
  groupMembers: { readOnly: ['<reader group object id>'] },
});
```

## 🧩 Through AppResources / ResourceBuilder

`ResourceBuilder` creates it from `logsCreate`, named `logsCreate.name` or the builder's own name, and passes its `rsGroup` and vault. The component is `rs.logs`; its outputs are in `rs.getOutputs().logs`.

```typescript
const rs = new ResourceBuilder('my-stack', {
  vaultCreate: { groupMembers: { contributor: ['<deployer object id>'] } },
  logsCreate: { workspace: { enabled: true, appInsightEnabled: true } },
});
```

`AppResources` does not create one.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `vaultInfo`) are on the [Common inputs](../types.md) page; `groupRoles` is accepted but not used.

| Input | Type | Default | What it does |
|---|---|---|---|
| `retentionInDays` | `Input<number>` | `30` | Workspace and App Insights retention, and the archive's default. |
| `groupMembers.readOnly` | `Input<string>[]` | — | Members of the readOnly group, the only group allowed to query. |
| `privateLink` | `PrivateEndpointType` | — | Puts the workspace and App Insights behind an Azure Monitor Private Link Scope, and the archive behind a blob private endpoint. `vnetLinks` links every DNS zone to those VNets too. |
| `privateLinkScopedKind` | `'resource' \| 'platformMetrics'` | `'resource'` | `kind` of the workspace and App Insights links in the scope. |
| `workspace.enabled` | `boolean` | — | Creates the workspace and the readOnly group. |
| `workspace.appInsightEnabled` | `boolean` | — | Creates App Insights on the workspace. Needs `workspace.enabled`. |
| `workspace.sku` | `WorkspaceSkuNameEnum` | `'PerGB2018'` | `Free` (existing workspaces only) forces 7-day retention and no cap. |
| `workspace.dailyQuotaGb` | `Input<number>` | prd: `-1` (no cap); else `0.1` | Daily ingestion cap. |
| `workspace.publicNetworkAccessForIngestion` | `'Enabled' \| 'Disabled'` | `'Enabled'` with `privateLink` | Applies to the workspace and App Insights. |
| `workspace.publicNetworkAccessForQuery` | `'Enabled' \| 'Disabled'` | `'Disabled'` with `privateLink` | Applies to the workspace and App Insights. |
| `workspace.disableLocalAuth` | `Input<boolean>` | — | Turns local auth off on the workspace and App Insights; skips the instrumentation key secret and, by default, the archive's shared keys. |
| `workspace.enableLogAccessUsingOnlyResourcePermissions` | `Input<boolean>` | `false` | `true` lets anyone who can read a resource read its logs. |
| `workspace.samplingPercentage` | `Input<number>` | `70` | App Insights sampling. |
| `workspace.immediatePurgeDataOn30Days` | `Input<boolean>` | `true` | Workspace and App Insights. |
| `workspace.enableDataExport` | `Input<boolean>` | — | |
| `storage.enabled` | `boolean` | — | Creates the log-archive [StorageAccount](../storage/StorageAccount.md). |
| `storage.retentionInDays` | `Input<number>` | `retentionInDays`, else `30` | Days before the lifecycle rule deletes archived blobs and their versions. |
| `storage.allowSharedKeyAccess` | `Input<boolean>` | the opposite of `workspace.disableLocalAuth` | Shared keys on the archive. |
| `storage.defender` | `StorageAccountArgs['defender']` | off | Defender for Storage on the archive. |
| `storage.network` | `StorageAccountArgs['network']` | open | Firewall of the archive. Ignored with `privateLink`. |

## 📤 Outputs

What `getOutputs()` returns; each is also a public property. A property is `undefined` when its resource is not created.

| Property | Type | Notes |
|---|---|---|
| `workspace` | `{ id, resourceName, resourceGroupName, customerId }` | |
| `appInsight` | `{ id, resourceName, resourceGroupName, instrumentationKey, connectionString }` | |
| `storage` | `{ id, resourceName, resourceGroupName }` | The archive account |
| `readOnlyGroup` | `{ objectId, displayName }` | Add readers to it |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>-wp` | `operationalinsights:Workspace` | `workspace.enabled` |
| `<name>-ais` | `applicationinsights:Component` | `workspace.enabled` and `workspace.appInsightEnabled` |
| `<name>-LOGS readOnly` [AzRole](../azAd/AzRole.md) | Entra ID group | `workspace.enabled` |
| `<name>-wp-logs-readonly`, `<name>-ais-logs-readonly` | `authorization:RoleAssignment` | with the workspace / App Insights |
| `<name>` [StorageAccount](../storage/StorageAccount.md) | log archive with lifecycle rule `auto-delete-all-containers` | `storage.enabled` |
| `<name>-ampls` | `monitor:PrivateLinkScope` (`Open` access modes) | `privateLink` and `workspace.enabled` |
| `<name>-ampls-wp`, `<name>-ampls-ais` | `monitor:PrivateLinkScopedResource` | with the scope |
| `<name>-ampls-pe` | `network:PrivateEndpoint` (`azuremonitor`) | with the scope |
| four [PrivateDnsZone](../vnet/PrivateDnsZone.md)s | `privatelink.monitor.azure.com`, `privatelink.oms.opinsights.azure.com`, `privatelink.ods.opinsights.azure.com`, `privatelink.agentsvc.azure-automation.net` | with the scope |
| `<name>-ampls-dns` | `network:PrivateDnsZoneGroup` | with the scope |
| `<name>` [VaultSecrets](../vault/VaultSecrets.md) | Key Vault secrets | `vaultInfo` and a workspace |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Daily ingestion cap (`workspace.dailyQuotaGb` unset) | `0.1` GB/day | none (`-1`) |
| Archive: Defender for Storage | silent | **warns** — set `storage.defender.enabled` |
| Archive: blob soft delete and versioning | off | on (see [StorageAccount](../storage/StorageAccount.md)) |

## 🔐 Security and access

- **Who can query:** the readOnly group is the one group this component grants query access to. `enableLogAccessUsingOnlyResourcePermissions` defaults to `false`, so read access to a resource is not enough to read its logs.
- **Network:** with `privateLink`, query defaults to private-only and ingestion to public, on both the workspace and App Insights; your own `publicNetworkAccessFor*` values win. The scope is `Open` so the linked VNets can still reach workspaces outside it. The archive denies the internet, keeps the public endpoint on only for the `AzureServices` bypass, and gets a blob private endpoint.
- **Encryption:** no customer-managed key.
- **Secrets written to the vault** (`vaultInfo` given):
  - `<name>-wp-customerId` — the workspace id, whenever a workspace is created.
  - `<name>-appInsight-key` — the instrumentation key, unless `workspace.disableLocalAuth`.
  - the archive's two account keys, while its shared keys are on (see [StorageAccount](../storage/StorageAccount.md)).

  Names follow the rules on the [VaultSecret](../vault/VaultSecret.md) page: `demo-wp-customerId` is stored as `demo-wp-customerid`.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| readOnly | `ROL <STACK> <NAME>-LOGS READONLY` (only with a workspace) | nothing | `Log Analytics Reader` (workspace, and App Insights when created) | `groupMembers.readOnly` |

The group is never linked to the env `groupRoles` and is not under PIM. There is no contributor group.

## ⚠️ Gotchas and limits

- A storage-only archive has no group, so `groupMembers` does nothing.
- The archive keeps shared keys on by default (and so writes its keys to the vault), because some diagnostic-setting writers can only use the account key. Set `workspace.disableLocalAuth` or `storage.allowSharedKeyAccess: false` to turn them off.
- `workspace.samplingPercentage: 0` becomes `70`.
- App Insights is created with IP masking off: client IPs are stored.
- The four Monitor DNS zones are named after the zone only. Two `Logs` components with `privateLink` in one stack clash.
- `privatelink.blob.core.windows.net` is not among the Monitor zones; add it yourself if AMA/MMA agents in these VNets need agent solution packs.

## 🔗 Reference

- Source: `src/logs/Logs.ts`
- Related: [StorageAccount](../storage/StorageAccount.md), [VaultSecrets](../vault/VaultSecrets.md), [AzRole](../azAd/AzRole.md), [PrivateDnsZone](../vnet/PrivateDnsZone.md), [ResourceBuilder](../ResourceBuilder.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
