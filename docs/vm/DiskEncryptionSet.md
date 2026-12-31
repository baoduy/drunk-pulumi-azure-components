# DiskEncryptionSet

`DiskEncryptionSet` creates an Azure Disk Encryption Set backed by a Key Vault key, for customer-managed-key disk encryption on VMs and VM disks.

```typescript
import { DiskEncryptionSet } from '@drunk-pulumi/azure-components/vm';
```

## 🚀 Usage

```typescript
import { DiskEncryptionSet } from '@drunk-pulumi/azure-components/vm';
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import * as compute from '@pulumi/azure-native/compute';

const rs = new ResourceBuilder('app', { vaultCreate: {} });

const des = new DiskEncryptionSet('app-des', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  encryptionType: compute.DiskEncryptionSetType.EncryptionAtRestWithPlatformAndCustomerKeys,
});

export const diskEncryptionSetId = des.getOutputs().id;
```

- **Always encrypted.** There is no on/off flag: every `DiskEncryptionSet` creates its own 4096-bit Key Vault key and wraps disks with it.
- **Default type.** `encryptionType` defaults to `EncryptionAtRestWithPlatformAndCustomerKeys`; only `ConfidentialVmEncryptedWithCustomerKey` turns off automatic key-version rotation.
- **Identity.** System-assigned unless `defaultUAssignedId` is given, in which case it uses that identity (plus system-assigned too, when `enableResourceIdentity` is also set).

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | The disk encryption set's own identity, only when `defaultUAssignedId` is not given | the vault's `readOnly` group | none (reads the vault to unwrap its key) | n/a |

**PIM and approval.** None — this component creates no Entra group.

## ⚠️ Gotchas & limits

- Changing `encryptionType` replaces the whole resource (`deleteBeforeReplace: true`); every disk still referencing the old set needs to move to the new one.
- With `defaultUAssignedId` given, this component's own identity joins no vault group — only the shared default identity's own vault membership (set up elsewhere) matters.

## 🔗 Reference

- Generated API page: [DiskEncryptionSet](DiskEncryptionSet.md).
- Related: [VirtualMachine](VirtualMachine.md) (consumes `diskEncryptionSet`), [KeyVault](../vault/KeyVault.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
