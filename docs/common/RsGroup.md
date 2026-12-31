# RsGroup

`RsGroup` creates an Azure resource group and grants the env `groupRoles` (`contributor`, `readOnly`) the role lists you name in `roleAssignments`, scoped to that resource group. It refuses the role lists that belong to a component's own groups.

```typescript
import { RsGroup } from '@drunk-pulumi/azure-components/common';
```

> **Status:** stable
> **Also created by:** `ResourceBuilder` (always, as `rs.rsGroup`)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { RsGroup } from '@drunk-pulumi/azure-components/common';

const rg = new RsGroup('my-stack');

export const outputs = rg.getOutputs();
```

## 🏭 Production example

`RsGroup` has no prd check. This grants the env groups the storage and search data roles on the group.

```typescript
import { rsRoleDefinitions } from '@drunk-pulumi/azure-components';
import { RsGroup } from '@drunk-pulumi/azure-components/common';

const rg = new RsGroup('my-stack', {
  groupRoles: envGroupRoles, // the env pair, e.g. from EntraIDResources
  roleAssignments: [rsRoleDefinitions.storage, rsRoleDefinitions.search],
});
```

## 🧩 Through AppResources / ResourceBuilder

`ResourceBuilder` always creates one `RsGroup`, named after the builder, and passes it its own `groupRoles`. Its other inputs (`roleAssignments`, `resourceGroupName`, `tags`) go on the builder:

```typescript
const rs = new ResourceBuilder('my-stack', {
  groupRoles: envGroupRoles,
  roleAssignments: [rsRoleDefinitions.storage],
});

export const rsGroup = rs.rsGroup.getOutputs();
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`groupRoles`, `vaultInfo`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `roleAssignments` | `RsRoleDefinitionType[]` | — | Role lists to grant. Each list's `readOnly` roles go to `groupRoles.readOnly` and its `contributor` roles to `groupRoles.contributor`, at this resource group's scope. |
| `resourceGroupName` | `string` | — | The Azure name of the resource group. |
| `tags` | `Record<string, string>` | — | Resource group tags. |

There is no `location` input: set it on the stack with `pulumi config set azure-native:location <region>`.

Each `roleAssignments` entry is either an entry of `rsRoleDefinitions` (for example `rsRoleDefinitions.storage`, or `rsRoleDefinitions.storage.getReadOnly()` for the readOnly roles only) or a hand-built `{ readOnly: [...], contributor: [...] }` list.

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `resourceGroupName` | `Output<string>` | |
| `location` | `Output<string>` | |
| `id` | `Output<string>` | Public property only; not in `getOutputs()`. |

`getOutputs()` returns `{ resourceGroupName, location }`, the `rsGroup` shape every other component takes.

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `resources:ResourceGroup` | always |
| One role assignment per role per tier | [RoleAssignment](../azAd/RoleAssignment.md) | `roleAssignments` and `groupRoles` are both set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none |

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map:** `RsGroup` creates no group; it grants roles to the two groups passed in `groupRoles`.

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| readOnly | the `groupRoles.readOnly` group passed in | unchanged | each `roleAssignments[].readOnly` role (resource group) | set where `groupRoles` was created |
| contributor | the `groupRoles.contributor` group passed in | unchanged | each `roleAssignments[].contributor` role (resource group) | set where `groupRoles` was created |

## ⚠️ Gotchas and limits

- An `rsRoleDefinitions` entry marked `allowResourceGroupScope: false` — `aks`, `keyVault`, `logs`, `serviceBus` — throws before any resource is created: `RsGroup '<name>': the '<entry>' role list cannot be granted at resource-group scope; its component grants it through its own groups.` `getReadOnly()` / `getContributor()` of those entries are refused the same way.
- A hand-built list carries no such flag, so it is granted exactly as given.
- `rsRoleDefinitions.rsGroup` grants nothing on purpose: resource-group `Reader` would let the env readOnly group query every Log Analytics workspace in the group.
- With no `roleAssignments` or no `groupRoles`, nothing is granted.
- The role assignments are deleted with the resource group.

## 🔗 Reference

- Source: `src/common/RsGroup.ts`
- Related: [ResourceBuilder](../ResourceBuilder.md), [GroupRole](../azAd/GroupRole.md), [RoleAssignment](../azAd/RoleAssignment.md), [KeyVault](../vault/KeyVault.md), [Logs](../logs/Logs.md), [AzKubernetes](../aks/AzKubernetes.md), [ServiceBus](../services/ServiceBus.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
