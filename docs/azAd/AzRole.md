# AzRole

`AzRole` creates one Entra ID security group with a `ROL` name, its standing members and, optionally, a role-assignable group under PIM. Most components that create groups build them on `AzRole`.

```typescript
import { AzRole } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** `EntraIDResources.groups`; inside [GroupRole](GroupRole.md), [AzSRERoles](AzSRERoles.md), [MDMRoles](MDMRoles.md), [AppRegistration](AppRegistration.md) (app-role groups) and the admin groups of several other components

## 🚀 Quick start

```typescript
import { AzRole } from '@drunk-pulumi/azure-components/azAd';

// On stack `dev` the group is named `ROL DEV PLATFORM-TEAM`.
const team = new AzRole('platform-team', { members: ['<member object id>'] });

export const teamGroup = team.getOutputs(); // { objectId, displayName }
```

## 🏭 Production example

`AzRole` behaves the same on every stack. This example uses every feature: an owner, a role-assignable group and PIM with approval.

```typescript
// On stack `dev` the group is named `ROL DEV ONCALL`.
const oncall = new AzRole('oncall', {
  description: 'On-call engineers of the dev stack.',
  members: ['<standing member object id>'],
  owners: ['<group owner object id>'],
  assignableToRole: true,
  enablePIM: true, // needs Entra ID P2
  eligibleMembers: ['<eligible member object id>'],
  pim: {
    members: { maxActivationHours: 4, requireApproval: true, approvers: ['<approver group object id>'] },
  },
});

export const oncallGroup = oncall.getOutputs();
```

## 🧩 Through AppResources / ResourceBuilder

[EntraIDResources](../EntraIDResources.md) creates one `AzRole` per entry of `groups`, keyed by name, with the same inputs:

```typescript
new EntraIDResources('entra', {
  groups: { oncall: { members: ['<standing member object id>'] } },
});
```

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `description` | `Input<string>` | the group name | The group description. |
| `owners` | `Input<string>[]` | — | Group owners (object ids). |
| `preventDuplicateNames` | `Input<boolean>` | provider default | `true` makes Entra ID refuse a second group with the same name. |
| `members` | `Input<string>[]` | — | Standing (active) members. They stay standing members when PIM is on. |
| `disableStackPrefix` | `boolean` | `false` | `true` names the group `ROL <NAME>` instead of `ROL <STACK> <NAME>`. |
| `assignableToRole` | `boolean` | `false` | Makes the group role-assignable. Changing it recreates the group. |
| `enablePIM` | `boolean` | `false` | Turns on PIM: one policy for the member role and one for the owner role. Needs Entra ID P2. |
| `eligibleMembers` | `Input<string>[]` | — | User or group object ids made PIM eligible members. Used only with PIM on. |
| `eligibleOwners` | `Input<string>[]` | — | User or group object ids made PIM eligible owners. Used only with PIM on. |
| `pim.members` / `pim.owners` | `PimRoleSettings` | see below | PIM settings of the member and the owner role. Used only with PIM on. |

**PIM settings.** Anything you leave out of `pim.members` or `pim.owners` takes the default:

| Setting | Default | Limits |
|---|---|---|
| `maxActivationHours` | `12` | whole hours, 1 to 24 |
| `activationRequirement` | `MFA` | `None` or `MFA` |
| `requireJustification` | `true` | |
| `requireTicketInfo` | `true` | |
| `requireApproval` | `false` | `true` needs at least one entry in `approvers` |
| `approvers` | none | user or group object ids |
| `allowPermanentEligible` | `false` | |
| `eligibleExpiry` | `P180D` | `P15D`, `P30D`, `P90D`, `P180D`, `P365D` |
| `allowPermanentActive` | `false` | |
| `activeExpiry` | `P180D` | same as `eligibleExpiry` |
| `requireMfaOnActiveAssignment` | `true` | |
| `requireJustificationOnActiveAssignment` | `true` | |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `getOutputs().objectId` | `Output<string>` | The group object id. |
| `getOutputs().displayName` | `Output<string>` | `ROL <STACK> <NAME>` or `ROL <NAME>`. |
| `group` | `azuread.Group` | The group resource itself. |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `rol-<name>` | `azuread:Group` (security group, not mail-enabled) | always |
| one member per `members` entry | `azuread:GroupMember` | `members` is not empty |
| member and owner PIM policies | `azuread:GroupRoleManagementPolicy` | `enablePIM: true` |
| one eligibility per `eligibleMembers` / `eligibleOwners` entry | `azuread:PrivilegedAccessGroupEligibilitySchedule` | `enablePIM: true` |

**Name.** The group is named `ROL <STACK> <NAME>`, upper case. With `disableStackPrefix: true`, or when the name already contains the stack name, it is `ROL <NAME>`.

## 🌍 dev vs prd

No difference: `AzRole` has no stack-dependent check or default. Only the stack name in the group name changes.

## 🔐 Security and access

- **Identity:** none. The group is a security group; it holds no Azure role itself.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.
- **PIM:** off by default. With `enablePIM: true` the group gets a PIM policy for the member role and one for the owner role, and each entry in `eligibleMembers` / `eligibleOwners` gets an eligible assignment. Every PIM notification (admin, approver, assignee) goes to the default recipients.

**Role map**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| The group | `ROL <STACK> <NAME>`, or `ROL <NAME>` with `disableStackPrefix` | nothing | none: `AzRole` grants no role itself | `members` (standing), `eligibleMembers` and `eligibleOwners` (PIM only) |

## ⚠️ Gotchas and limits

- The stack prefix is dropped whenever the name *contains* the stack name, even as part of a longer word: on stack `dev`, `new AzRole('devops')` is named `ROL DEVOPS`.
- Changing `assignableToRole` recreates the group in Entra ID, with a new object id.
- The group ignores changes to its member list made outside Pulumi, so members added by hand stay.
- A PIM setting outside its limits, or `requireApproval: true` with no approver, fails the deploy before any resource is created. The error starts with the group name and the role (`ROL DEV ONCALL member: …`).
- An approver must be a user or a group. Any other directory object (a service principal, for example) fails the deploy with an error naming it.
- A non-permanent eligible assignment ends one `eligibleExpiry` period after it is first created. Later deploys do not move the end date: renew it by hand, or recreate the assignment.
- `members` stay standing members when PIM is on. List someone in `eligibleMembers` only if they should activate the membership through PIM.
- `eligibleMembers` and `eligibleOwners` are ignored when `enablePIM` is not `true`.

## 🔗 Reference

- Source: `src/azAd/AzRole.ts`
- Related: [GroupRole](GroupRole.md) (a contributor/readOnly pair), [EntraIDResources](../EntraIDResources.md) (`groups`), [AzSRERoles](AzSRERoles.md) and [MDMRoles](MDMRoles.md) (the `ROL INFRA` groups), [AppRegistration](AppRegistration.md) (app-role groups).
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
