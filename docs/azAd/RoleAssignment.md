# RoleAssignment

`RoleAssignment` is the primitive that wraps `Microsoft.Authorization/roleAssignments`: it grants one Azure RBAC role, looked up by display name, to a principal at a scope. Nearly every other component that grants an Azure role (`SignalR`, `AppRegistration`, `Apim`, and `BaseResourceComponent`'s own `roleAssignment`/`grantPermissionsToIdentity` helpers) is built on it.

```typescript
import { RoleAssignment } from '@drunk-pulumi/azure-components/azAd';
```

## 🚀 Usage

```typescript
import { RoleAssignment } from '@drunk-pulumi/azure-components/azAd';

new RoleAssignment('grant', {
  principalId: '<principal object id>',
  principalType: 'ServicePrincipal',
  roleName: 'Reader',
  scope: '<resource id>',
});
```

- **Role lookup.** `roleName` is matched case-insensitively against the library's built-in role list; a name that matches nothing throws `The role <name> is not found.` before any Azure resource is created.
- **Pass-through.** `principalId`, `principalType`, `scope`, `condition`, `conditionVersion`, `description` and `delegatedManagedIdentityResourceId` all pass straight through to the underlying role assignment; only `roleDefinitionId` is replaced by the `roleName` lookup.
- **Outputs.** `id` and `resourceName` of the created role assignment — nothing else.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | The principal you name (`principalId` / `principalType`) | nothing | `roleName`, at `scope` | every field is a direct constructor argument: `principalId`, `principalType`, `scope`, `roleName` |

**PIM and approval.** None: `RoleAssignment` sets no PIM policy — it is a plain, standing grant.

## ⚠️ Gotchas & limits

- The `roleName` lookup only searches the library's generated built-in role list; a custom (non-built-in) Azure role name throws the same "not found" error as a typo.
- The match is case-insensitive on the role's exact display name (`'Reader'`, not `'reader role'` or a partial name).
- Nothing in this component stops you from granting the same role twice at the same scope under two different Pulumi resource names; Azure itself is the only guard against a true duplicate assignment.

## 🔗 Reference

- Generated API page: [RoleAssignment](RoleAssignment.md).
- Related: [AppRegistration](AppRegistration.md), [SignalR](../app/SignalR.md), [Apim](../apim/Apim.md) (all grant roles through this component).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
