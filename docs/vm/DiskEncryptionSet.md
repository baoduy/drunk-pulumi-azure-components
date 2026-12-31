# DiskEncryptionSet

Creates an Azure Disk Encryption Set wrapped by its own 4096-bit Key Vault key, so VM disks and AKS node disks can be encrypted with a customer-managed key; key-version rotation is on and the set's identity is given read access to the vault.

```typescript
import { DiskEncryptionSet } from '@drunk-pulumi/azure-components/vm';
```

> **Status:** stable
> **Also created by:** `ResourceBuilder.diskEncryptionCreate` · [AzKubernetes](../aks/AzKubernetes.md) (with `enableEncryption`)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack. `vaultInfo` is required: the key lives in that vault.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { DiskEncryptionSet } from '@drunk-pulumi/azure-components/vm';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const des = new DiskEncryptionSet('my-des', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  encryptionType: 'EncryptionAtRestWithPlatformAndCustomerKeys',
});

export const outputs = des.getOutputs();
```

## 🏭 Production example

The component has no prd checks. This configuration lets the stack's shared identity unwrap the key, so the set holds no vault membership of its own.

```typescript
const des = new DiskEncryptionSet('my-des', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  defaultUAssignedId: rs.defaultUAssignedId?.getOutputs(), // shared identity already in the vault readOnly group
  encryptionType: 'EncryptionAtRestWithPlatformAndCustomerKeys',
});
```

## 🧩 Through AppResources / ResourceBuilder

`ResourceBuilder` creates one set for the stack and exposes it as `rs.diskEncryptionSet`. It passes its own resource group, vault, group roles and default user-assigned identity, and `encryptionType` falls back to `EncryptionAtRestWithPlatformAndCustomerKeys` (the type still asks for the field).

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';

const rs = new ResourceBuilder('my-stack', {
  vaultCreate: {},
  diskEncryptionCreate: { encryptionType: 'EncryptionAtRestWithPlatformAndCustomerKeys' },
});

const desId = rs.diskEncryptionSet?.id;
```

Pass `rs.getOutputs().diskEncryptionSet` as `diskEncryptionSet` to [VirtualMachine](VirtualMachine.md) or [AzKubernetes](../aks/AzKubernetes.md).

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `encryptionType` | `compute.DiskEncryptionSetType` | required | The encryption the set applies. `ConfidentialVmEncryptedWithCustomerKey` turns automatic key-version rotation off; every other type keeps it on. |

How the shared identity inputs change the set's identity:

| `defaultUAssignedId` | `enableResourceIdentity` | Identity |
|---|---|---|
| not set | any | system-assigned |
| set | not set | the user-assigned identity only |
| set | `true` | system-assigned and the user-assigned identity |

## 📤 Outputs

What `getOutputs()` returns. `id` and `resourceName` are also public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id; what `diskEncryptionSet` inputs take |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` key (4096-bit RSA) | Key Vault key, through [EncryptionKey](../vault/EncryptionKey.md) | always |
| `<name>` | `azure-native:compute:DiskEncryptionSet` | always |
| Membership of the set's identity in the vault `readOnly` group | `azuread:GroupMember` | `defaultUAssignedId` is not set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none — the component behaves the same in every stack |

## 🔐 Security and access

- **Identity:** see the identity table under Inputs. There is always an identity, because the set always unwraps a key.
- **Encryption:** always on. Every set creates its own key in `vaultInfo` and points `activeKey` at it; there is no flag to turn it off.
- **Secrets written to the vault:** none. The key is a vault key, not a secret.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | the set's own identity, only when `defaultUAssignedId` is not set | the vault's `readOnly` group | none granted here (vault roles come from [KeyVault](../vault/KeyVault.md)) | automatic |

## ⚠️ Gotchas and limits

- Leaving out `vaultInfo` throws at construction: the key cannot be created without a vault.
- Changing `encryptionType` deletes the set and creates a new one (delete before replace). Every disk still pointing at the old set has to move to the new one.
- With `defaultUAssignedId` set, nothing here grants vault access: the shared identity must already be in the vault's `readOnly` group (`ResourceBuilder` does that for the identity it creates).

## 🔗 Reference

- Source: `src/vm/DiskEncryptionSet.ts`
- Related: [VirtualMachine](VirtualMachine.md) (`diskEncryptionSet`), [AzKubernetes](../aks/AzKubernetes.md) (`enableEncryption`, `diskEncryptionSet`), [EncryptionKey](../vault/EncryptionKey.md), [KeyVault](../vault/KeyVault.md), [ResourceBuilder](../ResourceBuilder.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
