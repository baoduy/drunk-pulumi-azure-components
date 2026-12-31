# VaultSecret

Writes one secret to an existing Key Vault, marks the value as a Pulumi secret before it reaches the state, falls back to a secret from the stack config when no value is given, and names the secret from the component name with the stack name taken out.

```typescript
import { VaultSecret } from '@drunk-pulumi/azure-components/vault';
```

> **Status:** stable
> **Also created by:** [VaultSecrets](VaultSecrets.md) (one per entry), and so by [KeyVault](KeyVault.md) `additionalSecrets` and every component that writes secrets to its `vaultInfo`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { VaultSecret } from '@drunk-pulumi/azure-components/vault';

const rs = new ResourceBuilder('my-stack', {
  vaultCreate: { groupMembers: { contributor: ['<deployer object id>'] } },
});

const secret = new VaultSecret('api-key', {
  vaultInfo: rs.vaultInfo!,
  value: '<the secret value>',
});

export const outputs = secret.getOutputs();
```

## 🏭 Production example

`VaultSecret` has no prd check. Keep the value out of the code: leave `value` out and set it in the stack config under the component name.

```typescript
// pulumi config set --secret api-key '<the secret value>'
new VaultSecret('api-key', {
  vaultInfo: rs.vaultInfo!,
  contentType: 'text/plain',
  tags: { owner: 'payments' },
});
```

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `vaultInfo` | `VaultInfoInputs` | required | The vault the secret goes in. Only its `resourceName` is used. See [Common inputs](../types.md). |
| `value` | `Input<string>` | the stack config secret named after the component, else `''` | Wrapped in `pulumi.secret` before it is stored. |
| `contentType` | `Input<string>` | — | Key Vault content type. |
| `tags` | `{ [key]: string }` | — | |

## 📤 Outputs

What `getOutputs()` returns; each is also a public property.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Secret id, with its version |
| `vaultUrl` | `Output<string>` | |
| `version` | `Output<string>` | Current secret version |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | Key Vault secret, through the `VaultSecretResource` dynamic provider of `@drunk-pulumi/azure-providers` | always |

**Secret name.** The name in the vault is the component name with every occurrence of the stack name removed, each character that is not a letter or a digit turned into `-`, lower-cased, runs of `-` collapsed and leading and trailing `-` dropped. In stack `dev`, `new VaultSecret('dev-Api_Key', …)` writes the secret `api-key`.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| — | same | same — no check throws or warns |


## 🔐 Security and access

- **Who writes it:** the identity running `pulumi up`. On a vault built by [KeyVault](KeyVault.md) it needs to be in `groupMembers.contributor` (`Key Vault Secrets Officer`).
- **Who reads it:** members of the vault's readOnly group get it by URL (`vaultUrl`) and cannot list it.
- **In the Pulumi state:** the value is stored as a Pulumi secret, whether it came from `value` or from the config.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- With neither `value` nor a config secret named after the component, an empty secret is written. Nothing warns.
- The config fallback reads the secret under the component name exactly as given, before the stack name is removed: `new VaultSecret('api-key', …)` reads `pulumi config get api-key`.
- There is no input for the secret name: rename the component and you write a new secret.
- A `VaultSecret` you create yourself is deleted from the vault when it leaves the stack. Inside [VaultSecrets](VaultSecrets.md) it is kept by default.

## 🔗 Reference

- Source: `src/vault/VaultSecret.ts`
- Related: [VaultSecrets](VaultSecrets.md), [KeyVault](KeyVault.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
