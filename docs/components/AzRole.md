# AzRole

`AzRole` creates one Entra ID security group, optionally role-assignable and under PIM. Most components that create groups build them on `AzRole`.

```typescript
import { AzRole } from '@drunk-pulumi/azure-components/azAd';
```

## 🚀 Usage

```typescript
import { AzRole } from '@drunk-pulumi/azure-components/azAd';

// On stack `dev` the group is named `ROL DEV ONCALL`.
const oncall = new AzRole('oncall', {
  description: 'On-call engineers of the dev stack.',
  members: ['<standing member object id>'],
  assignableToRole: true,
  enablePIM: true,
  eligibleMembers: ['<eligible member object id>'],
  pim: {
    members: { maxActivationHours: 4, requireApproval: true, approvers: ['<approver group object id>'] },
  },
});

export const oncallGroup = oncall.getOutputs(); // { objectId, displayName }
```

- **Name.** The group is named `ROL <STACK> <NAME>`, upper case. With `disableStackPrefix: true`, or when the name already contains the stack name, it is `ROL <NAME>`.
- **Description.** Defaults to the group name.
- **Members.** Each entry in `members` becomes a standing (active) member. The group ignores changes to its member list made outside Pulumi, so members added by hand stay.
- **Role-assignable.** `assignableToRole` defaults to `false`. Changing it recreates the group in Entra ID, with a new object ID.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| The group | `ROL <STACK> <NAME>`, or `ROL <NAME>` with `disableStackPrefix` | nothing | none: `AzRole` grants no role itself | `members` (standing), `eligibleMembers` and `eligibleOwners` (PIM only) |

**PIM and approval.** Off by default. With `enablePIM: true` the group gets two PIM policies, one for the member role and one for the owner role, and each entry in `eligibleMembers` / `eligibleOwners` gets an eligible assignment. PIM needs Entra ID P2. `pim.members` and `pim.owners` take these settings; anything you leave out takes the default:

| Setting | Default | Limits |
|---|---|---|
| `maxActivationHours` | `12` | whole hours, 1 to 24 |
| `activationRequirement` | `MFA` | `None` or `MFA` |
| `requireJustification` | `true` | |
| `requireTicketInfo` | `true` | |
| `requireApproval` | `false` | `true` needs at least one entry in `approvers` |
| `approvers` | none | user or group object IDs |
| `allowPermanentEligible` | `false` | |
| `eligibleExpiry` | `P180D` | `P15D`, `P30D`, `P90D`, `P180D`, `P365D` |
| `allowPermanentActive` | `false` | |
| `activeExpiry` | `P180D` | same as `eligibleExpiry` |
| `requireMfaOnActiveAssignment` | `true` | |
| `requireJustificationOnActiveAssignment` | `true` | |

Every PIM notification (admin, approver, assignee) goes to the default recipients.

## ⚠️ Gotchas & limits

- A PIM setting outside its limits, or `requireApproval: true` with no approver, fails the deploy before any resource is created. The error starts with the group name and the role (`ROL DEV ONCALL member: …`).
- An approver must be a user or a group. Any other directory object (a service principal, for example) fails the deploy with an error naming it.
- A non-permanent eligible assignment ends one `eligibleExpiry` period after it is first created. Later deploys do not move the end date: renew it by hand, or recreate the assignment.
- `members` stay standing members when PIM is on. List someone in `eligibleMembers` only if they should activate the membership through PIM.

## 🔗 Reference

- Generated API page: [AzRole](../azAd/AzRole.md).
- Who uses it: [GroupRole](GroupRole.md) (a contributor/readOnly pair), [EntraIDResources](EntraIDResources.md) (`groups`), [AzSRERoles](AzSRERoles.md) and [MDMRoles](MDMRoles.md) (the `ROL INFRA` groups), [AppRegistration](AppRegistration.md) (app-role groups).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
