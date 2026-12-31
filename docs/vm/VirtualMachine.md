# VirtualMachine

`VirtualMachine` creates an Azure Virtual Machine, its NIC, and optional schedule, extensions, maintenance and just-in-time (JIT) access.

```typescript
import { VirtualMachine } from '@drunk-pulumi/azure-components/vm';
```

## 🚀 Usage

```typescript
import { VirtualMachine } from '@drunk-pulumi/azure-components/vm';
import { ResourceBuilder } from '@drunk-pulumi/azure-components';

const rs = new ResourceBuilder('app', { vaultCreate: {} });

const vm = new VirtualMachine('app-vm', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  enableResourceIdentity: true,
  network: { subnetId: '<subnet id>' },
  osProfile: { linuxConfiguration: {} },
  jitAccess: {
    members: ['<on-call object id>'],
    bastionId: '<bastion id>',
    entraLogin: true,
  },
});

export const jitGroup = vm.jitGroup;
```

- **Admin credentials.** A random login/password pair is always generated and, unless `jitAccess.disableLocalAccount` is set, written to the vault as `login`/`pass`. Turning `disableLocalAccount` on later deletes that vault entry (the secrets resource is not created, and is not retained).
- **`jitAccess` needs resource identity for Entra sign-in.** `jitAccess.entraLogin` throws at construction unless `enableResourceIdentity` is also set; `jitAccess.disableLocalAccount` throws unless `jitAccess.entraLogin` is set.
- **Disk defaults.** `storageProfile.storageAccountType` defaults to `StandardSSD_LRS`; `encryptionAtHost` defaults to `true` unless a caller-supplied `securityProfile` says otherwise.
- **Trusted launch is automatic** when the OS image is gen2-capable (the package's own default images, or a caller image whose `sku`/`offer` carries a gen2 marker); an image this code cannot classify (e.g. id-only) skips trusted launch instead of guessing.
- **CMK paths don't mix.** `enableEncryption` without `diskEncryptionSet` builds legacy Azure Disk Encryption (two vault-referenced keys); passing `diskEncryptionSet` instead attaches that disk encryption set to the OS and data disks. The two are mutually exclusive in this component's logic.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| The JIT group, only when `jitAccess` is set | `ROL <STACK> <NAME> JIT`, upper case | nothing | `Desktop Virtualization Power On Off Contributor` (VM), `Reader` (VM, NIC, and `jitAccess.bastionId` when given), `Virtual Machine Administrator Login` (VM) when `jitAccess.entraLogin` | `jitAccess.members` / `jitAccess.owners` |

**PIM and approval.** None: the JIT `AzRole` is created with no `pim` block and no `enablePIM`.

## ⚠️ Gotchas & limits

- The power-on/off role deliberately excludes delete and disk rights that `Virtual Machine Contributor` would also grant — members of the JIT group can start/stop/restart/deallocate and connect through Bastion, nothing more.
- `jitAccess.entraLogin` installs `AADLoginForWindows`/`AADSSHLoginForLinux` and runs a guest script to enable/disable the local account; both need the VM running during deploy.
- `jitAccess.disableLocalAccount` only disables the account inside the guest (Windows: `Disable-LocalUser`; Linux: locked and expired, which also stops its SSH keys) — the account itself cannot be removed from `osProfile` (Azure requires it and treats it as immutable).
- `maintenance: false` skips the maintenance configuration entirely; otherwise it defaults to `OSImage` scope, an 8-hour window, and a Saturday/Sunday weekly recurrence.
- A VM is zoned to a single zone (`zones` default `['1']` in prd) — unlike AKS node pools or scale sets, it never spreads across zones by default.

## 🔗 Reference

- Generated API page: [VirtualMachine](VirtualMachine.md).
- Related: [DiskEncryptionSet](DiskEncryptionSet.md) (CMK path), [KeyVault](../vault/KeyVault.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
