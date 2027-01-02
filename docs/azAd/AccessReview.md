# AccessReview

`AccessReview` creates one recurring Entra ID access review per target group, all with the same settings, so a stack keeps its access reviews in code instead of in the Entra portal.

```typescript
import { AccessReview } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** standalone only

**Before you use it:**

- **Licence.** Entra ID access reviews need Microsoft Entra ID P2 or Microsoft Entra ID Governance in the tenant. The component has no licence switch: a tenant without the licence does not use it.
- **Permission.** The identity that runs `pulumi up` needs the Microsoft Graph application permission `AccessReview.ReadWrite.All`. [InfraPulumiDeployer](InfraPulumiDeployer.md) declares it when its access review option `enableAccessReviewDeployment` is on.

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: a quarterly review of each group of a [GroupRole](GroupRole.md) pair, by the group owners.

```typescript
import { AccessReview, GroupRole } from '@drunk-pulumi/azure-components/azAd';

const dev = new GroupRole('dev', {});

// Creates the reviews "dev-access - contributors" and "dev-access - readers".
const reviews = new AccessReview('dev-access', {
  targets: [
    { name: 'contributors', groupId: dev.contributor.objectId },
    { name: 'readers', groupId: dev.readOnly.objectId },
  ],
  reviewerType: 'groupOwners',
  fallbackReviewerUserIds: ['<fallback reviewer object id>'], // required for groupOwners and managers
  frequency: 'quarterly',
  startDate: '2027-02-05',
});

export const reviewIds = reviews.reviewIds; // { contributors: <review id>, readers: <review id> }
```

## 🏭 Production example

The component has no prd-only checks. This example reviews the group that grants access to an app, asks each member's manager, and removes the members nobody confirmed.

```typescript
import { AccessReview, AppRegistration } from '@drunk-pulumi/azure-components/azAd';

const portal = new AppRegistration('dev-portal', {
  appRoles: [
    {
      id: '<app role id>',
      value: 'users',
      displayName: 'users',
      description: 'Signs in to the portal',
      allowedMemberTypes: ['User'], // only roles that allow User get a group
    },
  ],
});

new AccessReview('portal-access', {
  targets: [{ name: 'portal-users', groupId: portal.roleGroups.users.objectId }],
  reviewerType: 'managers',
  fallbackReviewerGroupIds: ['<security team group object id>'],
  frequency: 'monthly',
  startDate: '2027-02-05',
  durationInDays: 7,
  descriptionForReviewers: 'Confirm each member still needs the portal',
  defaultDecision: 'deny', // see the warning under Gotchas before you combine these two
  autoApplyDecisions: true,
});
```

## ⚙️ Inputs

`targets` is this component's own input. Every other input is a setting of the access review resource of `@drunk-pulumi/azure-providers` (every input except `displayName` and `groupId`), with the same name, type, default and limits, and is applied to every review.

| Input | Type | Default | What it does |
|---|---|---|---|
| `targets` | `{ name: string; groupId: Input<string> }[]` | required | One review per entry. `name` names the review and keys its id in `reviewIds`; `groupId` is the object id of the reviewed group. At least one entry; names must be unique. |
| `reviewerType` | `'groupOwners' \| 'managers' \| 'self' \| 'principals'` | required | Who reviews each member: the group's owners, each member's manager, each member themselves, or the users and groups named below. Changing it replaces every review. |
| `reviewerUserIds` | `string[]` | — | Reviewer users, for `principals`. |
| `reviewerGroupIds` | `string[]` | — | Reviewer groups, for `principals`; every member of each group reviews. |
| `fallbackReviewerUserIds` | `string[]` | — | Fallback reviewer users. `groupOwners` and `managers` need at least one fallback user or group. |
| `fallbackReviewerGroupIds` | `string[]` | — | Fallback reviewer groups. |
| `frequency` | `'weekly' \| 'monthly' \| 'quarterly' \| 'semiAnnually' \| 'annually'` | required | How often the review repeats. |
| `startDate` | `string` (`YYYY-MM-DD`) | required | The first cycle starts on it. |
| `occurrences` | `number` | no end | How many cycles run; 1 or more. |
| `durationInDays` | `number` | `14`, or `6` for `weekly` | How long each cycle stays open; at least 1 and shorter than the cycle. |
| `justificationRequired` | `boolean` | `true` | Reviewers must give a reason when they approve. |
| `descriptionForAdmins` | `string` | — | Shown to admins. |
| `descriptionForReviewers` | `string` | — | Shown in the review email; at most 256 characters. |
| `recommendationsEnabled` | `boolean` | `true` | Shows reviewers a recommendation per member. |
| `recommendationLookBackDays` | `number` | `30` | The sign-in activity window the recommendations use; 1 or more. |
| `mailNotificationsEnabled` | `boolean` | `true` | Sends the review email. |
| `reminderNotificationsEnabled` | `boolean` | `true` | Sends reminders. |
| `defaultDecision` | `'none' \| 'approve' \| 'deny' \| 'recommendation'` | `'none'` | The decision taken for a member no reviewer answered for. |
| `autoApplyDecisions` | `boolean` | `false` | Applies the decisions when a cycle ends. A denied member is removed from the group. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `reviewIds` | `Record<string, Output<string>>` | Each review's Entra ID id, keyed by target name. `getOutputs()` returns `{ reviewIds }`. |

## 🧱 What it creates

| Resource | Type | Created when |
|---|---|---|
| Access review `<name> - <target name>` | `AccessReviewResource` (dynamic provider from `@drunk-pulumi/azure-providers`), Pulumi name `<name>-<target name>` | one per `targets` entry |

Each review covers the group's direct user members. Its only action on a denied member is removal from the group.

![AccessReview checks the targets list, then creates one AccessReviewResource per target named after the target; the resource fills in its defaults and checks the settings, creates the review definition in Microsoft Graph and gives back its id in reviewIds; an empty or duplicate targets list, or an invalid setting, fails the preview.](diagrams/access-review.svg)

The diagram shows one target; every target goes through the same steps, with the same settings.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any stack check | none | none — the component behaves the same on every stack |
| `targets` empty, or two targets with the same name | **throws** | **throws** |
| A setting the resource refuses (for example `groupOwners` with no fallback reviewer) | preview fails | preview fails |

## 🔐 Security and access

- **Identity:** the reviews are created through Microsoft Graph by the dynamic provider, which signs in with `DefaultAzureCredential` in your Pulumi program. That identity needs `AccessReview.ReadWrite.All`; without it the deployment fails with Microsoft Graph's refusal and no review is created.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles. Its reviews can remove members from the groups it reviews.

## ⚠️ Gotchas and limits

- ⚠️ **A deny default decision with automatic apply removes every member nobody reviewed.** With `defaultDecision: 'deny'` and `autoApplyDecisions: true`, each member no reviewer answered for is removed from the group when the cycle ends. Break-glass accounts are removed too. Keep break-glass accounts out of reviewed groups, or leave one of these two settings at its default.
- **One review per target, named by target.** Adding a target adds only its review; removing one deletes only its review. The other reviews keep their id and history. Renaming a target deletes its review and creates a new one.
- **An app is reviewed through its groups.** [AppRegistration](AppRegistration.md) grants access to an app only through groups (one per app role that allows `User`, in `roleGroups`). Pass those groups as targets; the component has no app-level review.
- **Targets are checked before anything is created.** An empty `targets` list or a duplicated target name throws during the preview, and the message names the field or the duplicated target.
- **Some changes replace every review.** Changing `reviewerType`, or a target's `groupId`, replaces that review, and so does changing the reviewer lists unless they hold only users before and after. Other settings change in place; Entra ID applies them from the next cycle.
- **Groups only.** No multi-stage, inactive-user or guest-only reviews, and no Entra role or Azure role reviews.
- **Admin consent is manual.** Turning on `enableAccessReviewDeployment` only declares the permission; a Global Administrator grants admin consent after the deploy.

## 🔗 Reference

- Source: `src/azAd/AccessReview.ts`
- Related: [InfraPulumiDeployer](InfraPulumiDeployer.md), [AppRegistration](AppRegistration.md), [GroupRole](GroupRole.md), [AzRole](AzRole.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
