# GroupRole

`GroupRole` creates a pair of Entra ID security groups, contributor and readOnly, with the contributor group nested in the readOnly group.

```typescript
import { GroupRole } from '@drunk-pulumi/azure-components/azAd';
```

## 🚀 Usage

```typescript
import { GroupRole } from '@drunk-pulumi/azure-components/azAd';

// On stack `dev`: `ROL DEV PAYMENTS CONTRIBUTOR` and `ROL DEV PAYMENTS READONLY`.
const payments = new GroupRole('payments', {
  contributor: { members: ['<developer object id>'], description: 'Developers who change the payments resources.' },
  readOnly: { members: ['<support engineer object id>'] },
});

export const paymentsGroups = payments.getOutputs(); // { contributor, readOnly }, each { objectId, displayName }
```

- **Names.** Each group is an [AzRole](AzRole.md) named `<name> contributor` and `<name> readOnly`, so the display names are `ROL <STACK> <NAME> CONTRIBUTOR` and `ROL <STACK> <NAME> READONLY`. The name defaults to the stack name; then it is `ROL <STACK> CONTRIBUTOR` and `ROL <STACK> READONLY`.
- **Descriptions.** Each tier takes its own `description`. An empty or missing one becomes `<tier> group of <name>.`
- **Duplicate names.** `preventDuplicateNames` defaults to `true`: Entra ID refuses a second group with the same name.
- **The env roles.** The env `groupRoles` that [ResourceBuilder](../ResourceBuilder.md) and [EntraIDResources](../EntraIDResources.md) pass to components are a `GroupRole` pair.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| contributor | `ROL <STACK> <NAME> CONTRIBUTOR` | the readOnly group | none: `GroupRole` grants no role itself | `contributor.members` |
| readOnly | `ROL <STACK> <NAME> READONLY` | nothing | none | `readOnly.members` |

`owners` applies to both groups. The roles come from whoever is given the pair: [RsGroup](../common/RsGroup.md) grants the env pair the `rsRoleDefinitions` lists on a resource group, and some components add identities to it.

**PIM and approval.** None. `GroupRole` takes no PIM settings; build the groups on [AzRole](AzRole.md) when you need PIM.

## ⚠️ Gotchas & limits

- The contributor-to-readOnly membership is kept in Entra ID when the stack is destroyed (`retainOnDelete`).
- A `deletedWith` you pass in the resource options is dropped, so the groups are never orphaned by a parent you delete.
- Members added by hand stay: each group ignores member changes made outside Pulumi.

## 🔗 Reference

- Generated API page: [GroupRole](GroupRole.md).
- Related: [AzRole](AzRole.md), [EntraIDResources](../EntraIDResources.md) (`groupRoles`), [RsGroup](../common/RsGroup.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
