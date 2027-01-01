# MDMRoles

`MDMRoles` creates the three fixed, role-assignable MDM groups (`ROL INFRA MDM-…`) with their Entra roles, a custom Intune helpdesk role, four Intune role assignments and, optionally, PIM.

```typescript
import { MDMRoles } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** [InfraRoles](InfraRoles.md) (`mdm`), and so `EntraIDResources.infraRoles`

The team setup, the deploying identity's rights and the manual steps are in [Entra ID Groups for SRE and MDM Teams](SRE-MDM-Access-Guide.md).

## 🚀 Quick start

```typescript
import { MDMRoles } from '@drunk-pulumi/azure-components/azAd';

const mdm = new MDMRoles('mdm', {
  supportScopeGroups: ['<group of the staff the helpdesk supports>'],
  managedScopeGroups: ['<group of the users and devices MDM manages>'],
});

export const mdmGroups = mdm.getOutputs(); // helpdesk, engineer, admin
```

## 🏭 Production example

The groups are tenant-wide and behave the same on every stack. This example turns PIM on and fills every group.

```typescript
const mdm = new MDMRoles('mdm', {
  supportScopeGroups: ['<group of the staff the helpdesk supports>'],
  managedScopeGroups: ['<group of the users and devices MDM manages>'],
  enablePIM: true, // needs Entra ID P2
  approvers: ['<approver group object id>'], // required: admin needs approval
  helpdesk: { members: ['<helpdesk technician object id>'] },
  engineer: { eligibleMembers: ['<mdm engineer object id>'] },
  admin: { eligibleMembers: ['<mdm lead object id>'] },
});
```

## 🧩 Through AppResources / ResourceBuilder

To create the SRE and the MDM groups together, use [InfraRoles](InfraRoles.md) or the `infraRoles` entry of [EntraIDResources](../EntraIDResources.md): the fields of `MDMRoles` go under `mdm`, apart from the shared `enablePIM`, `approvers`, `owners` and `pim`.

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `supportScopeGroups` | `Input<string>[]` | required | Entra group ids the `custom-mdm-help-desk-operator` Intune assignment covers. |
| `managedScopeGroups` | `Input<string>[]` | required | Entra group ids the three built-in Intune role assignments cover. |
| `enablePIM` | `boolean` | `false` | Turns PIM on for groups 6 and 7. Needs Entra ID P2. |
| `approvers` | `Input<string>[]` | — | Global approvers (user or group object ids) of PIM activations. |
| `pim.members` / `pim.owners` | PIM settings | see below | Component-wide PIM settings of groups 6 and 7. |
| `owners` | `Input<string>[]` | — | Owners of every group. |
| `helpdesk.members` | `Input<string>[]` | — | Standing members of group 5. |
| `engineer`, `admin` | `{ eligibleMembers?, approvers?, pim? }` | — | Groups 6 and 7: eligible members (PIM only), approvers replacing the global ones, and PIM settings overriding the component-wide ones. |

The PIM settings are those of [AzRole](AzRole.md), without `approvers`.

## 📤 Outputs

`getOutputs()` returns these three properties, each `{ objectId, displayName }` as outputs.

| Property | Group |
|---|---|
| `helpdesk` | 5 `ROL INFRA MDM-HELPDESK` |
| `engineer` | 6 `ROL INFRA MDM-ENGINEER` |
| `admin` | 7 `ROL INFRA MDM-ADMIN` |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| three groups | [AzRole](AzRole.md) (role-assignable, no stack prefix, duplicate names refused) | always |
| one Entra role per group and role in the role map | `azuread:DirectoryRoleAssignment`, directory scope | always |
| Intune role `custom-mdm-help-desk-operator` | `IntuneRoleDefinitionResource` (dynamic provider from `@drunk-pulumi/azure-providers`) | always |
| four Intune role assignments | `IntuneRoleAssignmentResource` (same provider) | always |
| member and owner PIM policies of groups 6 and 7 | `azuread:GroupRoleManagementPolicy` | `enablePIM: true` |

The custom role is the built-in Help Desk Operator role without remote wipe, retire, Clean PC, device delete or managed app wipe. The four Intune role assignments are named `custom-mdm-help-desk-operator`, `custom-mdm-policy-and-profile-manager`, `custom-mdm-application-manager` and `custom-mdm-endpoint-security-manager`.

## 🌍 dev vs prd

No difference: the groups have the same names on every stack (no stack prefix), so deploy them once per tenant.

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map.** Every group is role-assignable, and no group is a member of another. Entra roles are active, at directory scope.

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| 5 helpdesk | `ROL INFRA MDM-HELPDESK` | nothing | Entra: Helpdesk Administrator, Authentication Administrator. Intune: `custom-mdm-help-desk-operator` (`supportScopeGroups`) | `helpdesk.members` (standing) |
| 6 engineer | `ROL INFRA MDM-ENGINEER` | nothing | Entra: Cloud Device Administrator, Authentication Administrator, Security Reader. Intune: `custom-mdm-help-desk-operator` (`supportScopeGroups`); Policy and Profile Manager, Application Manager, Endpoint Security Manager (`managedScopeGroups`) | `engineer.eligibleMembers` (PIM only) |
| 7 admin | `ROL INFRA MDM-ADMIN` | nothing | Entra: Intune Administrator, Cloud Device Administrator, Security Reader, User Administrator, Authentication Administrator | `admin.eligibleMembers` (PIM only) |

**PIM and approval.** Off by default. With `enablePIM: true`, groups 6 and 7 get PIM policies for their member and owner roles, and their `eligibleMembers` become eligible. Without PIM those groups get no eligible members at all. Each PIM setting is taken, in this order, from the group's own `pim`, the component-wide `pim`, and the built-in member settings below; anything still unset takes the [AzRole](AzRole.md) default. The owner role has no built-in settings.

| Group | Built-in member settings |
|---|---|
| 6 engineer | 8-hour activation, MFA, justification; no ticket; no approval; permanent eligible assignments |
| 7 admin | 2-hour activation, MFA, justification, ticket, approval; permanent eligible assignments |

A group that requires approval (on either role) takes its own `approvers`, else the global `approvers`, for both roles.

## ⚠️ Gotchas and limits

- With PIM on, group 7 requires approval by default. With no approver given, the deploy stops before any resource is created: `ROL INFRA MDM-ADMIN: PIM is on but no approver is given. Set its own approvers or the global approvers.`
- A PIM setting outside its limits fails the deploy the same way, naming the group and the role. An approver must be a user or a group.
- The identity that deploys this component needs the Entra and the Intune Graph permissions, and no Azure role: on [InfraPulumiDeployer](InfraPulumiDeployer.md), turn on `enableEntraDeployment` and `enableIntuneDeployment`. `enableAzureDeployment` can be off.
- The group names are tenant-wide: create one set per tenant.

## 🔗 Reference

- Source: `src/azAd/MDMRoles.ts`
- Related: [AzSRERoles](AzSRERoles.md), [InfraRoles](InfraRoles.md), [EntraIDResources](../EntraIDResources.md), [InfraPulumiDeployer](InfraPulumiDeployer.md)
- Guide: [Entra ID Groups for SRE and MDM Teams](SRE-MDM-Access-Guide.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
