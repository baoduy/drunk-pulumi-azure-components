# AzSearch

`AzSearch` creates an Azure AI Search service. On top of raw `azure-native` it adds three replicas on paid SKUs in prd, a private endpoint, CMK enforcement, and the service's query keys written to the vault.

```typescript
import { AzSearch } from '@drunk-pulumi/azure-components/services';
```

> **Status:** stable
> **Also created by:** `AppResources.azSearch`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { AzSearch } from '@drunk-pulumi/azure-components/services';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const search = new AzSearch('my-search', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  sku: 'basic',
});

export const outputs = search.getOutputs();
```

## 🏭 Production example

`AzSearch` has no prd network check; this configuration keeps the service private anyway.

```typescript
const search = new AzSearch('my-search', {
  ...rs.getOutputs(), // rsGroup, vaultInfo, defaultUAssignedId
  sku: 'standard', // a paid SKU gets 3 replicas in prd
  disableLocalAuth: true, // Entra ID only: no query keys in the vault
  enableEncryption: true, // CMK enforcement: flags objects not encrypted with your key
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // no public access
});
```

## 🧩 Through AppResources / ResourceBuilder

`sku` is required in the slot. The slot gets the shared `network` unless it sets its own.

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  azSearch: { sku: 'basic' },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `search.SkuName` | required | `free`, `basic`, `standard`, `standard2`, `standard3`, `storage_optimized_l1`, `storage_optimized_l2`. |
| `replicaCount` | `number` | `3` in prd on a paid SKU; Azure default otherwise | Replicas. |
| `partitionCount` | `number` | Azure default | Partitions. |
| `hostingMode` | `search.HostingMode` | Azure default | `Default` or, on `standard3` only, `HighDensity`. |
| `semanticSearch` | `search.SearchSemanticSearch` | Azure default | Semantic ranker tier. |
| `disableLocalAuth` | `boolean` | — | `true` turns API keys off and writes no query key to the vault. |
| `authOptions` | `search.DataPlaneAuthOptionsArgs` | — | Key-based data-plane auth options. Cannot be set with `disableLocalAuth`. |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint and turns public access off, unless `network.publicNetworkAccess` is `true`. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public access on, even with private link. |
| `network.ipRules` | `string[]` | — | IP firewall rules. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Search service resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `search:Service` | always |
| `<name>` private endpoint | [PrivateEndpoint](../vnet/PrivateEndpoint.md) | `network.privateLink` is set |
| Vault secrets `<name>-query-key-<n>` | [VaultSecrets](../vault/VaultSecrets.md) | `vaultInfo` is set and `disableLocalAuth` is not `true` |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| `replicaCount` on a paid SKU | Azure default | `3` unless you set it |
| Public network access | allowed | allowed — no guard; set `network.privateLink` yourself |

## 🔐 Security and access

- **Identity:** system-assigned with `enableResourceIdentity`, user-assigned with `defaultUAssignedId`, both when both are given. Never on the `free` SKU.
- **Encryption:** `enableEncryption` sets CMK enforcement to `Enabled` on the service. It creates no key and does not need `vaultInfo`; you encrypt each index with your own key.
- **Secrets written to the vault:** one secret per query key, `<name>-query-key-0`, `<name>-query-key-1`, … (lowercased, stack name removed, see [VaultSecret](../vault/VaultSecret.md)). Admin keys are never written. Skipped when `disableLocalAuth` is `true` or `vaultInfo` is not set.

**Role map:** None — this component grants no roles. To give the env groups data access, pass `rsRoleDefinitions.search` to [RsGroup](../common/RsGroup.md) `roleAssignments`.

## ⚠️ Gotchas and limits

- `authOptions` with `disableLocalAuth: true` throws: `AzSearch '<name>': authOptions cannot be set together with disableLocalAuth.`
- Without `network`, public access is on, in prd too.
- Turning `disableLocalAuth` on later deletes the query-key secrets from the vault.
- The query-key secrets are written after Azure returns the keys, so a preview of a new service does not list them.
- With CMK enforcement on, Azure marks the service non-compliant while any index or synonym map is not encrypted with a customer key.

## 🔗 Reference

- Source: `src/services/AzSearch.ts`
- Related: [AppResources](../AppResources.md), [KeyVault](../vault/KeyVault.md), [PrivateEndpoint](../vnet/PrivateEndpoint.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
