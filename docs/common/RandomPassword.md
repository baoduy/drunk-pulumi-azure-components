# RandomPassword

`RandomPassword` generates a random password with `@pulumi/random`, limited to special characters that XML and SQL Server accept, with an optional rotation policy, and writes it to the vault when `vaultInfo` is given.

```typescript
import { RandomPassword } from '@drunk-pulumi/azure-components/common';
```

> **Status:** stable
> **Also created by:** other components, for their admin passwords: `AzSql`, `MySql`, `Postgres`, `VirtualMachine`, `AzKubernetes`, `ApimProduct`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { RandomPassword } from '@drunk-pulumi/azure-components/common';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const pass = new RandomPassword('my-app-pass', { vaultInfo: rs.vaultInfo });

export const outputs = pass.getOutputs();
```

## 🏭 Production example

`RandomPassword` has no prd check. This rotates the value every month and keeps it in the vault.

```typescript
const pass = new RandomPassword('my-app-pass', {
  vaultInfo: rs.vaultInfo, // the password lands in the vault, not only in state
  length: 32,
  policy: 'monthly', // a new value on the first deployment of each month
});
```

## 🧩 Through AppResources / ResourceBuilder

Neither entry point creates one directly. Components create it through their base class for their admin passwords, with these settings:

| Component | Length | Policy | Special characters |
|---|---|---|---|
| `AzSql`, `MySql`, `Postgres`, `VirtualMachine` | 20 | `'yearly'` | no |
| `AzKubernetes` | 50 | none | yes |
| `ApimProduct` (subscription keys) | 50 | `'yearly'` | yes |

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `vaultInfo` | `VaultInfoInputs` | — | Writes the password to this vault. See [Common inputs](../types.md). |
| `length` | `number` | `50` | Password length. |
| `policy` | `'monthly' \| 'yearly' \| boolean` | `'yearly'` when no args are passed; none otherwise | When a new value is generated (see below). |
| `options` | `{ lower?; upper?; numeric?; special? }` | all four `true` | Character classes. |

| `policy` | A new value is generated |
|---|---|
| `'monthly'` | on the first deployment of each calendar month |
| `'yearly'` | on the first deployment of each calendar year |
| `true` | on every deployment |
| `false` / not set | never: the value is stable for the life of the resource |

Each enabled class gets at least 2 characters. Special characters are limited to `#%&*+-/:<>?^_|~`.

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `value` | `Output<string>` | The password, secret-marked by `@pulumi/random`. |

## 🧱 What it creates

| Resource | Type | Created when |
|---|---|---|
| `<name>` | `random:RandomPassword` | always |
| Vault secret `<name>` | [VaultSecret](../vault/VaultSecret.md) | `vaultInfo` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none |

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** the password, as secret `<name>` (lowercased, stack name removed, see [VaultSecret](../vault/VaultSecret.md)), content type `RandomPassword`.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- The `'yearly'` default applies only when you pass no args at all. `new RandomPassword('x', { vaultInfo })` has no policy, so it never rotates.
- `options` replaces the whole default. `{ special: false }` sets only `special`; the classes you leave out are not set by this component and take the `@pulumi/random` defaults.
- With `policy: true`, a `pulumi preview` shows a different value than the `up` that follows; only `up` applies it.
- A rotation replaces the password in state and in the vault. Whatever uses the old value must pick up the new one.

## 🔗 Reference

- Source: `src/common/RandomPassword.ts`
- Related: [RandomString](RandomString.md), [VaultSecret](../vault/VaultSecret.md), [AzSql](../database/AzSql.md), [VirtualMachine](../vm/VirtualMachine.md)
