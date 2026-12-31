# SshGenerator

`SshGenerator` generates an RSA 4096 SSH key pair in OpenSSH format through the `@drunk-pulumi/azure-providers` SSH provider, encrypts the private key with your password, keeps everything secret in state, and writes it to the vault when `vaultInfo` is given.

```typescript
import { SshGenerator } from '@drunk-pulumi/azure-components/common';
```

> **Status:** stable
> **Also created by:** `AzKubernetes` (its node admin key, `<name>-ssh`)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { RandomPassword, SshGenerator } from '@drunk-pulumi/azure-components/common';

const password = new RandomPassword('my-ssh-pass', { length: 32 });

const ssh = new SshGenerator('my-ssh', { password: password.value });

export const publicKey = ssh.publicKey;
```

## 🏭 Production example

`SshGenerator` has no prd check. This keeps the key pair and its password in the vault.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { RandomPassword, SshGenerator } from '@drunk-pulumi/azure-components/common';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });
const password = new RandomPassword('my-ssh-pass', { length: 32 }); // no policy: a rotation would regenerate the key

const ssh = new SshGenerator('my-ssh', {
  vaultInfo: rs.vaultInfo, // key pair and password land in the vault
  password: password.value,
});
```

## 🧩 Through AppResources / ResourceBuilder

Neither entry point creates one directly. [AzKubernetes](../aks/AzKubernetes.md) creates `<name>-ssh` for the cluster's Linux admin user, with a 50-character [RandomPassword](RandomPassword.md) and its own `vaultInfo`.

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `password` | `string` | required | Encrypts the private key. |
| `vaultInfo` | `VaultInfoInputs` | — | Writes the keys and the password to this vault. See [Common inputs](../types.md). |

## 📤 Outputs

All outputs are secret-marked, the public key included.

| Property | Type | Notes |
|---|---|---|
| `publicKey` | `Output<string>` | OpenSSH public key (`ssh-rsa …`) |
| `privateKey` | `Output<string>` | OpenSSH private key, encrypted with `password` |
| `password` | `Output<string>` | The password you passed |

## 🧱 What it creates

| Resource | Type | Created when |
|---|---|---|
| `<name>` | SSH key (`@drunk-pulumi/azure-providers` dynamic resource) | always |
| Vault secrets | [VaultSecrets](../vault/VaultSecrets.md) | `vaultInfo` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none |

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** the private key is encrypted with `password`.
- **Secrets written to the vault** (lowercased, stack name removed, see [VaultSecret](../vault/VaultSecret.md)), content type `SshGenerator <name>`: `<name>-publicKey`, `<name>-privateKey`, `<name>-password`.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- Changing `password` generates a new key pair. Feeding it a [RandomPassword](RandomPassword.md) with a rotation policy replaces the key at each rotation.
- `publicKey` is secret-marked; use `pulumi.unsecret` to print it as a stack output.

## 🔗 Reference

- Source: `src/common/SshGenerator.ts`
- Related: [PGPGenerator](PGPGenerator.md), [AzKubernetes](../aks/AzKubernetes.md), [VaultSecrets](../vault/VaultSecrets.md)
