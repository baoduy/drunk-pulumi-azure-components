# Automation

`Automation` creates an Azure Automation account with its own dedicated user-assigned identity.

```typescript
import { Automation } from '@drunk-pulumi/azure-components/services';
```

## 🚀 Usage

```typescript
import { Automation } from '@drunk-pulumi/azure-components/services';
import { ResourceBuilder } from '@drunk-pulumi/azure-components';

const rs = new ResourceBuilder('app', { vaultCreate: {}, groupRolesCreate: {} });

const auto = new Automation('app-automation', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  groupRoles: rs.groupRoles,
  memberof: 'readOnly',
});

export const automationId = auto.getOutputs().id;
```

- **Always private, always keyless.** `publicNetworkAccess` and `disableLocalAuth` are hardcoded `false`/`true` — there is no option to expose this account publicly or to use its classic account-key auth.
- **Own identity, always.** A dedicated user-assigned identity (`<name>-auto`) is created on every deploy, regardless of `enableEncryption` or `enableResourceIdentity`.
- **Env group membership.** That dedicated identity joins `groupRoles[memberof ?? 'contributor']` — the shared env group, not a group of this component's own — whenever `groupRoles` is given; `memberof` defaults to `'contributor'`.
- **CMK.** `enableEncryption: true` creates a 4096-bit Key Vault key; without `defaultUAssignedId`, the dedicated identity also joins the vault's `readOnly` group to unwrap it.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | The dedicated `<name>-auto` identity | `groupRoles[memberof ?? 'contributor']` (the shared env group), when `groupRoles` is given | whatever that env group already has | `memberof` picks which env group (`'contributor'` or `'readOnly'`) |
| — | The same identity, only when `enableEncryption` is on and `defaultUAssignedId` is not given | also the vault's `readOnly` group | none (reads the vault to unwrap the CMK key) | n/a |

**PIM and approval.** None — this component creates no Entra group of its own; any PIM on the env group it joins is configured where that group is created.

## ⚠️ Gotchas & limits

- The account's own `identity` block (the one Azure actually attaches to the Automation account, for runbooks to use) is only set when `enableResourceIdentity`, `defaultUAssignedId`, or `enableEncryption` is in play. With all three off, the dedicated `<name>-auto` identity is still created and still joins the env group, but is never attached to the account itself.
- `sku` defaults to `Free`.
- Without `groupRoles`, the dedicated identity joins no group at all — `memberof` has nothing to point at.

## 🔗 Reference

- Generated API page: [Automation](Automation.md).
- Related: [KeyVault](../vault/KeyVault.md), [GroupRole](../azAd/GroupRole.md) (the env `groupRoles` pair).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
