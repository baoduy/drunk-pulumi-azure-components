# VirtualMachine

Creates an Azure Virtual Machine and its NIC with generated admin credentials stored in the vault, platform patching, host encryption and trusted launch on by default, a weekly maintenance window, and optional auto-shutdown/start schedules, extensions, customer-managed-key disks and just-in-time (JIT) access through an Entra group.

```typescript
import { VirtualMachine } from '@drunk-pulumi/azure-components/vm';
```

> **Status:** stable
> **Also created by:** `AppResources.virtualMachine`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: a Linux VM on the default Ubuntu 24.04 arm64 image and `Standard_D4ps_v6` size.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { VirtualMachine } from '@drunk-pulumi/azure-components/vm';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const vm = new VirtualMachine('my-vm', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo, // stores the admin login and password
  network: { subnetId: '<subnet id>' },
  osProfile: { linuxConfiguration: {} },
});

export const outputs = vm.getOutputs();
```

## 🏭 Production example

The component has no prd checks; in a prd stack it only pins the VM to zone `1`. This configuration signs in with Entra through Bastion and keeps the disks on a customer-managed key.

```typescript
const vm = new VirtualMachine('my-vm', {
  ...rs.getOutputs(),                         // rsGroup, vaultInfo, diskEncryptionSet…
  enableResourceIdentity: true,               // required by jitAccess.entraLogin
  enableEncryption: true,                     // with diskEncryptionSet: CMK on every disk
  network: { subnetId: '<subnet id>' },
  osProfile: { linuxConfiguration: {} },
  schedule: { autoShutdownTime: '2200', timeZone: 'Singapore Standard Time' },
  jitAccess: {
    bastionId: '<bastion id>',
    entraLogin: true,                         // members sign in with their Entra account
    disableLocalAccount: true,                // only after one Entra sign-in has worked
  },
});
```

`rs` here is a `ResourceBuilder` created with `diskEncryptionCreate` (see [DiskEncryptionSet](DiskEncryptionSet.md)).

## 🧩 Through AppResources / ResourceBuilder

`AppResources` passes its shared inputs except `network` (a VM's `network` has a different shape), and its vault. `network` is required in the block.

```typescript
import { AppResources } from '@drunk-pulumi/azure-components';

new AppResources('my-stack', {
  ...rs.getOutputs(),
  virtualMachine: { network: { subnetId: '<subnet id>' }, osProfile: { linuxConfiguration: {} } },
});
```

## ⚙️ Inputs

Only the inputs this component adds or changes. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`, `diskEncryptionSet`) are on the [Common inputs](../types.md) page. Every other `compute.VirtualMachineArgs` property except `identity`, `networkProfile`, `resourceGroupName` and `location` is passed to Azure as is.

| Input | Type | Default | What it does |
|---|---|---|---|
| `network.subnetId` | `Input<string>` | required | Subnet of the NIC. |
| `network.nicType` | `NetworkInterfaceNicType` | `'Standard'` | NIC type. |
| `osProfile` | `OSProfileArgs` without `adminUsername` / `adminPassword` | — | `windowsConfiguration` makes it a Windows VM; anything else is treated as Linux. |
| `hardwareProfile.vmSize` | `string` | `Standard_D4as_v6` (Windows), `Standard_D4ps_v6` (Linux, arm64) | VM size. |
| `storageProfile.imageReference` | `ImageReferenceArgs` | Windows 11 24H2 Pro; Ubuntu 24.04 LTS (`server-arm64` on an arm64 size, `server` otherwise) | OS image. |
| `storageProfile.osDisk` | `OSDiskArgs` without `encryptionSettings` | `{ createOption: 'FromImage' }` when `storageProfile` is left out | OS disk. |
| `storageProfile.dataDisks` | `DataDiskArgs[]` without `managedDisk` | `[]` | Data disks. |
| `storageProfile.storageAccountType` | `StorageAccountTypes` | `'StandardSSD_LRS'` | Disk type of the OS disk and every data disk. |
| `storageProfile.securityEncryptionType` | `SecurityEncryptionTypes` | — | Adds a disk `securityProfile` with that type to every disk. |
| `securityProfile` | `SecurityProfileArgs` | trusted launch (secure boot, vTPM) on a gen2 image, plus `encryptionAtHost: true` | Given, it replaces trusted launch; `encryptionAtHost` stays `true` unless it says `false`. |
| `zones` | `string[]` | `['1']` in prd, none elsewhere | Availability zone. |
| `schedule.autoShutdownTime` | `string` (e.g. `'2200'`) | — | Daily shutdown schedule. |
| `schedule.autoStartTime` | `string` (e.g. `'0900'`) | — | Daily start schedule. |
| `schedule.timeZone` | `string` | — | Time zone of both schedules; also the maintenance window's (`'Singapore Standard Time'` when left out). |
| `schedule.emailNotification` / `schedule.webHook` | `string[]` / `string` | — | Either one turns on a notification 30 minutes before each schedule runs. |
| `extensions` | `VirtualMachineExtensionArgs & { name }` list | — | One VM extension per entry. |
| `maintenance` | `{ maintenanceScope?, recurEvery? }` or `false` | `OSImage`, `'1Week Saturday,Sunday'` | Maintenance window; `false` creates none. |
| `jitAccess.members` / `jitAccess.owners` | `Input<string>[]` | — | Members and owners of the JIT group. Left out, the group starts empty, ready for just-in-time membership. |
| `jitAccess.bastionId` | `Input<string>` | — | Bastion host the members connect through; adds `Reader` on it. |
| `jitAccess.entraLogin` | `boolean` | — | Installs the Entra login extension and grants `Virtual Machine Administrator Login`. Needs `enableResourceIdentity`. |
| `jitAccess.disableLocalAccount` | `boolean` | — | Disables the local admin inside the guest and removes its vault secrets. Needs `entraLogin`. Setting it back to `false` re-enables the account. |

Maintenance window length by scope: `OSImage` 8 hours, `Resource` 5 hours, `InGuestPatch` and any other scope 4 hours. It starts at 00:00 on the day after the deploy. `InGuestPatch` installs Critical, Security, UpdateRollup, FeaturePack and ServicePack updates.

## 📤 Outputs

What `getOutputs()` returns, plus the other public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |
| `jitGroup` | `AsOutput<GroupRoleOutput>` \| `undefined` | public property, not in `getOutputs()`; the JIT group, when `jitAccess` is set |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `azure-native:compute:VirtualMachine` | always |
| `<name>` NIC | `azure-native:network:NetworkInterface` | always |
| Admin login and password | random values | always |
| Vault secrets `<name>-login`, `<name>-pass` | Key Vault secrets | `vaultInfo` is set and `jitAccess.disableLocalAccount` is not |
| Keys `<name>-key`, `<name>-disk` | Key Vault keys, through [EncryptionKey](../vault/EncryptionKey.md) | `enableEncryption` without `diskEncryptionSet` |
| `shutdown-computevm-<vm name>` | `azure-native:devtestlab:GlobalSchedule` | `schedule.autoShutdownTime` |
| `startup-computevm-<vm name>` | `azure-native:devtestlab:GlobalSchedule` | `schedule.autoStartTime` |
| `<name>-<extension name>` | `azure-native:compute:VirtualMachineExtension` | one per `extensions` entry |
| `<name>-maintenance` + assignment | `azure-native:maintenance:MaintenanceConfiguration`, `ConfigurationAssignment` | `maintenance` is not `false` |
| JIT group `ROL <STACK> <NAME> JIT` | Entra group, through [AzRole](../azAd/AzRole.md) | `jitAccess` |
| JIT role assignments | [RoleAssignment](../azAd/RoleAssignment.md) | `jitAccess` |
| `<name>-aad-login` | `AADLoginForWindows` 2.2 / `AADSSHLoginForLinux` 1.0 extension | `jitAccess.entraLogin` |
| `<name>-local-account` | `azure-native:compute:VirtualMachineRunCommandByVirtualMachine` | `jitAccess.entraLogin` |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| `zones` left out | no zone | zone `['1']` |
| Any throw or warning | none | none |

## 🔐 Security and access

- **Identity:** none unless asked. `enableResourceIdentity` adds a system-assigned identity, `defaultUAssignedId` a user-assigned one; with both, the VM gets both. `jitAccess.entraLogin` throws at construction without `enableResourceIdentity`.
- **Admin account:** Azure needs one, so the component always generates it: the login is `<name>-admin-<6 random characters>`, cut to 20 characters with dashes removed, and the password is 20 characters without special characters.
- **Patching:** Windows gets automatic updates, hotpatching and `AutomaticByPlatform` patch and assessment modes; Linux gets `AutomaticByPlatform` patch and assessment modes. Values in your `windowsConfiguration` / `linuxConfiguration` win.
- **Encryption:**
  - Host encryption is on unless `securityProfile.encryptionAtHost` is `false`.
  - `enableEncryption` with `diskEncryptionSet` puts that set on the OS disk and every data disk.
  - `enableEncryption` without `diskEncryptionSet` uses Azure Disk Encryption with two new vault keys; `vaultInfo` is then required.
- **Secrets written to the vault:** `<name>-login` and `<name>-pass`, the admin credentials, while the local account is in use. They are not retained: turning on `jitAccess.disableLocalAccount` deletes them.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| JIT (only with `jitAccess`) | `ROL <STACK> <NAME> JIT` | nothing | `Desktop Virtualization Power On Off Contributor` (VM), `Reader` (VM, NIC, and `jitAccess.bastionId` when given), `Virtual Machine Administrator Login` (VM, with `jitAccess.entraLogin`) | `jitAccess.members`, `jitAccess.owners` |

The JIT group has no PIM settings of its own.

## ⚠️ Gotchas and limits

- `diskEncryptionSet` without `enableEncryption` is ignored: the disks are not put on the set.
- The power role lets JIT members start, restart, stop and deallocate the VM, without the delete and disk rights `Virtual Machine Contributor` would also give.
- `jitAccess.entraLogin` and `disableLocalAccount` run an extension and a run command inside the guest: the VM must be running during the deploy.
- `jitAccess.disableLocalAccount` only disables the account inside the guest (Windows: `Disable-LocalUser`; Linux: locked and expired, which also stops its SSH keys). Azure keeps the admin in `osProfile`. To get back in, set it to `false` again.
- Trusted launch is added only for an image this code knows is gen2: the default images, or an image whose `sku` or `offer` contains `gen2` or `-g2`. Any other image, such as one given by id only, gets no trusted launch.
- The NIC and Bastion role assignments are not deleted with the VM; they are deleted as their own resources.
- A VM sits in one zone: unlike AKS node pools, it is never spread over three zones by default.

## 🔗 Reference

- Source: `src/vm/VirtualMachine.ts`
- Related: [DiskEncryptionSet](DiskEncryptionSet.md), [EncryptionKey](../vault/EncryptionKey.md), [KeyVault](../vault/KeyVault.md), [Basion](../vnet/Basion.md), [AzRole](../azAd/AzRole.md), [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
