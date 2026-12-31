# PGPGenerator

`PGPGenerator` generates a PGP key pair and revocation certificate through the `@drunk-pulumi/azure-providers` PGP provider, keeps them secret in state, and writes them to the vault when `vaultInfo` is given.

```typescript
import { PGPGenerator } from '@drunk-pulumi/azure-components/common';
```

> **Status:** stable
> **Also created by:** standalone only

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { PGPGenerator } from '@drunk-pulumi/azure-components/common';

const pgp = new PGPGenerator('my-pgp', {
  user: { name: 'Ops Team', email: 'ops@example.com' },
});

export const publicKey = pgp.publicKey;
```

## 🏭 Production example

`PGPGenerator` has no prd check. This protects the private key with a passphrase, lets the key expire, and keeps everything in the vault.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { PGPGenerator } from '@drunk-pulumi/azure-components/common';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const pgp = new PGPGenerator('my-pgp', {
  vaultInfo: rs.vaultInfo, // keys land in the vault, not only in state
  user: { name: 'Ops Team', email: 'ops@example.com' },
  passphrase: '<passphrase from config>', // encrypts the private key
  type: 'ecc',
  validDays: 365, // the key expires after a year
});
```

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `user` | `{ name: string; email: string }` | required | The key's user ID. |
| `passphrase` | `string` | — | Encrypts the private key. |
| `type` | `'ecc' \| 'rsa'` | `'rsa'` | Key type. `'ecc'` uses Curve25519. |
| `validDays` | `number` | — | Days until the key expires. Without it the key does not expire. |
| `vaultInfo` | `VaultInfoInputs` | — | Writes the keys to this vault. See [Common inputs](../types.md). |

## 📤 Outputs

All outputs are secret-marked, the public key included.

| Property | Type | Notes |
|---|---|---|
| `publicKey` | `Output<string>` | Armored public key |
| `privateKey` | `Output<string>` | Armored private key |
| `revocationCertificate` | `Output<string>` | Armored revocation certificate |
| `passphrase` | `Output<string> \| undefined` | Only when `passphrase` is given |

## 🧱 What it creates

| Resource | Type | Created when |
|---|---|---|
| `<name>` | PGP key (`@drunk-pulumi/azure-providers` dynamic resource) | always |
| Vault secrets | [VaultSecrets](../vault/VaultSecrets.md) | `vaultInfo` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none |

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** the private key is encrypted with `passphrase` when given.
- **Secrets written to the vault** (lowercased, stack name removed, see [VaultSecret](../vault/VaultSecret.md)), content type `PGPGenerator <name>`:

| Secret | Content | When |
|---|---|---|
| `<name>-publicKey` | public key | always |
| `<name>-privateKey` | private key | always |
| `<name>-revocationCertificate` | revocation certificate | always |
| `<name>-passphrase` | passphrase | `passphrase` is given |

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- Changing any input — `user`, `passphrase`, `type` or `validDays` — generates a new key pair.
- The key is generated once, on create. It is not renewed when `validDays` runs out; change an input to get a new one.
- `publicKey` is secret-marked; use `pulumi.unsecret` to print it as a stack output.

## 🔗 Reference

- Source: `src/common/PGPGenerator.ts`
- Related: [SshGenerator](SshGenerator.md), [VaultSecrets](../vault/VaultSecrets.md)
