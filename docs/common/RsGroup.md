# RsGroup

`RsGroup` creates the Azure resource group and grants the env `groupRoles` (`contributor`, `readOnly`) the role lists named in `roleAssignments`, scoped to that resource group. It creates no group of its own.

```typescript
import { RsGroup } from '@drunk-pulumi/azure-components/common';
```

## 🚀 Usage

```typescript
import { RsGroup } from '@drunk-pulumi/azure-components/common';
import { GroupRole, rsRoleDefinitions } from '@drunk-pulumi/azure-components/azAd';

const groupRoles = new GroupRole('demo', { contributor: { members: ['<contributor object id>'] } }).getOutputs();

const rg = new RsGroup('demo', {
  groupRoles,
  roleAssignments: [rsRoleDefinitions.storage, rsRoleDefinitions.iotHub],
});

export const rsGroupId = rg.id;
```

- `roleAssignments` entries come from `rsRoleDefinitions` (`src/azAd/helpers/rsRoleDefinition.ts`) — pass a whole entry (e.g. `rsRoleDefinitions.storage`) or a hand-built `{ readOnly: [...], contributor: [...] }` list.
- With no `roleAssignments` or no `groupRoles`, `RsGroup` grants nothing.
- An entry marked `allowResourceGroupScope: false` (`aks`, `keyVault`, `logs`, `serviceBus`) is refused before any resource is created: its component grants that access through its own groups instead.
- Only the two groups passed in as `groupRoles` ever get a role here — usually `ResourceBuilder`'s env group pair.
- `rsRoleDefinitions.<entry>.getReadOnly()` / `.getContributor()` carry the same `allowResourceGroupScope` flag and `entry` name as the entry itself, so building a partial list from them is refused the same way.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — (the `groupRoles.readOnly` group passed in) | caller-supplied, usually the env readOnly group | unchanged by `RsGroup` | each `roleAssignments[].readOnly` entry (this resource group) | set by whoever created `groupRoles` |
| — (the `groupRoles.contributor` group passed in) | caller-supplied, usually the env contributor group | unchanged by `RsGroup` | each `roleAssignments[].contributor` entry (this resource group) | set by whoever created `groupRoles` |

**PIM and approval.** None: `RsGroup` sets no PIM; it only grants roles to groups that already exist.

## ⚠️ Gotchas & limits

- The refusal for an `allowResourceGroupScope: false` entry runs before the first child resource registers, so it surfaces on the very first preview, before the resource group itself is created.
- The error names the entry: `RsGroup '<name>': the '<entry>' role list cannot be granted at resource-group scope; its component grants it through its own groups.`
- A hand-built `{ readOnly: [...], contributor: [...] }` list carries no `entry` or `allowResourceGroupScope`, so `RsGroup` grants it exactly as given, with no refusal check.
- Every role assignment is `deletedWith` the resource group, so deleting it deletes these grants rather than merely dropping them from state.
- The `rsGroup` entry itself (the map key, not the resource) grants nothing on purpose: an env `readOnly` group with resource-group-scope `Reader` would let it query every Log Analytics workspace in the group, which is why `Logs` keeps its own group instead.

## 🔗 Reference

- Generated API page: [RsGroup](RsGroup.md).
- Related: [ResourceBuilder](../ResourceBuilder.md) (creates the `RsGroup` and usually the `groupRoles` passed to it), [AzRole](../azAd/AzRole.md) / [GroupRole](../azAd/GroupRole.md) (what `groupRoles` typically is), [KeyVault](../vault/KeyVault.md), [Logs](../logs/Logs.md), [AzKubernetes](../aks/AzKubernetes.md), [ServiceBus](../services/ServiceBus.md) (the components whose entries `RsGroup` refuses).
- [Access and permissions reference](../access-and-permissions.md).
