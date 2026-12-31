# RoleAssignment

`RoleAssignment` creates one Azure RBAC role assignment. You name the role by its display name instead of passing a role definition id.

```typescript
import { RoleAssignment } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** standalone only (no entry-point key), but many components use it to grant their roles

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { RoleAssignment } from '@drunk-pulumi/azure-components/azAd';

const grant = new RoleAssignment('app-reader', {
  roleName: 'Reader',
  principalId: '<principal object id>',
  principalType: 'ServicePrincipal',
  scope: '<resource id>',
});

export const outputs = grant.getOutputs();
```

## 🏭 Production example

The component has no prd-only checks. In production, prefer granting a role to a group instead of a single principal, and give it a description.

```typescript
import { RoleAssignment } from '@drunk-pulumi/azure-components/azAd';

new RoleAssignment('ops-storage-reader', {
  roleName: 'Storage Blob Data Reader',
  principalId: '<group object id>',
  principalType: 'Group',
  scope: '<storage account id>',
  description: 'Ops team reads the audit container.',
});
```

## 🧩 Through AppResources / ResourceBuilder

No entry point has a key for it. These create it for you:

- [AppRegistration](AppRegistration.md) — one per `roleAssignments` entry, granted to the app's service principal.
- [InfraPulumiDeployer](InfraPulumiDeployer.md) — `Owner` on each subscription.
- [ResourceBuilder](../ResourceBuilder.md) — its `roleAssignment()` method grants a role at the builder's resource group.
- Components that grant their groups or identities roles on their own resource, such as [RsGroup](../common/RsGroup.md), [KeyVault](../vault/KeyVault.md), [Logs](../logs/Logs.md), [ServiceBus](../services/ServiceBus.md), [SignalR](../app/SignalR.md), [AzKubernetes](../aks/AzKubernetes.md) and [VirtualMachine](../vm/VirtualMachine.md).

## ⚙️ Inputs

Every input of the `azure-native` `authorization.RoleAssignment` resource is accepted, except `roleDefinitionId`, which `roleName` replaces. The common ones:

| Input | Type | Default | What it does |
|---|---|---|---|
| `roleName` | `string` | — (required) | Display name of the role, for example `'Owner'`, `'Contributor'`, `'Reader'`. Matched without regard to case. |
| `principalId` | `Input<string>` | — (required) | Object id of the user, group or service principal. |
| `principalType` | `Input<string>` | — | `'User'`, `'Group'` or `'ServicePrincipal'`. |
| `scope` | `Input<string>` | — (required) | Resource id, resource group id or subscription id the role applies to. |
| `roleAssignmentName` | `Input<string>` | a new GUID | Name (GUID) of the assignment. |
| `description`, `condition`, `conditionVersion` | `Input<string>` | — | Passed to the assignment unchanged. |

## 📤 Outputs

What `getOutputs()` returns. The same values are public properties of the component.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure id of the role assignment |
| `resourceName` | `Output<string>` | Name (GUID) of the role assignment |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `authorization:RoleAssignment` | always |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any stack check | none | none — the component behaves the same on every stack |

## 🔐 Security and access

- **Identity:** none; it grants a role to the principal you name.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | The principal in `principalId` | nothing | `roleName` (`scope`) | `principalId` |

The grant is standing: the component sets no PIM policy.

## ⚠️ Gotchas and limits

- `roleName` is looked up in a role list bundled with the package, not in your subscription. A name not in that list throws `The role <name> is not found.` before anything is created. Roles you define yourself, such as the one [CustomRoles](CustomRoles.md) creates, are not in the list.
- The match is on the whole display name. `'reader'` matches `Reader`; `'Read'` matches nothing.
- Nothing stops two `RoleAssignment`s with different Pulumi names from granting the same role at the same scope.

## 🔗 Reference

- Source: `src/azAd/RoleAssignment.ts`
- Related: [AppRegistration](AppRegistration.md), [CustomRoles](CustomRoles.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
