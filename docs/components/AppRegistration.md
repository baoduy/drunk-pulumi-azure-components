# AppRegistration

`AppRegistration` creates an Entra ID application and its service principal, plus everything hung off them: a client secret, certificates, federated credentials, one Entra ID group per app role built on [AzRole](AzRole.md), Azure RBAC role assignments on the service principal, group memberships, and vault secrets.

```typescript
import { AppRegistration } from '@drunk-pulumi/azure-components/azAd';
```

## 🚀 Usage

```typescript
import { AppRegistration } from '@drunk-pulumi/azure-components/azAd';

new AppRegistration('billing-api', {
  vaultInfo: { id: '<vault id>', resourceName: 'kv', resourceGroupName: 'rg' },
  enableClientSecret: true,
  appRoles: [
    {
      id: '11111111-1111-1111-1111-111111111111',
      value: 'Reader',
      displayName: 'Reader',
      description: 'Can read billing data',
      allowedMemberTypes: ['User'],
      members: ['<user or service principal object id>'],
    },
  ],
  roleAssignments: [{ roleName: 'Reader', scope: '<resource id>' }],
  memberof: [{ objectId: '<group object id>', displayName: 'env-readonly' }],
});
```

- **Service principal.** `servicePrincipal.enable` defaults to `true`. Set it to `false` to create only the Application — then `roleAssignments` must be empty, or construction throws, since the service principal is what every role assignment is granted to.
- **Secrets.** `enableClientSecret` creates a password credential on the app (`clientSecretOptions` controls its expiry and rotation). `servicePrincipal.disablePassword` defaults to `true` — no service-principal password, and no `principal-secret` vault entry, unless set to `false`.
- **App roles.** Declaring any `appRoles` forces `appRoleAssignmentRequired: true` on the service principal, so only assigned principals can sign in. Only a role whose `allowedMemberTypes` includes `'User'` and that is not disabled gets its own group; list users or service principals in `members` — Entra ID ignores nested groups in app role assignments.
- **Default access.** `servicePrincipal.assignedGroupIds` assigns each listed group to the app's first declared role (`appRoles[0].id`), or to Entra ID's all-zero "default access" role when the app declares none — a separate mechanism from the per-role `AzRole` groups below.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| One per enabled app role (`allowedMemberTypes` includes `'User'`, not disabled) | `ROL <STACK> <NAME>-<ROLE VALUE>`, upper case (`ROL <NAME>-<ROLE VALUE>` if the combined name already contains the stack) | nothing | Entra app role `<role value>` on the app's service principal — an Entra app-role assignment, not an Azure RBAC role | `appRoles[].members` (users or service principals only) |
| — | The app's service principal | `memberof` (caller-named groups) | Each `roleAssignments[].roleName`, at `roleAssignments[].scope` | set through `roleAssignments`, not a membership list |

**PIM and approval.** None: the per-role `AzRole` groups are created with only `members` set, so `assignableToRole`, `enablePIM`, `eligibleMembers` and `eligibleOwners` are never set here. `AppRegistration` sets no PIM policy anywhere.

## ⚠️ Gotchas & limits

- `servicePrincipal.enable: false` together with a non-empty `roleAssignments` throws at construction (`AppRegistration '<name>' sets roleAssignments but servicePrincipal.enable is false.`).
- Credentials hung off the `Application` itself (certificates, federated credentials, the default identifier URI, pre-authorized apps) are deleted together with the app. `roleAssignments` (the Azure RBAC grants) are **not** deleted with the service principal — only `memberof` group memberships and the per-app-role Entra assignment are.
- The per-role `AzRole` groups outlive the service principal: replacing it (for example, a change that forces the service principal to be recreated) does not delete these groups.
- This component strips any caller-supplied `deletedWith` (for example, `Apim`'s) before calling its own base constructor, so a parent component's deletion never deletes this app, its groups, or its vault secrets.
- Vault secrets, only with `vaultInfo` set: `<name>-client-id` always; `<name>-client-secret` only with `enableClientSecret`; `<name>-principal-id` unless `servicePrincipal.enable: false`; `<name>-principal-secret` only with `servicePrincipal.disablePassword: false`.

## 🔗 Reference

- Generated API page: [AppRegistration](../azAd/AppRegistration.md).
- Related: [AzRole](AzRole.md) (the app-role groups), [RoleAssignment](RoleAssignment.md) (`roleAssignments`), [Apim](Apim.md) (Entra sign-in identity).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
