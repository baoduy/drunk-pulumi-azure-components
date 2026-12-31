# Automation

`Automation` creates an Azure Automation account that is always private and keyless (public access off, local auth off), with its own user-assigned identity that joins an env group, and an optional CMK key in the vault.

```typescript
import { Automation } from '@drunk-pulumi/azure-components/services';
```

> **Status:** stable
> **Also created by:** `AppResources.automation`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { Automation } from '@drunk-pulumi/azure-components/services';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const auto = new Automation('my-auto', {
  rsGroup: rs.rsGroup.getOutputs(),
});

export const outputs = auto.getOutputs();
```

## 🏭 Production example

`Automation` has no prd check of its own. This adds CMK and the env group membership.

```typescript
const auto = new Automation('my-auto', {
  ...rs.getOutputs(), // rsGroup, groupRoles, vaultInfo, defaultUAssignedId
  enableEncryption: true, // CMK key in the vault
  memberof: 'readOnly', // the account identity joins the env readOnly group, not contributor
});
```

## 🧩 Through AppResources / ResourceBuilder

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  automation: { memberof: 'readOnly' },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `{ name: 'Free' \| 'Basic'; capacity?; family? }` | `{ name: 'Free' }` | Account SKU. |
| `memberof` | `'contributor' \| 'readOnly'` | `'contributor'` | Which env group (from `groupRoles`) the account's own identity joins. |
| `federations` | `Record<string, { subject; issuer? }>` | — | Federated credentials on the account's own identity (see [UserAssignedIdentity](../azAd/UserAssignedIdentity.md)). |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Automation account resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `automation:AutomationAccount` | always |
| `<name>-auto` identity | [UserAssignedIdentity](../azAd/UserAssignedIdentity.md) | always |
| Membership of `<name>-auto` in `groupRoles[memberof]` | `azuread:GroupMember` | `groupRoles` is set |
| CMK key | [EncryptionKey](../vault/EncryptionKey.md) | `enableEncryption` is set |
| Membership of `<name>-auto` in the vault's readOnly group | `azuread:GroupMember` | `enableEncryption` is set and `defaultUAssignedId` is not |
| Vault secrets for `<name>-auto` | [VaultSecrets](../vault/VaultSecrets.md) | `vaultInfo` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Public network access | always off | always off |
| Local (key) auth | always off | always off |

No other difference: `Automation` has no prd guard.

## 🔐 Security and access

- **Identity:** the `<name>-auto` user-assigned identity is always created. It is attached to the account only when `enableResourceIdentity`, `defaultUAssignedId` or `enableEncryption` is set; `defaultUAssignedId` is then attached next to it, and `enableResourceIdentity` adds a system-assigned identity.
- **Encryption:** `enableEncryption` creates a 4096-bit key in the vault and switches the account to Key Vault keys. The key is reached through `defaultUAssignedId` when given, else through `<name>-auto`, which then joins the vault's readOnly group. Needs `vaultInfo`; it throws without it. Without `enableEncryption` the account uses Microsoft-managed keys.
- **Secrets written to the vault:** `<name>-auto-uid-id`, `<name>-auto-uid-clientId` and `<name>-auto-uid-principalId` (the identity's ids; lowercased, stack name removed, see [VaultSecret](../vault/VaultSecret.md)), when `vaultInfo` is set.

**Role map:** None — this component grants no roles and creates no group. Its `<name>-auto` identity joins existing groups:

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| env group | `groupRoles[memberof]` | — | whatever that env group has | `memberof` |
| vault readOnly | the `vaultInfo` vault's readOnly group | — | that group's roles (vault) | only with `enableEncryption` and no `defaultUAssignedId` |

## ⚠️ Gotchas and limits

- With `enableResourceIdentity`, `defaultUAssignedId` and `enableEncryption` all off, `<name>-auto` is created and joins the env group but is not attached to the account, so runbooks cannot use it.
- Without `groupRoles`, `<name>-auto` joins no env group; `memberof` is then ignored.
- There is no input to turn public access or local auth on.

## 🔗 Reference

- Source: `src/services/Automation.ts`
- Related: [UserAssignedIdentity](../azAd/UserAssignedIdentity.md), [KeyVault](../vault/KeyVault.md), [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
