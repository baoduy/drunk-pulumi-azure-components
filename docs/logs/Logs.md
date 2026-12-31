# Logs

`Logs` creates an optional Log Analytics workspace, App Insights and/or log-archive storage account, and the one Entra group allowed to query the workspace and App Insights.

```typescript
import { Logs } from '@drunk-pulumi/azure-components/logs';
```

## 🚀 Usage

```typescript
import { Logs } from '@drunk-pulumi/azure-components/logs';
import { RsGroup } from '@drunk-pulumi/azure-components/common';

const rsGroup = new RsGroup('demo').getOutputs();

const logs = new Logs('demo', {
  rsGroup,
  workspace: { enabled: true, appInsightEnabled: true },
  groupMembers: { readOnly: ['<reader object id>'] },
});

export const workspaceId = logs.getOutputs().workspace?.id;
```

- Nothing is created unless asked: `workspace.enabled`, `storage.enabled` and `workspace.appInsightEnabled` each gate their own resource.
- `workspace.sku` left out resolves to `PerGB2018`. A non-PRD stack then caps ingestion at `workspace.dailyQuotaGb` (default `0.1` GB/day); a PRD stack defaults to an unlimited cap (`-1`). `sku: 'Free'` is still accepted for an existing workspace and forces 7-day retention with no cap.
- The readOnly group (`<name>-LOGS READONLY`) is the only way to query the workspace or App Insights by default: `workspace.enableLogAccessUsingOnlyResourcePermissions` defaults to `false`, so being able to read the resource itself is not enough on its own.
- `privateLink` puts the workspace and App Insights behind an Azure Monitor Private Link Scope; query then defaults to private-only (`publicNetworkAccessForQuery: 'Disabled'`) while ingestion stays public, unless you set these fields yourself.
- The App Insights instrumentation key is written to the vault as a secret unless `workspace.disableLocalAuth` is set.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| readOnly | `ROL <STACK> <NAME>-LOGS READONLY` (only when `workspace.enabled`) | nothing | `Log Analytics Reader` (the workspace and, if created, App Insights) | `groupMembers.readOnly` |

**PIM and approval.** None: `Logs` sets no PIM on its group.

## ⚠️ Gotchas & limits

- There is no contributor tier: `Logs` creates only the readOnly group.
- The group is created only when `workspace.enabled` is `true` — a storage-only archive has no group and `groupMembers` has no effect.
- `retentionInDays` is ignored for a `Free`-SKU workspace (forced to 7 days); App Insights keeps its own `retentionInDays` (default `30`) independent of the workspace SKU.
- `storage.allowSharedKeyAccess` defaults to the opposite of `workspace.disableLocalAuth` — turning off local auth on the workspace also turns off the archive account's shared keys, unless `storage.allowSharedKeyAccess` is set explicitly.
- With `privateLink` set, `storage.network` is ignored entirely: the archive account instead gets a fixed deny-by-default, `AzureServices`-bypass, blob-only private endpoint.

## 🔗 Reference

- Generated API page: [Logs](Logs.md).
- Related: [ResourceBuilder](../ResourceBuilder.md) and [AppResources](../AppResources.md) (`logsCreate` / `vaultInfo` and `groupRoles` passed through), [KeyVault](../vault/KeyVault.md) (where the instrumentation key secret lands).
- [Access and permissions reference](../access-and-permissions.md).
