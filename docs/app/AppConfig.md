# AppConfig

`AppConfig` creates an Azure App Configuration store, and adds an optional private endpoint, replicas in other regions, a customer-managed encryption key, its connection strings in Key Vault, and a prd check that the store is not open to the internet.

```typescript
import { AppConfig } from '@drunk-pulumi/azure-components/app';
```

> **Status:** stable
> **Also created by:** `AppResources.appConfig`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { AppConfig } from '@drunk-pulumi/azure-components/app';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const config = new AppConfig('my-config', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo, // optional: saves the two connection strings to the vault
});

export const outputs = config.getOutputs();
```

## 🏭 Production example

A configuration that passes every prd check.

```typescript
const config = new AppConfig('my-config', {
  ...rs.getOutputs(),                  // rsGroup, vaultInfo, defaultUAssignedId…
  sku: 'Standard',                     // replicas need Standard or Premium
  disableLocalAuth: true,              // Entra ID only: no access keys, so no vault secrets
  enableEncryption: true,              // CMK: needs vaultInfo and defaultUAssignedId
  enablePurgeProtection: true,
  replicaLocations: ['southeastasia'], // prd: warns when empty
  network: {
    privateLink: { subnetInfo: { subnetId: '<private-endpoint subnet id>' } }, // prd: throws without it
  },
});
```

## 🧩 Through AppResources / ResourceBuilder

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  appConfig: { name: 'my-config', disableLocalAuth: true },
});
```

`AppResources` passes its own resource group, identities, shared `network` and the vault it uses; `name` defaults to the `AppResources` name.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `Input<string>` | `'Standard'` | Store SKU: `free`, `developer`, `standard` or `premium`. |
| `replicaLocations` | `string[]` | none | One replica per region, e.g. `['southeastasia']`. Each replica is billed like another store. |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint and turns public network access off. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public network access on, even with a private link. |
| `disableLocalAuth` | `Input<boolean>` | — | Turns off access-key auth. No connection strings are written to the vault. |
| `enablePurgeProtection`, `softDeleteRetentionInDays`, `dataPlaneProxy` | from `azure-native` | — | Passed to the store unchanged. |

## 📤 Outputs

What `getOutputs()` returns.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Store resource id; also a public property |
| `resourceName` | `Output<string>` | Store name; also a public property |
| `resourceGroupName` | `Output<string>` | From `rsGroup` |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `appconfiguration:ConfigurationStore` | always |
| `<name>` encryption key | Key Vault key (RSA 4096, see [EncryptionKey](../vault/EncryptionKey.md)) | `enableEncryption: true` |
| `<name>` private endpoint | [PrivateEndpoint](../vnet/PrivateEndpoint.md), group `configurationStores`, DNS zone `privatelink.azconfig.io` | `network.privateLink` is set |
| `<name>-<region>` | `appconfiguration:Replica` | one per `replicaLocations` entry, unless `sku` is `free` or `developer` |
| Vault secrets `<name>-primary-conn`, `<name>-secondary-conn` | Key Vault secrets ([VaultSecrets](../vault/VaultSecrets.md)) | `vaultInfo` is set and `disableLocalAuth` is not `true` |

The replica name is the region with spaces and dashes removed, in lower case. Vault secret names are normalised by [VaultSecret](../vault/VaultSecret.md).

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Public network access | allowed | **throws** unless `network.privateLink` is set and `network.publicNetworkAccess` is not `true` |
| No `replicaLocations` | silent | **warns** — set `replicaLocations` |

## 🔐 Security and access

- **Identity:** system-assigned with `enableResourceIdentity`, user-assigned with `defaultUAssignedId`, both when both are set.
- **Encryption:** the store uses the vault key only when `enableEncryption` **and** `defaultUAssignedId` are set; the key is read through that identity's client id. `enableEncryption` without `vaultInfo` throws.
- **Secrets written to the vault:** the primary and secondary connection strings of the store's access keys, unless `disableLocalAuth` is `true`.

**Role map:** None — this component grants no roles. `groupRoles` is accepted but not used.

## ⚠️ Gotchas and limits

- `enableEncryption: true` with `vaultInfo` but no `defaultUAssignedId` creates the key in the vault and leaves the store without it.
- The two connection-string secrets are not retained: turning `disableLocalAuth` on in a later deploy deletes them from the vault.
- The connection-string secrets are created once the store id is known, so a preview of a brand-new store does not list them.
- On `free` and `developer` SKUs the replicas are skipped with a warning. This check reads `sku` only when it is a plain string; an `Output` value skips it, and Azure then rejects the replicas.
- Replicas get no private endpoint of their own.

## 🔗 Reference

- Source: `src/app/AppConfig.ts`
- Related: [KeyVault](../vault/KeyVault.md), [PrivateEndpoint](../vnet/PrivateEndpoint.md), [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
