# Common inputs

The inputs that two or more components share. Component pages link here instead of repeating them, and list only the inputs they add. Whether a component reads a given input, and exactly what it does with it, is on that component's page.

```typescript
import type { types } from '@drunk-pulumi/azure-components';
```

## 🚀 Quick start

Most shared inputs come straight from [ResourceBuilder](ResourceBuilder.md)'s outputs:

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { StorageAccount } from '@drunk-pulumi/azure-components/storage';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {}, defaultUAssignedIdCreate: {} });
const { rsGroup, groupRoles, vaultInfo, defaultUAssignedId } = rs.getOutputs();

new StorageAccount('data', {
  rsGroup,
  groupRoles,
  vaultInfo,
  defaultUAssignedId,
  enableResourceIdentity: true,
  enableEncryption: true,
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } },
});
```

[AppResources](AppResources.md) takes the same inputs once and passes them to every resource it creates.

## ⚙️ Inputs

### The base set

`CommonBaseArgs` is the base of most resource components' args: `rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity` and `defaultUAssignedId`.

| Input | Type | Default | What it does |
|---|---|---|---|
| `rsGroup` | `{ resourceGroupName, location? }` | required | The resource group the resource goes in. Pass `rs.rsGroup.getOutputs()` or `rs.getOutputs().rsGroup`. |
| `groupRoles` | `{ contributor, readOnly }`, each `{ objectId, displayName }` | — | The env group pair, for components without groups of their own: they add their identities to it. Without it, those additions are skipped silently. Components with their own groups never link them to this pair. |
| `vaultInfo` | `{ resourceName, id, resourceGroupName, groupRoles? }` | — | The Key Vault the component writes its secrets and keys to. `groupRoles` is the vault's own group pair, present when [KeyVault](vault/KeyVault.md) created the vault; identities that read the vault join its `readOnly` group. |
| `enableResourceIdentity` | `boolean` | — | Turns on the resource's system-assigned identity. |
| `defaultUAssignedId` | `{ id, clientId, principalId, resourceName, resourceGroupName }` | — | A user-assigned identity shared across resources, usually `rs.getOutputs().defaultUAssignedId`. Components attach it to the resource; some also use it to unwrap their CMK key. |

With both `enableResourceIdentity` and `defaultUAssignedId`, the components in this package that support both ask Azure for `SystemAssigned, UserAssigned`.

### Encryption and network

| Input | Type | Default | What it does |
|---|---|---|---|
| `enableEncryption` | `boolean` | — | Creates a customer-managed key in `vaultInfo` and encrypts the resource with it. The key is created by the shared base class, which **throws** when `vaultInfo` is missing. Some components add a condition (for example a Premium SKU). |
| `diskEncryptionSet` | `{ id }` | — | An existing disk encryption set, used for the disks of [AzKubernetes](aks/AzKubernetes.md) and [VirtualMachine](vm/VirtualMachine.md). |
| `network` | `NetworkArgs` | — | Network access for the components that take this shape (for example `KeyVault`, `ServiceBus`, `Apim`, `MySql`, `Postgres`). AKS and VMs define their own `network`; see their pages. |
| `network.privateLink` | `{ subnetInfo: { subnetId, staticPrivateIp? }, vnetLinks? }` | — | Creates a private endpoint in `subnetId`. On `StorageAccount` and `AppConfig`, for example, this turns public access off unless `publicNetworkAccess` is `true`. |
| `network.publicNetworkAccess` | `boolean` | — | Keeps public access on next to a private endpoint. |
| `network.ipRules` | `string[]` | — | Allowed IP addresses or ranges. |
| `network.vnetRules` | `{ subnetId, ignoreMissingVnetServiceEndpoint? }[]` | — | Allowed subnets. |
| `network.defaultAction` | `'Allow' \| 'Deny'` | — | The firewall's default action. |
| `network.bypass` | `'AzureServices' \| 'None' \| string` | — | Traffic that bypasses the firewall. |
| `network.allowAllInbound` | `boolean` | — | On `AzSql`, `MySql`, `Postgres` and `Redis`: adds a firewall rule that lets every address in. |

In a prd stack, `KeyVault`, `ServiceBus`, `AppConfig` and `ManagedRedis` throw unless `network` is private-link-only (`privateLink` without `publicNetworkAccess: true`); `KeyVault` and `ServiceBus` also accept a non-empty `ipRules` or `vnetRules`.

### Access groups and identities

| Input | Type | Default | What it does |
|---|---|---|---|
| `groupMembers` | `Partial<Record<tier, string[]>>` | — | Members of the component's own access groups, keyed by tier (`contributor`, `readOnly`, or the component's own tiers, such as AKS's `admin`). These groups are never linked to the env `groupRoles`, so name everyone here, the deployer included. Used by `KeyVault`, `Logs`, `AzKubernetes`, `AzSql`, `MySql`, `Postgres`, `ManagedRedis` and `ServiceBus`. |
| `memberof` | `{ objectId, displayName }[]` | — | Entra groups the identity joins. Used by [UserAssignedIdentity](azAd/UserAssignedIdentity.md) and [AppRegistration](azAd/AppRegistration.md). |

### Diagnostic logs

| Input | Type | Default | What it does |
|---|---|---|---|
| `logWorkspace` | `{ id }` | — | A Log Analytics workspace that receives the resource logs. |
| `logStorage` | `{ id }` | — | A storage account that receives the resource logs. It must be in the resource's region. |
| `logCategories` | `string[]` | the component's list | Log categories to send; replaces the component's default list. |
| `metricCategories` | `string[]` | the component's list | Metric categories to send (for example `AllMetrics`); replaces the default list. |

With neither `logWorkspace` nor `logStorage`, no diagnostic setting is created. Used by `KeyVault`, `StorageAccount`, `ServiceBus`, `AzSql`, `AzKubernetes`, `Apim`, `Firewall`, `AppContainer` and `AppJob`.

### Entry-point slots

| Input | Type | Default | What it does |
|---|---|---|---|
| `name` | `string` | the parent's name | On a `ResourceBuilder` `*Create` block or an `AppResources` slot: the name of the child it creates. |

## 📤 Outputs

The output shapes match the inputs, so one component's outputs feed the next: `rsGroup` (`resourceGroupName`, `location`), `vaultInfo` (`resourceName`, `id`, `resourceGroupName`, `groupRoles`), `groupRoles` (`contributor`, `readOnly`) and `defaultUAssignedId` (`id`, `clientId`, `principalId`, `resourceName`, `resourceGroupName`).

## 🔐 Security and access

- **Secrets written to the vault:** a component writes its secrets only when `vaultInfo` is given. Without it, nothing is written and nothing warns.
- **Vault access:** an identity reaches a vault's data by joining the vault's own group (`vaultInfo.groupRoles`). Joining the env `groupRoles` gives no vault access. A vault without `groupRoles` (one this package did not create) gets no automatic joins.
- **Delete protection:** `protect: true` in a component's resource options also puts a `CanNotDelete` management lock on the resource, which stays when the component is removed.

## ⚠️ Gotchas and limits

- `enableEncryption: true` without `vaultInfo` throws while the stack is built.
- Group memberships added through `groupRoles` or a vault group are kept in Entra ID when the component is removed.
- `logCategories` and `metricCategories` replace the component's list; they do not add to it.

## 🔗 Reference

- Source: `src/types.ts`, `src/base/BaseResourceComponent.ts`
- Related: [ResourceBuilder](ResourceBuilder.md), [AppResources](AppResources.md), [EntraIDResources](EntraIDResources.md)
- All groups and roles: [Access and permissions reference](access-and-permissions.md)
