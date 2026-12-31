# GroupRole

`GroupRole` creates a pair of Entra ID security groups, contributor and readOnly, with the contributor group nested in the readOnly group.

```typescript
import { GroupRole } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** `ResourceBuilder.groupRolesCreate` (the env roles), `EntraIDResources.groupRoles`; inside [KeyVault](../vault/KeyVault.md), [ServiceBus](../services/ServiceBus.md) and [AzKubernetes](../aks/AzKubernetes.md) for their own groups

## 🚀 Quick start

```typescript
import { GroupRole } from '@drunk-pulumi/azure-components/azAd';

// On stack `dev`: `ROL DEV PAYMENTS CONTRIBUTOR` and `ROL DEV PAYMENTS READONLY`.
const payments = new GroupRole('payments', {
  contributor: { members: ['<developer object id>'], description: 'Developers who change the payments resources.' },
  readOnly: { members: ['<support engineer object id>'] },
});

export const paymentsGroups = payments.getOutputs(); // { contributor, readOnly }, each { objectId, displayName }
```

## 🏭 Production example

`GroupRole` behaves the same on every stack; the quick start is also the production configuration. With no name it takes the stack name:

```typescript
// On stack `prd`: `ROL PRD CONTRIBUTOR` and `ROL PRD READONLY`.
const env = new GroupRole();
```

## 🧩 Through AppResources / ResourceBuilder

[ResourceBuilder](../ResourceBuilder.md) creates the env roles from `groupRolesCreate` (or takes an existing pair from `groupRoles`, which wins). The name defaults to the builder's name, and each empty description gets a text that says what the env role is for.

```typescript
const rs = new ResourceBuilder('my-stack', {
  groupRolesCreate: { contributor: { members: ['<developer object id>'] } },
});

export const envGroups = rs.groupRoles;
```

[EntraIDResources](../EntraIDResources.md) creates one `GroupRole` per entry of `groupRoles`, keyed by name:

```typescript
new EntraIDResources('entra', {
  groupRoles: { payments: { contributor: { members: ['<developer object id>'] } } },
});
```

## ⚙️ Inputs

The name (first constructor argument) defaults to the stack name.

| Input | Type | Default | What it does |
|---|---|---|---|
| `contributor.members` | `Input<string>[]` | — | Standing members of the contributor group. |
| `contributor.description` | `Input<string>` | `contributor group of <name>.` | An empty string counts as not given. |
| `readOnly.members` | `Input<string>[]` | — | Standing members of the readOnly group. |
| `readOnly.description` | `Input<string>` | `readOnly group of <name>.` | An empty string counts as not given. |
| `owners` | `Input<string>[]` | — | Owners of both groups. |
| `preventDuplicateNames` | `Input<boolean>` | `true` | Entra ID refuses a second group with the same name. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `contributor` | `{ objectId, displayName }` (outputs) | Also in `getOutputs().contributor`. |
| `readOnly` | `{ objectId, displayName }` (outputs) | Also in `getOutputs().readOnly`. |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| contributor group | [AzRole](AzRole.md) named `<name> contributor` | always |
| readOnly group | [AzRole](AzRole.md) named `<name> readOnly` | always |
| contributor in readOnly | `azuread:GroupMember` | always |

**Names.** Each group is an `AzRole`, so the display names are `ROL <STACK> <NAME> CONTRIBUTOR` and `ROL <STACK> <NAME> READONLY`, or `ROL <NAME> CONTRIBUTOR` / `ROL <NAME> READONLY` when the name contains the stack name, as the default name does: `ROL <STACK> CONTRIBUTOR` and `ROL <STACK> READONLY`.

## 🌍 dev vs prd

No difference: `GroupRole` has no stack-dependent check or default. Only the stack name in the group names changes.

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.
- **PIM:** none. `GroupRole` takes no PIM settings; build the groups on [AzRole](AzRole.md) when you need PIM.

**Role map**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| contributor | `ROL <STACK> <NAME> CONTRIBUTOR` | the readOnly group | none: `GroupRole` grants no role itself | `contributor.members` |
| readOnly | `ROL <STACK> <NAME> READONLY` | nothing | none | `readOnly.members` |

The roles come from whoever is given the pair: [RsGroup](../common/RsGroup.md) grants the env pair the `rsRoleDefinitions` roles on a resource group, and some components add identities to it.

## ⚠️ Gotchas and limits

- The contributor-to-readOnly membership is kept in Entra ID when the stack is destroyed (`retainOnDelete`).
- A `deletedWith` you pass in the resource options is dropped, so the groups are never orphaned by a parent you delete.
- Members added by hand stay: each group ignores member changes made outside Pulumi.
- The stack prefix follows the [AzRole](AzRole.md) rule: it is dropped whenever the name contains the stack name.

## 🔗 Reference

- Source: `src/azAd/GroupRole.ts`
- Related: [AzRole](AzRole.md), [GroupRoleMember](GroupRoleMember.md), [ResourceBuilder](../ResourceBuilder.md), [EntraIDResources](../EntraIDResources.md), [RsGroup](../common/RsGroup.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
