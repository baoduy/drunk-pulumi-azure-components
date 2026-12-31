# MDMRoles

`MDMRoles` creates the three fixed, role-assignable MDM groups (`ROL INFRA MDM-…`) with their Entra roles, a custom Intune helpdesk role, four Intune role assignments and, optionally, PIM.

```typescript
import { MDMRoles } from '@drunk-pulumi/azure-components/azAd';
```

The team setup, the deploying identity's rights and the manual steps are in [Entra ID Groups for SRE and MDM Teams](../azAd/SRE-MDM-Access-Guide.md). To create the SRE and the MDM groups together, use [InfraRoles](InfraRoles.md) or the `infraRoles` entry of [EntraIDResources](EntraIDResources.md).

## 🚀 Usage

```typescript
import { MDMRoles } from '@drunk-pulumi/azure-components/azAd';

const mdm = new MDMRoles('mdm', {
  supportScopeGroups: ['<group of the staff the helpdesk supports>'],
  managedScopeGroups: ['<group of the users and devices MDM manages>'],
  enablePIM: true, // needs Entra ID P2
  approvers: ['<approver group object id>'],
  helpdesk: { members: ['<helpdesk technician object id>'] },
  engineer: { eligibleMembers: ['<mdm engineer object id>'] },
  admin: { eligibleMembers: ['<mdm lead object id>'] },
});

export const mdmGroups = mdm.getOutputs(); // helpdesk, engineer, admin
```

- **Fixed names.** The groups have the same names on every stack (no stack prefix), so deploy them once per tenant.
- **Intune roles.** The component creates the custom Intune role `custom-mdm-help-desk-operator`: the built-in Help Desk Operator role without remote wipe, retire, Clean PC, device delete or managed app wipe. Intune roles are created through the dynamic providers of `@drunk-pulumi/azure-providers`.
- **Owners.** `owners` applies to every group.

## 🔐 Role map

Every group is role-assignable, and no group is a member of another. Entra roles are active, at directory scope.

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| 5 helpdesk | `ROL INFRA MDM-HELPDESK` | nothing | Entra: Helpdesk Administrator, Authentication Administrator. Intune: `custom-mdm-help-desk-operator` (`supportScopeGroups`) | `helpdesk.members` (standing) |
| 6 engineer | `ROL INFRA MDM-ENGINEER` | nothing | Entra: Cloud Device Administrator, Authentication Administrator, Security Reader. Intune: `custom-mdm-help-desk-operator` (`supportScopeGroups`); Policy and Profile Manager, Application Manager, Endpoint Security Manager (`managedScopeGroups`) | `engineer.eligibleMembers` (PIM only) |
| 7 admin | `ROL INFRA MDM-ADMIN` | nothing | Entra: Intune Administrator, Cloud Device Administrator, Security Reader, User Administrator, Authentication Administrator | `admin.eligibleMembers` (PIM only) |

The four Intune role assignments are named `custom-mdm-help-desk-operator`, `custom-mdm-policy-and-profile-manager`, `custom-mdm-application-manager` and `custom-mdm-endpoint-security-manager`.

**PIM and approval.** Off by default. With `enablePIM: true`, groups 6 and 7 get PIM policies for their member and owner roles, and their `eligibleMembers` become eligible. Without PIM those groups get no eligible members at all. Each PIM setting is taken, in this order, from the group's own `pim`, the component-wide `pim`, and the built-in member settings below; anything still unset takes the [AzRole](AzRole.md) default. The owner role has no built-in settings.

| Group | Built-in member settings |
|---|---|
| 6 engineer | 8-hour activation, MFA, justification; no ticket; no approval; permanent eligible assignments |
| 7 admin | 2-hour activation, MFA, justification, ticket, approval; permanent eligible assignments |

A group that requires approval (on either role) takes its own `approvers`, else the global `approvers`, for both roles.

## ⚠️ Gotchas & limits

- With PIM on, group 7 requires approval by default. With no approver given, the deploy stops before any resource is created: `ROL INFRA MDM-ADMIN: PIM is on but no approver is given. Set its own approvers or the global approvers.`
- A PIM setting outside its limits fails the deploy the same way, naming the group and the role. An approver must be a user or a group.
- The identity that deploys this component needs the Intune Graph permissions as well as the Azure ones: on [InfraPulumiDeployer](InfraPulumiDeployer.md), turn on `enableIntuneDeployment` too.

## 🔗 Reference

- Generated API page: [MDMRoles](../azAd/MDMRoles.md).
- Related: [AzSRERoles](AzSRERoles.md), [InfraRoles](InfraRoles.md), [EntraIDResources](EntraIDResources.md), [InfraPulumiDeployer](InfraPulumiDeployer.md).
- Guide: [Entra ID Groups for SRE and MDM Teams](../azAd/SRE-MDM-Access-Guide.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
