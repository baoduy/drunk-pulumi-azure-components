# ResourceBuilder

`ResourceBuilder` composes the standard Azure environment for a stack: a resource group, plus whichever optional pieces you ask for — env role groups, a Key Vault, a Log Analytics workspace, a disk encryption set, a VNet and default identities — each wired to the others.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
```

## 🚀 Usage

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';

const app = new ResourceBuilder('demo', {
  vaultCreate: { groupMembers: { contributor: ['<deployer object id>'] } },
  logsCreate: { workspace: { enabled: true } },
  defaultUAssignedIdCreate: {},
});

export const vaultInfo = app.getOutputs().vaultInfo;
export const rsGroup = app.getOutputs().rsGroup;
```

- `resourceGroupName` is not settable here: `ResourceBuilderArgs` omits it, along with every other common prop, from `RsGroupArgs`. Pulumi auto-names the resource group.
- Every piece is optional and independent: `groupRolesCreate`, `vaultCreate`, `defaultUAssignedIdCreate`, `defaultAppIdentityCreate`, `diskEncryptionCreate` and `vnetCreate` each create their resource only when given. `groupRolesCreate` and `defaultAppIdentityCreate` are deprecated in favor of `EntraIDResources`.
- Passing an existing instance (`groupRoles`, `vaultInfo`) instead of the matching `*Create` block reuses that instance; the `*Create` block is then ignored.
- `defaultUAssignedIdCreate`'s identity joins the Key Vault's own `readOnly` group automatically, unless `joinVaultReadOnly: false`. Its `memberof` only picks its env group (`readOnly` by default), not a vault group.
- `defaultAppIdentityCreate`'s identity joins the Key Vault group named by its own `memberof` (`readOnly` by default) — so a `memberof: 'contributor'` identity joins the vault's contributor group, not `readOnly`.
- `addIdentityToRole` and `roleAssignment` are public helper methods for adding a principal to an env group, or granting it a role at the resource group's scope, after construction.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| Env contributor (optional, deprecated `groupRolesCreate`) | `ROL <STACK> <NAME> CONTRIBUTOR` ([GroupRole](azAd/GroupRole.md); `<NAME>` is `groupRolesCreate.name`, else the component name) | env readOnly | none: `ResourceBuilder` grants no role itself — `RsGroup` grants whatever `roleAssignments` lists to these groups | `groupRolesCreate.contributor.members` |
| Env readOnly (optional, deprecated `groupRolesCreate`) | `ROL <STACK> <NAME> READONLY` | nothing | same as above | `groupRolesCreate.readOnly.members` |
| — | `defaultUAssignedIdCreate`'s identity | Key Vault `readOnly` group (unless `joinVaultReadOnly: false`); its env group per `memberof` | none granted by `ResourceBuilder` itself | automatic |
| — | `defaultAppIdentityCreate`'s identity | Key Vault group at its `memberof` tier (default `readOnly`); its env group per `memberof` | none granted by `ResourceBuilder` itself | automatic |

**PIM and approval.** None: `groupRolesCreate` cannot enable PIM — it only accepts `members` and `description` per tier, never `enablePIM` or `pim`. Build the env groups with `EntraIDResources` instead if people need eligible rather than standing membership.

## ⚠️ Gotchas & limits

- When both an existing instance (`vaultInfo`, `groupRoles`) and its `*Create` block are given, the existing instance wins and the `*Create` block is ignored.
- `groupRolesCreate` and `defaultAppIdentityCreate` are deprecated; moving an existing stack onto `EntraIDResources` instead recreates those groups or the app registration unless the resources are aliased.
- `defaultUAssignedIdCreate.memberof` and `joinVaultReadOnly` are independent: the first picks the identity's env group, the second alone decides vault group membership.
- A `roleAssignment()` grant carries no `deletedWith`, so removing the `ResourceBuilder` still deletes the grant rather than orphaning it.
- `vnetCreate` and `diskEncryptionCreate` both receive the same `groupRoles` and `vaultInfo` as everything else; there is no way to give one of them a different vault or group pair without constructing it outside `ResourceBuilder`.

## 🔗 Reference

- Generated API page: [ResourceBuilder](ResourceBuilder.md).
- Related: [RsGroup](common/RsGroup.md) (what `rsGroup` is), [GroupRole](azAd/GroupRole.md) (`groupRolesCreate`), [KeyVault](vault/KeyVault.md) (`vaultCreate`), [Logs](logs/Logs.md) (`logsCreate`), [DiskEncryptionSet](vm/DiskEncryptionSet.md) (`diskEncryptionCreate`), [AppResources](AppResources.md) (typically layered on top, reusing this builder's `rsGroup`/`groupRoles`/`vaultInfo`).
- [Access and permissions reference](access-and-permissions.md).
