# ServiceBus

`ServiceBus` creates a Service Bus namespace, with optional queues, topics and subscriptions. On top of raw `azure-native` it adds TLS 1.2, a prd network guard, its own contributor/readOnly Entra group pair scoped to the namespace, CMK on Premium, and vault secrets for the namespace hostname and (with local auth on) its connection strings.

```typescript
import { ServiceBus } from '@drunk-pulumi/azure-components/services';
```

> **Status:** stable
> **Also created by:** `AppResources.serviceBus`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { ServiceBus } from '@drunk-pulumi/azure-components/services';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const bus = new ServiceBus('my-bus', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  sku: { name: 'Standard' },
  disableLocalAuth: true,
  queues: { orders: {} },
});

export const outputs = bus.getOutputs();
```

## 🏭 Production example

A configuration that passes every prd check.

```typescript
const bus = new ServiceBus('my-bus', {
  ...rs.getOutputs(), // rsGroup, groupRoles, vaultInfo, defaultUAssignedId
  sku: { name: 'Premium', capacity: 1 }, // CMK is only applied on Premium
  premiumMessagingPartitions: 1,
  disableLocalAuth: true, // no SAS keys: Entra ID only
  enableEncryption: true, // CMK key in the vault
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // prd: throws without private link or IP/VNet rules
  logWorkspace: { id: '<log analytics workspace id>' },
  groupMembers: { contributor: ['<contributor object id>'], readOnly: ['<reader object id>'] },
  topics: { events: { subscriptions: { audit: {} } } },
});
```

## 🧩 Through AppResources / ResourceBuilder

`sku` and `disableLocalAuth` are required in the slot. The slot gets the shared `network` unless it sets its own.

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  serviceBus: { sku: { name: 'Standard' }, disableLocalAuth: true, queues: { orders: {} } },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `{ name: SkuName; tier?; capacity? }` | required | Namespace SKU (`Basic`, `Standard`, `Premium`). `capacity` is the Premium messaging units. |
| `disableLocalAuth` | `boolean` | required | `true` turns SAS keys off: no authorization rules and no connection-string secrets. `false` keeps them and writes them to the vault. |
| `groupMembers` | `{ contributor?: string[]; readOnly?: string[] }` | — | Members of the namespace's own groups. Nobody else joins them. |
| `queues` | `Record<string, QueueArgs>` | — | One queue per key; the key is the queue name. |
| `topics` | `Record<string, TopicArgs & { subscriptions? }>` | — | One topic per key; `subscriptions` adds one subscription per key under it. |
| `zoneRedundant` | `boolean` | `true` in prd, unset elsewhere | Zone redundancy of the namespace. |
| `premiumMessagingPartitions` | `number` | — | Premium partitions; passed to Azure. |
| `alternateName` | `string` | — | Alternate name for geo-DR; passed to Azure. |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint and turns public access off, unless `network.publicNetworkAccess` is `true`. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public access on, even with private link. |
| `network.ipRules` / `network.vnetRules` | `string[]` / `{ subnetId; ignoreMissingVnetServiceEndpoint? }[]` | — | Firewall rules; either one sets the rule set's default action to `Deny`. |
| `network.defaultAction` | `'Allow' \| 'Deny'` | `'Allow'` | Rule-set default action when no IP or VNet rule is given. |
| `logWorkspace` / `logStorage` | `{ id }` | — | Where the diagnostic setting sends the logs. No diagnostic setting without one of them. |
| `logCategories` / `metricCategories` | `string[]` | see below | Replace the default log or metric categories. |

Queue, topic and subscription defaults, each overridable per item:

| Setting | Queue | Topic | Subscription |
|---|---|---|---|
| `defaultMessageTimeToLive` | `P14D` in prd, `P5D` elsewhere | same | same |
| `maxDeliveryCount` | `10` | — | `10` |
| `lockDuration` | `PT1M` | — | `PT1M` |
| `deadLetteringOnMessageExpiration` | `true` | — | `true` |
| `maxSizeInMegabytes` | `1024` | `1024` | — |
| `enablePartitioning` | `false` | `false` | — |
| `enableBatchedOperations` | `true` | `true` | `true` |
| `duplicateDetectionHistoryTimeWindow` | — | — | `PT10M` |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Namespace resource id |
| `resourceName` | `Output<string>` | Namespace name |
| `resourceGroupName` | `Output<string>` | |
| `groupRoles` | `GroupRoleOutputTypes` | The namespace's own `contributor` / `readOnly` groups, so you can put `contributor` under PIM. Also a public property. |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `servicebus:Namespace` | always |
| Group pair `<name>-SB` | [GroupRole](../azAd/GroupRole.md) | always |
| Role assignments on the namespace | [RoleAssignment](../azAd/RoleAssignment.md) | always (see the role map) |
| `<name>-diag` | `monitor:DiagnosticSetting` | `logWorkspace` or `logStorage` is set |
| `<name>` network rule set | `servicebus:NamespaceNetworkRuleSet` | `network` is set |
| `<name>` private endpoint | [PrivateEndpoint](../vnet/PrivateEndpoint.md) | `network.privateLink` is set |
| `<name>-listen` (Listen), `<name>-send` (Listen, Send) | `servicebus:NamespaceAuthorizationRule` | `disableLocalAuth` is `false` |
| One queue per `queues` key | `servicebus:Queue` | `queues` is set |
| One topic per `topics` key, one subscription per `subscriptions` key | `servicebus:Topic`, `servicebus:Subscription` | `topics` is set |
| CMK key | [EncryptionKey](../vault/EncryptionKey.md) | `enableEncryption` and `sku.name` is `Premium` |
| Vault secrets | [VaultSecrets](../vault/VaultSecrets.md) | `vaultInfo` is set (see below) |

The diagnostic setting sends `OperationalLogs` and `VNetAndIPFilteringLogs`, plus `RuntimeAuditLogs` on `Premium`.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Public network access | allowed | **throws** unless `network.privateLink` is set without `publicNetworkAccess: true`, or `network.ipRules` / `network.vnetRules` is non-empty |
| `zoneRedundant` | unset | `true` unless you set it |
| Queue, topic and subscription message TTL | `P5D` | `P14D` |

The prd error reads: `ServiceBus '<name>' is open to the internet, which is not allowed in prd. Use …`.

## 🔐 Security and access

- **Identity:** system-assigned with `enableResourceIdentity`, user-assigned with `defaultUAssignedId`, both when both are given. None otherwise.
- **Encryption:** with `enableEncryption` and `sku.name: 'Premium'`, a 4096-bit key is created in the vault and used with infrastructure encryption; the key is reached through `defaultUAssignedId` when given. `enableEncryption` needs `vaultInfo` (it throws without it) and does nothing on other SKUs.
- **TLS:** minimum TLS version `1.2`.
- **Secrets written to the vault** (only when `vaultInfo` is set; names are lowercased and the stack name is removed, see [VaultSecret](../vault/VaultSecret.md)):

| Secret | Content | When |
|---|---|---|
| `<name>-bus-hostname` | `<namespace>.servicebus.windows.net` | always |
| `<name>-bus-default-conn` | `sb://<namespace>.servicebus.windows.net` (an endpoint, no key) | `disableLocalAuth: true` |
| `<name>-RootManageSharedAccessKey-primary-conn` / `-secondary-conn` | Root key connection strings | `disableLocalAuth: false` |
| `<name>-<name>-listen-primary-conn` / `-secondary-conn` | Listen rule connection strings | `disableLocalAuth: false` |
| `<name>-<name>-send-primary-conn` / `-secondary-conn` | Listen + Send rule connection strings | `disableLocalAuth: false` |

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| contributor | `ROL <STACK> <NAME>-SB CONTRIBUTOR` | readOnly | `Azure Service Bus Data Sender`, `Azure Service Bus Data Receiver` (namespace) | `groupMembers.contributor` |
| readOnly | `ROL <STACK> <NAME>-SB READONLY` | — | `Reader` (namespace) | `groupMembers.readOnly` |

The env `groupRoles` and the shared default identity never join these groups, and never get a Service Bus role. No PIM is set on the groups; put `contributor` under PIM yourself through the `groupRoles` output.

## ⚠️ Gotchas and limits

- `readOnly`'s `Reader` sees queues, topics, subscriptions and message counts; it cannot peek or receive a message. That needs `contributor`.
- The `serviceBus` entry of `rsRoleDefinitions` is refused by [RsGroup](../common/RsGroup.md): Service Bus roles are only granted through this namespace's groups.
- `enableEncryption` on `Basic` or `Standard` is ignored without a warning.
- Switching `disableLocalAuth` to `true` later deletes the connection-string secrets from the vault; the `bus-hostname` secret stays.
- The connection-string secrets are written after Azure returns the keys, so a preview of a new namespace does not list them.
- Without `network`, no network rule set is created and public access is on (dev only; prd throws).

## 🔗 Reference

- Source: `src/services/ServiceBus.ts`
- Related: [AppResources](../AppResources.md), [KeyVault](../vault/KeyVault.md), [GroupRole](../azAd/GroupRole.md), [PrivateEndpoint](../vnet/PrivateEndpoint.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
