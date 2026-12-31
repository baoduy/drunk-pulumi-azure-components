# ContainerRegistry

Creates an Azure Container Registry with the admin user and anonymous pull turned off; on the Premium SKU it also adds quarantine, a retention policy, a disabled export policy, network rules and an optional customer-managed key, and on any SKU an optional private endpoint.

```typescript
import { ContainerRegistry } from '@drunk-pulumi/azure-components/aks';
```

> **Status:** stable
> **Also created by:** `AppResources.containerRegistry`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { ContainerRegistry } from '@drunk-pulumi/azure-components/aks';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const acr = new ContainerRegistry('my-acr', {
  rsGroup: rs.rsGroup.getOutputs(),
  sku: 'Basic',
});

export const outputs = acr.getOutputs();
```

## 🏭 Production example

The component has no prd checks. This configuration uses the Premium features: private access only, a customer-managed key and zone redundancy.

```typescript
const acr = new ContainerRegistry('my-acr', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  defaultUAssignedId: rs.defaultUAssignedId?.getOutputs(), // the CMK needs this identity
  sku: 'Premium',                                          // CMK, network rules and policies are Premium only
  enableEncryption: true,                                  // CMK key in the vault
  zoneRedundancy: 'Enabled',
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // public access turns off
});
```

## 🧩 Through AppResources / ResourceBuilder

`AppResources` passes its shared inputs, `network` included, and its vault.

```typescript
import { AppResources } from '@drunk-pulumi/azure-components';

new AppResources('my-stack', {
  ...rs.getOutputs(),
  containerRegistry: { sku: 'Premium', retentionDaysPolicy: 30 },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `registry.SkuName` | required | `Basic`, `Standard` or `Premium`. Several inputs below only take effect on `Premium`. |
| `enableEncryption` | `boolean` | — | `Premium` only. Encrypts the registry with a key in `vaultInfo`, read through `defaultUAssignedId`. |
| `retentionDaysPolicy` | `number` | `90` | `Premium` only. Days of the retention policy. |
| `enableContentTrust` | `boolean` | `false` | **Deprecated.** `Premium` only. Turns on Docker Content Trust (`policies.trustPolicy`). Azure retires it on 2028-03-31; sign images with Notary Project / Notation instead. |
| `zoneRedundancy` | `registry.ZoneRedundancy` | `'Disabled'` | Any value turns zone redundancy on, except on `Basic`. |
| `dataEndpointEnabled` | `boolean` | — | Passed to Azure as is. |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint (`privatelink.azurecr.io`) and turns public access off. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public access on, even with `privateLink`. |
| `network.defaultAction` | `'Allow' \| 'Deny'` | `'Allow'` | `Premium` only. Default action of the network rule set. |
| `network.ipRules` | `Input<string>[]` | — | `Premium` only. IP addresses or ranges allowed through the rule set. |
| `network.bypass` | `string` | — | Sets `networkRuleBypassOptions` (e.g. `'AzureServices'`). |

`network.vnetRules` is not accepted. `network.allowAllInbound` is accepted by the type but not read.

## 📤 Outputs

What `getOutputs()` returns. `id` and `resourceName` are also public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id; what `AzKubernetes.attachToAcr` takes |
| `resourceName` | `Output<string>` | the registry name: the component name with every non-alphanumeric character removed |
| `resourceGroupName` | `Output<string>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` without dashes | `azure-native:containerregistry:Registry` | always |
| `<name>` key | Key Vault key, through [EncryptionKey](../vault/EncryptionKey.md) | `sku` is `Premium` and `enableEncryption` is set |
| `<name>` private endpoint | [PrivateEndpoint](../vnet/PrivateEndpoint.md) | `network.privateLink` is set |

Settings it fixes on the registry:

| Setting | Value |
|---|---|
| Admin user | off |
| Anonymous pull | off |
| Export policy | disabled (`Premium`) |
| Quarantine policy | enabled (`Premium`) |
| Retention policy | enabled, `retentionDaysPolicy` days (`Premium`) |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none — the component behaves the same in every stack |
| Public network access | on unless `network.privateLink` is set | the same: nothing forces private access in prd |

## 🔐 Security and access

- **Identity:** none unless asked. `enableResourceIdentity` adds a system-assigned identity, `defaultUAssignedId` a user-assigned one; with both, the registry gets both.
- **Encryption:** the customer-managed key applies only when `sku` is `Premium`, `enableEncryption` is set **and** `defaultUAssignedId` is given; Azure reads the key through that identity, so it must have access to the vault.
- **Secrets written to the vault:** none. The admin user is off, so there are no registry credentials to store.

**Role map:** None — this component grants no roles. To let an AKS cluster pull, pass this registry's outputs as `attachToAcr` on [AzKubernetes](AzKubernetes.md).

## ⚠️ Gotchas and limits

- On `Basic` and `Standard`, `enableEncryption`, `retentionDaysPolicy`, `enableContentTrust`, `network.defaultAction` and `network.ipRules` are silently ignored.
- `Premium` with `enableEncryption` but no `defaultUAssignedId` creates the vault key and leaves the registry unencrypted by it, without a warning.
- `zoneRedundancy: 'Disabled'` turns zone redundancy **on** outside `Basic`: any value given counts as on. Leave the input out to keep it off.
- The registry name drops every dash and other non-alphanumeric character of the component name: `my-acr` becomes `myacr`.

## 🔗 Reference

- Source: `src/aks/ContainerRegistry.ts`
- Related: [AzKubernetes](AzKubernetes.md) (`attachToAcr`), [PrivateEndpoint](../vnet/PrivateEndpoint.md), [EncryptionKey](../vault/EncryptionKey.md), [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
