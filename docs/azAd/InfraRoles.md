# InfraRoles

`InfraRoles` creates the SRE groups of [AzSRERoles](AzSRERoles.md) and the MDM groups of [MDMRoles](MDMRoles.md) from one set of inputs: eight fixed, role-assignable `ROL INFRA` groups in all. It checks both components' PIM inputs before either creates anything.

```typescript
import { InfraRoles } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** `EntraIDResources.infraRoles`

The team setup, the deploying identity's rights and the manual steps are in [Entra ID Groups for SRE and MDM Teams](SRE-MDM-Access-Guide.md).

## 🚀 Quick start

```typescript
import { InfraRoles } from '@drunk-pulumi/azure-components/azAd';

const roles = new InfraRoles('infra-roles', {
  sre: { subscriptions: [{ id: '<subscription id>', isPrd: false }] },
  mdm: {
    supportScopeGroups: ['<group of the staff the helpdesk supports>'],
    managedScopeGroups: ['<group of the users and devices MDM manages>'],
  },
});

export const sreReaderGroupId = roles.sre.reader.objectId;
export const mdmAdminGroupId = roles.mdm.admin.objectId;
```

## 🏭 Production example

The groups are tenant-wide and behave the same on every stack. This example turns PIM on for both components.

```typescript
const roles = new InfraRoles('infra-roles', {
  enablePIM: true, // needs Entra ID P2
  approvers: ['<approver group object id>'], // required: groups 4 and 7 need approval
  owners: ['<platform lead object id>'],
  pim: { members: { requireTicketInfo: true } }, // component-wide, for the 4 PIM groups
  sre: {
    subscriptions: [
      { id: '<non-prod subscription id>', isPrd: false },
      { id: '<production subscription id>', isPrd: true },
    ],
    reader: { members: ['<sre engineer object id>'] },
    platformAdmin: { eligibleMembers: ['<sre lead object id>'] },
  },
  mdm: {
    supportScopeGroups: ['<group of the staff the helpdesk supports>'],
    managedScopeGroups: ['<group of the users and devices MDM manages>'],
  },
});
```

![InfraRoles checks the approvers of groups 4 and 7 when PIM is on, then AzSRERoles and MDMRoles create each role-assignable group with its Entra roles and PIM policy, plus the Azure role assignments per subscription and the Intune roles; a missing or wrong approver refuses the deploy.](diagrams/infra-roles.svg)

## 🧩 Through AppResources / ResourceBuilder

The same inputs work as the `infraRoles` entry of [EntraIDResources](../EntraIDResources.md), which runs the same PIM checks before any of its children is created:

```typescript
new EntraIDResources('entra', {
  infraRoles: {
    sre: { subscriptions: [{ id: '<subscription id>', isPrd: true }] },
    mdm: { supportScopeGroups: ['<group id>'], managedScopeGroups: ['<group id>'] },
  },
});
```

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `enablePIM` | `boolean` | `false` | Passed to both components. |
| `approvers` | `Input<string>[]` | — | Passed to both components. |
| `owners` | `Input<string>[]` | — | Passed to both components. |
| `pim` | PIM settings | — | Passed to both components. |
| `sre` | `AzSRERoles` inputs without the four above | required | See [AzSRERoles](AzSRERoles.md). |
| `mdm` | `MDMRoles` inputs without the four above | required | See [MDMRoles](MDMRoles.md). |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `sre` | the [AzSRERoles](AzSRERoles.md) outputs | The five SRE groups, each `{ objectId, displayName }`. |
| `mdm` | the [MDMRoles](MDMRoles.md) outputs | The three MDM groups, each `{ objectId, displayName }`. |

`getOutputs()` returns `{ sre, mdm }`.

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>-sre` | [AzSRERoles](AzSRERoles.md) | always |
| `<name>-mdm` | [MDMRoles](MDMRoles.md) | always |

## 🌍 dev vs prd

No difference: the groups have the same names on every stack, so deploy them once per tenant.

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map.** `InfraRoles` adds no group or role of its own. The eight groups and their roles are in the role maps of [AzSRERoles](AzSRERoles.md) (groups 1, 2, 3, 4, 8) and [MDMRoles](MDMRoles.md) (groups 5, 6, 7).

**PIM and approval.** As in the two components: with `enablePIM: true`, groups 3, 4, 6 and 7 get PIM, and groups 4 and 7 require approval by default.

## ⚠️ Gotchas and limits

- Both components' PIM checks run before either creates anything. A missing approver for group 4 or 7, or a PIM setting outside its limits, stops the whole deploy with an error naming the group.
- The group names are tenant-wide. Create one set per tenant: either this component, or the `infraRoles` entry of one `EntraIDResources`, not both.
- The deploying identity needs all three deployment options: on [InfraPulumiDeployer](InfraPulumiDeployer.md), keep `enableAzureDeployment` and `enableEntraDeployment` on (both are by default) and turn on `enableIntuneDeployment`.

## 🔗 Reference

- Source: `src/azAd/InfraRoles.ts`
- Related: [AzSRERoles](AzSRERoles.md), [MDMRoles](MDMRoles.md), [EntraIDResources](../EntraIDResources.md), [InfraPulumiDeployer](InfraPulumiDeployer.md)
- Guide: [Entra ID Groups for SRE and MDM Teams](SRE-MDM-Access-Guide.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
