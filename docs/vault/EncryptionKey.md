# EncryptionKey

Creates an RSA key in an existing Key Vault for customer-managed-key (CMK) encryption, and keeps it in the vault when it leaves the stack, so data encrypted with it stays readable.

```typescript
import { EncryptionKey } from '@drunk-pulumi/azure-components/vault';
```

> **Status:** stable
> **Also created by:** every component that turns on CMK with `enableEncryption` — [StorageAccount](../storage/StorageAccount.md), [AzSql](../database/AzSql.md), [MySql](../database/MySql.md), [Postgres](../database/Postgres.md), [AppConfig](../app/AppConfig.md), [ContainerRegistry](../aks/ContainerRegistry.md) (Premium), [ServiceBus](../services/ServiceBus.md) (Premium), [Automation](../services/Automation.md), [VirtualMachine](../vm/VirtualMachine.md) — and [DiskEncryptionSet](../vm/DiskEncryptionSet.md), always.

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: a 4096-bit key in a vault this stack created.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { EncryptionKey } from '@drunk-pulumi/azure-components/vault';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const key = new EncryptionKey('app', { vaultInfo: rs.vaultInfo! });

export const outputs = key.getOutputs();
```

## 🏭 Production example

`EncryptionKey` has no prd check. The vault it writes to does: see [KeyVault](KeyVault.md).

```typescript
const key = new EncryptionKey('app', {
  vaultInfo: rs.vaultInfo!, // a vault that passes the KeyVault prd network check
  keySize: 3072,            // pick the size the consuming service needs; default 4096
});
```

## 🧩 Through AppResources / ResourceBuilder

You rarely create one yourself. A component given `enableEncryption: true` and a `vaultInfo` creates its own key, named after the component:

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  enableEncryption: true, // StorageAccount (and the other CMK components) create an EncryptionKey each
  storageAccount: {},
});
```

A component given `enableEncryption: true` without `vaultInfo` throws `The VaultInfo is required for encryption key creation in component "<type>:<name>"`.

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `vaultInfo` | `VaultInfoInputs` | required | The vault the key goes in. Only its `resourceName` is used. See [Common inputs](../types.md). |
| `keySize` | `2048 \| 3072 \| 4096` | `4096` | Key size in bits. |

## 📤 Outputs

What `getOutputs()` returns; each is also a public property.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Key id, with its version |
| `keyName` | `Output<string>` | `<name>-encryptKey` |
| `urlWithoutVersion` | `Output<string>` | `id` without the `/<version>` part: the key always resolves to its latest version |
| `vaultUrl` | `Output<string>` | The vault URL, used as `keyVaultUri` by the CMK components |
| `version` | `Output<string>` | Current key version |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>-encryptKey` | Key Vault key, through the `VaultKeyResource` dynamic provider of `@drunk-pulumi/azure-providers` | always |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| — | same | same — no check throws or warns |

## 🔐 Security and access

- **Who creates it:** the identity running `pulumi up` creates and reads the key. On a vault built by [KeyVault](KeyVault.md) in the same stack it has `Key Vault Crypto Officer`; on any other vault grant it a key-management role yourself.
- **Who uses it:** the consuming component's identity unwraps the key through the vault's readOnly group (`Key Vault Crypto Service Encryption User`); see [Who joins a Key Vault's groups](../access-and-permissions.md#who-joins-a-key-vaults-groups).
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- The key is kept in the vault when it is removed from the stack (`retainOnDelete`). Delete it by hand once nothing needs it.
- The key name is `<name>-encryptKey`, not passed through the secret-name rules of [VaultSecret](VaultSecret.md): the stack name stays in it.
- A component's key is named after the component: `StorageAccount('app-stg')` creates `app-stg-encryptKey`.

## 🔗 Reference

- Source: `src/vault/EncryptionKey.ts`
- Related: [KeyVault](KeyVault.md), [StorageAccount](../storage/StorageAccount.md), [DiskEncryptionSet](../vm/DiskEncryptionSet.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
