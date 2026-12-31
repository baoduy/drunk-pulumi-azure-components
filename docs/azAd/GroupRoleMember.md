# GroupRoleMember

`GroupRoleMember` adds an identity (anything with a `principalId`, such as a managed identity) to an Entra ID group as a member, and skips it silently when the identity or the group is not there.

```typescript
import { GroupRoleMember } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** standalone only

## 🚀 Quick start

```typescript
import * as pulumi from '@pulumi/pulumi';
import { GroupRole, GroupRoleMember } from '@drunk-pulumi/azure-components/azAd';

const payments = new GroupRole('payments');

const member = new GroupRoleMember('app-readonly', {
  role: pulumi.output(payments.readOnly), // `role` takes one Input, so wrap a group's outputs
  identity: { principalId: '<managed identity principal id>' },
});

export const membership = member.getOutputs(); // { groupMember }
```

`identity` also takes the outputs of a [UserAssignedIdentity](UserAssignedIdentity.md) directly: `identity: id.getOutputs()`.

## 🏭 Production example

`GroupRoleMember` behaves the same on every stack; the quick start is also the production configuration.

## ⚙️ Inputs

The name (first constructor argument) defaults to the stack name.

| Input | Type | Default | What it does |
|---|---|---|---|
| `role` | `Input<{ objectId, displayName }>` | required | The group to join, as an [AzRole](AzRole.md) or a [GroupRole](GroupRole.md) tier returns it. |
| `identity` | `Input<{ principalId } \| undefined>` | required | The member. `undefined`, or an empty `principalId`, creates nothing. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `groupMember` | `Output<azuread.GroupMember \| undefined>` | `undefined` when nothing was created. Also in `getOutputs().groupMember`. |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>-<group object id>-<principal id>` (a hash when longer than 55 characters) | `azuread:GroupMember` | `identity.principalId` and `role.objectId` are both set |

## 🌍 dev vs prd

No difference: `GroupRoleMember` has no stack-dependent check or default.

## 🔐 Security and access

- **Identity:** none of its own; it adds the given identity to the group.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles. The member gets whatever roles the group holds.

## ⚠️ Gotchas and limits

- A missing identity or group is not an error: the component creates nothing and `groupMember` is `undefined`.
- The membership is kept in Entra ID when the component is deleted (`retainOnDelete`): remove the member by hand.
- The membership is created once the identity and group ids are known, so `pulumi preview` on a new stack does not list it.
- `role` does not take a group's outputs (`AzRole.getOutputs()`, `GroupRole.readOnly`) as they are; wrap them in `pulumi.output(...)`.

## 🔗 Reference

- Source: `src/azAd/GroupRoleMember.ts`
- Related: [AzRole](AzRole.md), [GroupRole](GroupRole.md), [UserAssignedIdentity](UserAssignedIdentity.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
