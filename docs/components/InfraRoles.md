# InfraRoles

`InfraRoles` creates the SRE groups of [AzSRERoles](AzSRERoles.md) and the MDM groups of [MDMRoles](MDMRoles.md) from one set of inputs: eight fixed, role-assignable `ROL INFRA` groups in all.

```typescript
import { InfraRoles } from '@drunk-pulumi/azure-components/azAd';
```

The same inputs work as the `infraRoles` entry of [EntraIDResources](EntraIDResources.md). The team setup, the deploying identity's rights and the manual steps are in [Entra ID Groups for SRE and MDM Teams](../azAd/SRE-MDM-Access-Guide.md).

## 🚀 Usage

```typescript
import { InfraRoles } from '@drunk-pulumi/azure-components/azAd';

const roles = new InfraRoles('infra-roles', {
  enablePIM: true, // needs Entra ID P2
  approvers: ['<approver group object id>'],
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

export const sreReaderGroupId = roles.sre.reader.objectId;
export const mdmAdminGroupId = roles.mdm.admin.objectId;
```

- **Shared inputs.** `enablePIM`, `approvers`, `owners` and `pim` go to both components. Everything else sits under `sre` and `mdm`, with the same fields as [AzSRERoles](AzSRERoles.md) and [MDMRoles](MDMRoles.md).
- **Outputs.** `sre` holds the five SRE groups and `mdm` the three MDM groups, each `{ objectId, displayName }`.

![InfraRoles checks the approvers of groups 4 and 7 when PIM is on, then AzSRERoles and MDMRoles create each role-assignable group with its Entra roles and PIM policy, plus the Azure role assignments per subscription and the Intune roles; a missing or wrong approver refuses the deploy.](../azAd/diagrams/infra-roles.svg)

## 🔐 Role map

`InfraRoles` adds no group or role of its own. The eight groups and their roles are in the role maps of [AzSRERoles](AzSRERoles.md) (groups 1, 2, 3, 4, 8) and [MDMRoles](MDMRoles.md) (groups 5, 6, 7).

**PIM and approval.** As in the two components: with `enablePIM: true`, groups 3, 4, 6 and 7 get PIM, and groups 4 and 7 require approval by default.

## ⚠️ Gotchas & limits

- Both components' PIM checks run before either creates anything. A missing approver for group 4 or 7, or a PIM setting outside its limits, stops the whole deploy with an error naming the group.
- The group names are tenant-wide. Create one set per tenant: either this component, or the `infraRoles` entry of one `EntraIDResources`, not both.
- The deploying identity needs the Azure and the Intune Graph permissions: on [InfraPulumiDeployer](InfraPulumiDeployer.md), turn on both `enableAzureDeployment` and `enableIntuneDeployment`.

## 🔗 Reference

- Generated API page: [InfraRoles](../azAd/InfraRoles.md).
- Related: [AzSRERoles](AzSRERoles.md), [MDMRoles](MDMRoles.md), [EntraIDResources](EntraIDResources.md), [InfraPulumiDeployer](InfraPulumiDeployer.md).
- Guide: [Entra ID Groups for SRE and MDM Teams](../azAd/SRE-MDM-Access-Guide.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
