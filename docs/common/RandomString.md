# RandomString

`RandomString` generates a random string or a UUID with `@pulumi/random`, and writes it to the vault when `vaultInfo` is given.

```typescript
import { RandomString } from '@drunk-pulumi/azure-components/common';
```

> **Status:** stable
> **Also created by:** other components, for admin login names: `AzSql`, `MySql`, `Postgres`, `VirtualMachine`, `AzKubernetes`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { RandomString } from '@drunk-pulumi/azure-components/common';

const suffix = new RandomString('my-suffix', { type: 'string', length: 8 });

export const outputs = suffix.getOutputs();
```

## 🏭 Production example

`RandomString` has no prd check. This keeps a UUID in the vault.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { RandomString } from '@drunk-pulumi/azure-components/common';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const id = new RandomString('my-tenant-id', {
  type: 'uuId',
  vaultInfo: rs.vaultInfo, // the value lands in the vault, not only in state
});
```

## 🧩 Through AppResources / ResourceBuilder

Neither entry point creates one directly. Components create it through their base class:

| Component | Used for | Length | Written to the vault |
|---|---|---|---|
| `AzSql`, `MySql`, `Postgres` | admin login suffix when `administratorLogin` is not given | 10 | no |
| `VirtualMachine` | admin login suffix | 6 | no |
| `AzKubernetes` | admin user name suffix | 8 | yes |

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `type` | `'string' \| 'uuId'` | required | `'string'` creates a random string; `'uuId'` creates a UUID. |
| `vaultInfo` | `VaultInfoInputs` | — | Writes the value to this vault. See [Common inputs](../types.md). |
| `length` | `number` | `25` | String length. Ignored for `'uuId'`. |
| `options` | `{ lower?; upper?; numeric?; special? }` | `lower`, `upper`, `numeric` on; `special` off | Character classes. Ignored for `'uuId'`. |

Each enabled class gets at least 2 characters.

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `value` | `Output<string>` | The string or UUID. Not secret-marked. |

## 🧱 What it creates

| Resource | Type | Created when |
|---|---|---|
| `<name>` | `random:RandomString` | `type: 'string'` |
| `<name>` | `random:RandomUuid` | `type: 'uuId'` |
| Vault secret `<name>` | [VaultSecret](../vault/VaultSecret.md) | `vaultInfo` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none |

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** the value, as secret `<name>` (lowercased, stack name removed, see [VaultSecret](../vault/VaultSecret.md)), content type `RandomString`.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- The value never rotates: there is no policy input. Use [RandomPassword](RandomPassword.md) for a value that must rotate, or a secret.
- `options` replaces the whole default. The classes you leave out are not set by this component and take the `@pulumi/random` defaults.
- `type` is required, so `length: 25` is the default only when `length` is left out.

## 🔗 Reference

- Source: `src/common/RandomString.ts`
- Related: [RandomPassword](RandomPassword.md), [VaultSecret](../vault/VaultSecret.md)
