# AzSRERoles

`AzSRERoles` creates the five fixed, role-assignable SRE and audit groups (`ROL INFRA …`) with their Entra roles, their Azure roles on each subscription and, optionally, PIM.

```typescript
import { AzSRERoles } from '@drunk-pulumi/azure-components/azAd';
```

The team setup, the deploying identity's rights and the manual steps are in [Entra ID Groups for SRE and MDM Teams](../azAd/SRE-MDM-Access-Guide.md). To create the SRE and the MDM groups together, use [InfraRoles](InfraRoles.md) or the `infraRoles` entry of [EntraIDResources](EntraIDResources.md).

## 🚀 Usage

```typescript
import { AzSRERoles } from '@drunk-pulumi/azure-components/azAd';

const sre = new AzSRERoles('sre', {
  subscriptions: [
    { id: '<non-prod subscription id>', isPrd: false },
    { id: '<production subscription id>', isPrd: true },
  ],
  enablePIM: true, // needs Entra ID P2
  approvers: ['<approver group object id>'],
  reader: { members: ['<sre engineer object id>'] },
  nonProdOperator: { members: ['<sre engineer object id>'] },
  prodOperator: { eligibleMembers: ['<sre engineer object id>'] },
  platformAdmin: { eligibleMembers: ['<sre lead object id>'], pim: { members: { maxActivationHours: 1 } } },
});

export const sreGroups = sre.getOutputs(); // reader, nonProdOperator, prodOperator, platformAdmin, auditReader
```

- **Fixed names.** The groups have the same names on every stack (no stack prefix), so deploy them once per tenant.
- **Subscriptions.** Each Azure role is granted at subscription scope. `isPrd` decides which subscriptions groups 2 and 3 get.
- **Owners.** `owners` applies to every group.

## 🔐 Role map

Every group is role-assignable, and no group is a member of another. Entra roles are active, at directory scope.

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| 1 reader | `ROL INFRA AZ-SRE-READER` | nothing | Entra: Security Reader. Azure (every subscription): Reader, Azure Kubernetes Service Cluster User Role, Azure Kubernetes Service RBAC Reader | `reader.members` (standing) |
| 2 nonProdOperator | `ROL INFRA AZ-SRE-NONPROD-OPERATOR` | nothing | Azure (subscriptions with `isPrd: false`): Contributor, Azure Kubernetes Service RBAC Cluster Admin, Key Vault Secrets Officer | `nonProdOperator.members` (standing) |
| 3 prodOperator | `ROL INFRA AZ-SRE-PROD-OPERATOR` | nothing | Entra: Security Operator. Azure (subscriptions with `isPrd: true`): Contributor, Azure Kubernetes Service RBAC Cluster Admin, Key Vault Secrets Officer | `prodOperator.eligibleMembers` (PIM only) |
| 4 platformAdmin | `ROL INFRA AZ-SRE-PLATFORM-ADMIN` | nothing | Entra: Security Administrator. Azure (every subscription): Owner | `platformAdmin.eligibleMembers` (PIM only) |
| 8 auditReader | `ROL INFRA SEC-AUDIT-READER` | nothing | Entra: Global Reader. Azure (every subscription): Reader | none: add auditors by hand |

**PIM and approval.** Off by default. With `enablePIM: true`, groups 3 and 4 get PIM policies for their member and owner roles, and their `eligibleMembers` become eligible. Without PIM those groups get no eligible members at all. Each PIM setting is taken, in this order, from the group's own `pim`, the component-wide `pim`, and the built-in member settings below; anything still unset takes the [AzRole](AzRole.md) default. The owner role has no built-in settings.

| Group | Built-in member settings |
|---|---|
| 3 prodOperator | 4-hour activation, MFA, justification, ticket; no approval; permanent eligible assignments |
| 4 platformAdmin | 2-hour activation, MFA, justification, ticket, approval; permanent eligible assignments |

A group that requires approval (on either role) takes its own `approvers`, else the global `approvers`, for both roles.

## ⚠️ Gotchas & limits

- With PIM on, group 4 requires approval by default. With no approver given, the deploy stops before any resource is created: `ROL INFRA AZ-SRE-PLATFORM-ADMIN: PIM is on but no approver is given. Set its own approvers or the global approvers.`
- A PIM setting outside its limits fails the deploy the same way, naming the group and the role. An approver must be a user or a group.
- The component never adds members to group 8.
- Removing a subscription from `subscriptions` removes that subscription's role assignments on the next deploy.

## 🔗 Reference

- Generated API page: [AzSRERoles](../azAd/AzSRERoles.md).
- Related: [MDMRoles](MDMRoles.md), [InfraRoles](InfraRoles.md), [EntraIDResources](EntraIDResources.md), [InfraPulumiDeployer](InfraPulumiDeployer.md) (the identity that deploys these groups).
- Guide: [Entra ID Groups for SRE and MDM Teams](../azAd/SRE-MDM-Access-Guide.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
