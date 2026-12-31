# VaultSecrets

Writes a map of secrets to an existing Key Vault, one [VaultSecret](VaultSecret.md) per entry, marks every value as a Pulumi secret, and keeps the secrets in the vault when they leave the stack unless you say otherwise.

```typescript
import { VaultSecrets } from '@drunk-pulumi/azure-components/vault';
```

> **Status:** stable
> **Also created by:** [KeyVault](KeyVault.md) `additionalSecrets`, [StorageAccount](../storage/StorageAccount.md) (account keys), and every component that writes secrets to its `vaultInfo` (for example [Logs](../logs/Logs.md))

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { VaultSecrets } from '@drunk-pulumi/azure-components/vault';

const rs = new ResourceBuilder('my-stack', {
  vaultCreate: { groupMembers: { contributor: ['<deployer object id>'] } },
});

const secrets = new VaultSecrets('app', {
  vaultInfo: rs.vaultInfo!,
  secrets: {
    'api-key': { value: '<the secret value>' },
    'db-password': {}, // read from `pulumi config get app-db-password`
  },
});

export const outputs = secrets.getOutputs();
```

## 🏭 Production example

`VaultSecrets` has no prd check. Keep values out of the code and let the config supply them.

```typescript
// pulumi config set --secret app-api-key '<value>'
// pulumi config set --secret app-db-password '<value>'
new VaultSecrets('app', {
  vaultInfo: rs.vaultInfo!,
  secrets: {
    'api-key': { contentType: 'text/plain' },
    'db-password': { contentType: 'text/plain' },
  },
});
```

## 🧩 Through AppResources / ResourceBuilder

Neither creates one directly. Give the secrets to the vault instead:

```typescript
new ResourceBuilder('my-stack', {
  vaultCreate: {
    groupMembers: { contributor: ['<deployer object id>'] },
    additionalSecrets: { 'api-key': { value: '<the secret value>' } },
  },
});
```

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `vaultInfo` | `VaultInfoInputs` | required | The vault the secrets go in. See [Common inputs](../types.md). |
| `secrets` | `{ [key]: { value?, contentType?, tags? } }` | required | One secret per key. Each entry takes the inputs of [VaultSecret](VaultSecret.md). |

Pass `retainOnDelete: false` in the resource options to delete the secrets from the vault when they leave the stack.

## 📤 Outputs

`getOutputs()` returns the public `results` map.

| Property | Type | Notes |
|---|---|---|
| `results[key].id` | `Output<string>` | Secret id, with its version |
| `results[key].vaultUrl` | `Output<string>` | |
| `results[key].version` | `Output<string>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>-<key>` [VaultSecret](VaultSecret.md) | Key Vault secret | one per entry in `secrets` |

**Secret names.** Each child is named `<name>-<key>`, or just `<key>` when the key already contains `<name>`. The secret name in the vault comes from that child name by the rules on the [VaultSecret](VaultSecret.md) page. In stack `dev`, `new VaultSecrets('app', { secrets: { 'api-key': … } })` writes the secret `app-api-key`. The config fallback for an entry with no `value` reads the child name too: `app-api-key`.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| — | same | same — no check throws or warns |

## 🔐 Security and access

- **Who writes them:** the identity running `pulumi up`. On a vault built by [KeyVault](KeyVault.md) it needs to be in `groupMembers.contributor`.
- **In the Pulumi state:** every value is stored as a Pulumi secret.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- The secrets are kept in the vault when they leave the stack (`retainOnDelete` is `true` unless your resource options set it). A component that wants them gone passes `retainOnDelete: false`, as [StorageAccount](../storage/StorageAccount.md) does for its account keys.
- An entry with no `value` and no config secret writes an empty secret, with no warning.
- Each entry logs `Creating secret <key> into Key Vault of <name>` to the console on every run.

## 🔗 Reference

- Source: `src/vault/VaultSecrets.ts`
- Related: [VaultSecret](VaultSecret.md), [KeyVault](KeyVault.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
