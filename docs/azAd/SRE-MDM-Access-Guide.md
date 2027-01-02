# Entra ID Groups for SRE and MDM Teams

When this is done, nobody on the SRE or MDM teams holds an admin role directly. Access comes from 8 Entra ID groups, plus an optional developer group for Pulumi previews. Everyday access is always on, and privileged access is activated through PIM and expires by itself. There are two Azure subscriptions, Production and Non-Prod, so every Azure role is assigned once, at subscription level, and everything inside the subscription inherits it.

This library deploys the groups and their roles (steps 1 to 4 below) with three components in the `azAd` module:

- `AzSRERoles` creates the SRE groups 1, 2, 3, 4 and 8, with their Entra roles and their Azure roles on each subscription. Given `infraAsCodeDeveloper`, it also creates the optional developer group `ROL INFRA AS CODE AZ-DEVELOPER`.
- `MDMRoles` creates the MDM groups 5, 6 and 7, with their Entra roles, the `custom-mdm-help-desk-operator` Intune role and the 4 Intune role assignments.
- `InfraRoles` creates both from one set of inputs and returns both sets of groups.

The rest of this guide (the peering policy in step 2, and steps 5 to 7) stays manual.

> **Before you run anything:** the manual steps have not been tested against a live tenant. Start with a non-production subscription. Menu names can differ slightly between tenants.

## Background

### The two subscriptions

| Subscription | Holds | Network |
| --- | --- | --- |
| **Production** | Production workloads | Its own hub and spokes, inside the subscription |
| **Non-Prod** | Dev and Sandbox workloads | Its own hub and spokes, inside the subscription |

The two networks are never peered or otherwise connected, so nothing in Dev or Sandbox can reach Production, even by accident. Roles alone can't guarantee that: group 4 is Owner of both subscriptions, and an SRE engineer with group 3 active also holds group 2. Step 2 adds an Azure Policy that blocks cross-subscription peering for everyone.

Group 3 can change the Production hub. The hub network (firewall, gateways, DNS, peerings) sits inside the Production subscription, so the Operate set there covers the hub too. A bad firewall or route change during an incident can take down all of Production.

### The 8 groups

| # | Group | Made by | Description |
| --- | --- | --- | --- |
| 1 | `ROL INFRA AZ-SRE-READER` | `AzSRERoles` | Read-only access to both Azure subscriptions (Production and Non-Prod), including AKS and Defender. Standing membership for SRE engineers. |
| 2 | `ROL INFRA AZ-SRE-NONPROD-OPERATOR` | `AzSRERoles` | Operate the Non-Prod subscription (Dev and Sandbox): change Azure resources, administer AKS clusters and manage Key Vault secrets. Standing membership for SRE engineers. |
| 3 | `ROL INFRA AZ-SRE-PROD-OPERATOR` | `AzSRERoles` | Change and fix the Production subscription: Azure resources, AKS clusters, Key Vault secrets and Defender alerts. Eligible through PIM, 4-hour activation with a ticket. |
| 4 | `ROL INFRA AZ-SRE-PLATFORM-ADMIN` | `AzSRERoles` | Owner of every Azure subscription and Security Administrator in Entra ID, including granting access. Eligible through PIM, 2-hour activation with a ticket and approval. 2 members at most. |
| 5 | `ROL INFRA MDM-HELPDESK` | `MDMRoles` | Everyday device and user support: sync, reboot and lock devices in Intune (no wipe, retire, delete or reset), and manage users and passwords. Standing membership for helpdesk technicians. |
| 6 | `ROL INFRA MDM-ENGINEER` | `MDMRoles` | Manage Intune policies, profiles, apps and endpoint security, Entra ID devices and user MFA resets. Eligible through PIM, 8-hour activation. |
| 7 | `ROL INFRA MDM-ADMIN` | `MDMRoles` | Tenant-wide Intune administration, including wipe and retire, plus Entra ID device, user and authentication administration. Eligible through PIM, 2-hour activation with a ticket and approval. 2 members at most. |
| 8 | `ROL INFRA SEC-AUDIT-READER` | `AzSRERoles` | Read-only access to Entra ID, Intune, Defender and every Azure subscription for auditors. Active membership with an end date. |

**Optional developer group.** `ROL INFRA AS CODE AZ-DEVELOPER`, made by `AzSRERoles` only when `sre.infraAsCodeDeveloper` is given: Preview infrastructure-as-code changes on the Non-Prod subscription: read Azure resources, AKS and Key Vault secrets, and list the keys a preview reads. No change rights, nothing on Production. Standing membership for developers. It has no PIM and no Entra role.

The description is set as each group's **Description** in Entra ID, so anyone who opens the group sees what it grants and how people get in. **Standing** means always on. **PIM** (Privileged Identity Management) means people activate access when they need it, and it expires by itself.

### Roles

Each group holds exactly these roles. Entra roles are active, at directory scope.

| # | Entra roles | Intune roles (scope) | Non-Prod subscriptions | Production subscriptions |
| --- | --- | --- | --- | --- |
| 1 | Security Reader | none | Read set | Read set |
| 2 | none | none | Operate set | none |
| 3 | Security Operator | none | none | Operate set |
| 4 | Security Administrator | none | Owner | Owner |
| 5 | Helpdesk Administrator, Authentication Administrator | `custom-mdm-help-desk-operator` (support-staff groups) | none | none |
| 6 | Cloud Device Administrator, Authentication Administrator, Security Reader | `custom-mdm-help-desk-operator` (support-staff groups); Policy and Profile Manager, Application Manager, Endpoint Security Manager (managed-scope groups) | none | none |
| 7 | Intune Administrator, Cloud Device Administrator, Security Reader, User Administrator, Authentication Administrator | none | none | none |
| 8 | Global Reader | none | Reader | Reader |
| developer (optional) | none | none | Developer set | none |

Only two Azure role sets are needed for groups 1 to 8; the optional developer group has its own:

| Role set | Azure roles |
| --- | --- |
| **Read** | Reader; Azure Kubernetes Service Cluster User Role; Azure Kubernetes Service RBAC Reader |
| **Operate** | Contributor; Azure Kubernetes Service RBAC Cluster Admin; Key Vault Secrets Officer |
| **Developer** | Reader; the custom key-read role `Infra As Code Key Reader (<first non-prod subscription id>)`; Key Vault Secrets User; Azure Kubernetes Service Cluster User Role; Azure Kubernetes Service RBAC Reader |

**Why Developer has a custom role:** a preview reads the access keys of Redis, Managed Redis, App Configuration, SignalR, Storage, Service Bus and AI Search, and Reader does not allow that. The custom role allows only those key reads; its actions are listed on the [AzSRERoles](AzSRERoles.md) page. With no non-prod subscription, the group gets no Azure role and the custom role is not created. The group cannot preview Kubernetes resources on a cluster with local accounts on, which needs the cluster's admin credentials.

**Why Operate needs more than Contributor:** Contributor manages Azure resources, but doesn't grant access inside AKS or to Key Vault secrets when those use Azure RBAC.

**Why group 4 has Owner:** it replaces three separate roles and a condition. Owner has full control, including granting access to others, so keep the group to 2 people, with PIM, approval and alerts.

The security roles and Global Reader also give access to the Defender portal and read access to Intune.

What the MDM roles add:

| Role | Lets the group | Watch out for |
| --- | --- | --- |
| Helpdesk Administrator (5) | Reset passwords of non-admin users | It can't reset admins. |
| User Administrator (7) | Create, edit and delete users; reset passwords; manage groups and licences | It manages every group that is **not** role-assignable, including the Intune target groups in step 3 and any group used by Conditional Access or Cloudflare. |
| Authentication Administrator (5, 6, 7) | Reset passwords and MFA methods, and require MFA re-registration, for non-admin users | It can't reset admins. That needs Privileged Authentication Administrator, which stays outside both teams. |
| Cloud Device Administrator (6, 7) | Enable, disable and delete devices in Entra ID; read BitLocker keys | Deleting an Entra device breaks its Intune enrolment. |
| `custom-mdm-help-desk-operator` (5, 6) | Sync, reboot, lock, locate and run other remote tasks on devices; read policies and apps | A copy of the built-in Help Desk Operator role without the destructive actions, built in step 3. |

Members and owners of role-assignable groups are protected: only a Privileged Authentication Administrator or Global Administrator can reset their password or MFA. So groups 5, 6 and 7 can't reset each other, or anyone in the SRE groups. Those resets go to an admin outside both teams.

Engineers in group 5 already have the helpdesk role. Giving it to group 6 as well means an engineer who isn't in group 5 still gets it while active.

> **Security Administrator can edit Conditional Access policies and Intune endpoint security.** This is another reason to keep group 4 small.

### Who joins what

| Person | Standing | Eligible through PIM |
| --- | --- | --- |
| SRE engineer | 1, 2 | 3 |
| SRE lead (2 at most) | 1, 2 | 3, 4 |
| Helpdesk technician | 5 | None |
| MDM engineer | 5 | 6 |
| MDM lead (2 at most) | 5 | 6, 7 |
| Auditor | 8, with an end date | None |

One person can be in both teams for now, but someone else must approve their requests for groups 4 and 7.

### Keep outside both teams

Global Administrator, Privileged Role Administrator, Privileged Authentication Administrator and Conditional Access Administrator.

## Deploy with this library

![InfraRoles checks the approvers of groups 4 and 7 when PIM is on, then AzSRERoles and MDMRoles create each role-assignable group with its Entra roles and PIM policy, plus the Azure role assignments per subscription and the Intune roles; a missing or wrong approver refuses the deploy.](diagrams/infra-roles.svg)

### The deploying identity

The identity that runs `pulumi up` needs:

- **Privileged Role Administrator** in Entra ID, to assign directory roles to role-assignable groups.
- **Owner** on each subscription the SRE groups get roles on.
- **Microsoft Graph permissions** to manage groups, directory roles, PIM for Groups and Intune roles.
- **`Directory.Read.All`**: with PIM on, the component looks up each approver to tell a user from a group.

[InfraPulumiDeployer](InfraPulumiDeployer.md) creates such an identity from three separate options: `enableAzureDeployment` gives `Owner` on the subscriptions, `enableEntraDeployment` declares the Graph permissions for groups, directory roles and PIM for Groups (including `Directory.Read.All`), and `enableIntuneDeployment` declares the Intune ones. The Graph permissions are no longer tied to the `Owner` identity: one deployer can hold all three options, or each can be its own deployer. A Global Administrator still grants admin consent, and the deployer does not get the Privileged Role Administrator role. Which options each component needs is in [Access and permissions](../access-and-permissions.md#which-options-a-stack-needs).

Intune roles are created by the dynamic providers of `@drunk-pulumi/azure-providers`, which run inside your Pulumi program and sign in with `DefaultAzureCredential` (Azure CLI login, environment variables or a managed identity). The `azuread` and `azure-native` providers use their own provider configuration. Both sign-ins need the rights above.

PIM needs Entra ID P2 or Entra ID Governance licences for everyone who uses it.

### Quick start

```bash
npm install @drunk-pulumi/azure-components @pulumi/pulumi
```

```typescript
import { InfraRoles } from '@drunk-pulumi/azure-components/azAd';

const platformLead = '00000000-0000-0000-0000-000000000001'; // Entra user object id
const approverGroup = '00000000-0000-0000-0000-000000000002'; // Entra group object id
const staffUsers = '00000000-0000-0000-0000-000000000003'; // group of the staff the helpdesk supports
const managedDevices = '00000000-0000-0000-0000-000000000004'; // group of the users and devices MDM manages

const roles = new InfraRoles('infra-roles', {
  enablePIM: true, // needs Entra ID P2
  approvers: [approverGroup],
  owners: [platformLead],
  sre: {
    subscriptions: [
      { id: '<non-prod-subscription-id>', isPrd: false },
      { id: '<production-subscription-id>', isPrd: true },
    ],
    reader: { members: [platformLead] },
    platformAdmin: { eligibleMembers: [platformLead] },
  },
  mdm: {
    supportScopeGroups: [staffUsers],
    managedScopeGroups: [managedDevices],
  },
});

export const sreReaderGroupId = roles.sre.reader.objectId;
export const mdmAdminGroupId = roles.mdm.admin.objectId;
```

This one program creates the 8 groups, 14 Entra role assignments, 16 Azure role assignments (2 subscriptions), 4 PIM policies, 1 eligible member, 1 standing member, the `custom-mdm-help-desk-operator` Intune role and 4 Intune role assignments.

When you need only one team's groups, use `AzSRERoles` or `MDMRoles` alone, or give `InfraRoles` only `sre` or only `mdm`. `InfraRoles` passes `enablePIM`, `approvers`, `owners` and `pim` to each component it creates.

#### Or as part of `EntraIDResources`

The same inputs work as the `infraRoles` entry of `EntraIDResources`, next to the stack's other Entra ID groups and its Pulumi deployer:

```typescript
import { EntraIDResources } from '@drunk-pulumi/azure-components';

const platformLead = '00000000-0000-0000-0000-000000000001'; // Entra user object id
const approverGroup = '00000000-0000-0000-0000-000000000002'; // Entra group object id
const staffUsers = '00000000-0000-0000-0000-000000000003'; // group of the staff the helpdesk supports
const managedDevices = '00000000-0000-0000-0000-000000000004'; // group of the users and devices MDM manages

const entra = new EntraIDResources('my-stack', {
  infraRoles: {
    enablePIM: true, // needs Entra ID P2
    approvers: [approverGroup],
    owners: [platformLead],
    sre: {
      subscriptions: [
        { id: '<non-prod-subscription-id>', isPrd: false },
        { id: '<production-subscription-id>', isPrd: true },
      ],
      reader: { members: [platformLead] },
      platformAdmin: { eligibleMembers: [platformLead] },
    },
    mdm: {
      supportScopeGroups: [staffUsers],
      managedScopeGroups: [managedDevices],
    },
  },
});

export const sreReaderGroupId = entra.infraRoles?.sre?.reader.objectId;
export const mdmAdminGroupId = entra.infraRoles?.mdm?.admin.objectId;
```

It creates the same groups and roles as the `InfraRoles` program above. The group names are tenant-wide, so create one set: either the standalone components or one `infraRoles` entry. Component pages: [InfraRoles](InfraRoles.md), [EntraIDResources](../EntraIDResources.md).

### Inputs

| Input | Applies to | What it does |
| --- | --- | --- |
| `enablePIM` | groups 3, 4, 6, 7 | Turns PIM on. Default `false`: those groups then get no PIM policy and no eligible members. |
| `approvers` | groups 4, 7 | Global approvers (user or group object ids) of PIM activations. `platformAdmin.approvers` and `admin.approvers` replace them for one group. |
| `owners` | every group | Owners of every group the components create. |
| `sre.subscriptions` | groups 1, 2, 3, 4, 8 | Each subscription with `isPrd`. Groups 1, 4 and 8 get their roles on all of them, group 2 on the non-production ones, group 3 on the production ones. |
| `sre.reader.members`, `sre.nonProdOperator.members`, `mdm.helpdesk.members` | groups 1, 2, 5 | Standing members. |
| `sre.infraAsCodeDeveloper` | developer group | Optional. Given, creates the developer group with `members` as its standing members; it gets its roles on the non-production subscriptions only. Left out, the group is not created. |
| `sre.prodOperator`, `sre.platformAdmin`, `mdm.engineer`, `mdm.admin` | groups 3, 4, 6, 7 | `eligibleMembers` (added only with PIM on, with no end date); `approvers` on groups 4 and 7. |
| `mdm.supportScopeGroups` | Intune | Entra groups the `custom-mdm-help-desk-operator` assignment covers. |
| `mdm.managedScopeGroups` | Intune | Entra groups the 3 built-in Intune role assignments cover. |

The library never adds members to group 8: add auditors by hand. Each group ignores member changes made outside Pulumi, so members added by hand stay.

### When the deploy is refused

With `enablePIM: true`, groups 4 and 7 need approvers: their own or the global ones. When both are empty, the deploy stops before any resource is created, with an error that names the group:

```text
ROL INFRA AZ-SRE-PLATFORM-ADMIN: PIM is on but no approver is given. Set its own approvers or the global approvers.
```

An approver that is neither a user nor a group also refuses the deploy, with an error naming the group and the approver's object type.

## Configure

Steps 1 to 4 are what the components above deploy. The portal path below is the manual equivalent, and lists what the code gets right. The peering policy in step 2 and steps 5 to 7 are not in the library.

### Before you start

- [ ] Entra ID P2 or Entra ID Governance licences for everyone who uses PIM
- [ ] Two tested break-glass accounts, excluded from the compliant-device rule
- [ ] Privileged Role Administrator, Intune Administrator, and Owner on each subscription for the person doing the manual steps (for a Pulumi deploy, see [The deploying identity](#the-deploying-identity))
- [ ] An approver and a backup for groups 4 and 7
- [ ] Key Vaults set to the Azure RBAC permission model. With access policies, a Contributor can grant themselves access to secrets.
- [ ] An export of current access for each subscription:

```bash
az role assignment list --all --subscription "<subscription-id>" -o json > roles-before-<env>.json
```

### Step 1: Create the groups and assign Entra roles

1. Go to **Groups > New group**, choose **Security**, and set **Microsoft Entra roles can be assigned to the group** to **Yes**. This **can only be set when a group is created**.
2. Create the 8 groups, and the developer group if you use it, with the names and descriptions in the tables above. The mail nickname can't contain spaces, so use dashes there (`ROL-INFRA-AZ-SRE-READER`).
3. Under **Roles & admins**, assign each group its Entra roles from the table above as **Active**, at directory scope (`/`). The group holds the role permanently; PIM in step 4 controls who is in the group.

If a role assignment fails because a new group isn't found yet, wait a minute and retry.

### Step 2: Assign Azure roles

Go to **Subscription > Access control (IAM) > Add role assignment**, and assign each group the roles from the roles table at subscription scope (`/subscriptions/<subscription-id>`):

| Subscriptions | Group | Roles |
| --- | --- | --- |
| Production, Non-Prod | `ROL INFRA AZ-SRE-READER` | **Read** set |
| Production, Non-Prod | `ROL INFRA AZ-SRE-PLATFORM-ADMIN` | Owner |
| Production, Non-Prod | `ROL INFRA SEC-AUDIT-READER` | Reader |
| Non-Prod | `ROL INFRA AZ-SRE-NONPROD-OPERATOR` | **Operate** set |
| Production | `ROL INFRA AZ-SRE-PROD-OPERATOR` | **Operate** set |
| Non-Prod | `ROL INFRA AS CODE AZ-DEVELOPER` (optional) | **Developer** set; create the custom key-read role first, with the actions on the [AzSRERoles](AzSRERoles.md) page |

When you add a subscription (for example a new region), give it the same assignments as its Production or Non-Prod counterpart. With the library, add it to `sre.subscriptions` with the matching `isPrd`.

**Keep the two networks apart.** Assign this Azure Policy, with effect Deny, to both subscriptions. It refuses any VNet peering whose remote network is in another subscription, whoever asks, Owner included:

```json
{
  "mode": "All",
  "policyRule": {
    "if": {
      "anyOf": [
        {
          "allOf": [
            { "field": "type", "equals": "Microsoft.Network/virtualNetworks/virtualNetworkPeerings" },
            { "field": "Microsoft.Network/virtualNetworks/virtualNetworkPeerings/remoteVirtualNetwork.id", "notContains": "[subscription().subscriptionId]" }
          ]
        },
        {
          "allOf": [
            { "field": "type", "equals": "Microsoft.Network/virtualNetworks" },
            {
              "count": {
                "field": "Microsoft.Network/virtualNetworks/virtualNetworkPeerings[*]",
                "where": { "field": "Microsoft.Network/virtualNetworks/virtualNetworkPeerings[*].remoteVirtualNetwork.id", "notContains": "[subscription().subscriptionId]" }
              },
              "greater": 0
            }
          ]
        }
      ]
    },
    "then": { "effect": "deny" }
  }
}
```

The second block catches peerings declared inside the VNet resource itself, which is how some IaC tools send them. Peering is the usual path between networks, but not the only one: also keep VNet-to-VNet VPN connections and private endpoints from one subscription into the other out of the designs.

### Step 3: Set up Intune

1. Build the custom helpdesk role. Built-in roles can't be edited, so copy one: go to **Tenant administration > Roles > All roles**, tick **Help Desk Operator**, choose **Duplicate**, and name the copy `custom-mdm-help-desk-operator`. Set its **Description** to:

   > Help Desk Operator without remote wipe, retire, Clean PC, device delete or managed app wipe.

   Then change these permissions:

   | Device action | Permission | Set to |
   | --- | --- | --- |
   | Wipe | Remote tasks > Wipe | No |
   | Retire | Remote tasks > Retire | No |
   | Fresh Start | Remote tasks > Clean PC | No |
   | Delete | Managed devices > Delete | No (already off in Help Desk Operator) |
   | App wipe | Managed apps > Wipe | No |

   Leave the rest as copied. **Managed apps > Wipe** is a separate, app-level wipe that removes only company data from an app (used on personal phones).

2. Assign each Intune role. Open the role, then **Assignments > Assign**, and create one assignment per role:

   | Intune role | Assignment name (library) | Admin groups | Scope (groups) |
   | --- | --- | --- | --- |
   | `custom-mdm-help-desk-operator` | `custom-mdm-help-desk-operator` | `ROL INFRA MDM-HELPDESK`, `ROL INFRA MDM-ENGINEER` | User groups of the staff they support (`supportScopeGroups`). Avoid dynamic device groups, which can make remote tasks fail. |
   | Policy and Profile Manager | `custom-mdm-policy-and-profile-manager` | `ROL INFRA MDM-ENGINEER` | All users and devices the team manages (`managedScopeGroups`) |
   | Application Manager | `custom-mdm-application-manager` | `ROL INFRA MDM-ENGINEER` | All users and devices the team manages (`managedScopeGroups`) |
   | Endpoint Security Manager | `custom-mdm-endpoint-security-manager` | `ROL INFRA MDM-ENGINEER` | All users and devices the team manages (`managedScopeGroups`) |

   `ROL INFRA MDM-ADMIN` needs no Intune assignment: the Intune Administrator Entra role covers all of Intune.

3. Create the groups that engineers target apps and policies at, and make the engineers owners of them.
4. Consider **Multi Admin Approval** for wipe, retire, delete, app and script changes.

### Step 4: Turn on PIM and add people

1. Go to **ID Governance > Privileged Identity Management > Groups** and bring in groups 3, 4, 6 and 7, and group 8 if you add auditors through PIM.
2. For groups 3, 4, 6 and 7, open **Settings > Member**, require MFA and a reason, then apply:

   | Group | Max time | Ticket | Approval |
   | --- | --- | --- | --- |
   | 3 `ROL INFRA AZ-SRE-PROD-OPERATOR` | 4 hours | Yes | No |
   | 4 `ROL INFRA AZ-SRE-PLATFORM-ADMIN` | 2 hours | Yes | Yes |
   | 6 `ROL INFRA MDM-ENGINEER` | 8 hours | No | No |
   | 7 `ROL INFRA MDM-ADMIN` | 2 hours | Yes | Yes |

3. Turn on activation emails.
4. Add people to groups 3, 4, 6 and 7 as **Eligible** members.
5. Add auditors to group 8 as **Active** members with an end date.
6. Add people directly to groups 1, 2 and 5, and to the developer group. Nested groups aren't supported.

With `enablePIM: true` the library applies items 2, 3 and 4: the settings in the table, MFA and a reason on every activation, activation emails to the default recipients, and the `eligibleMembers` you list as eligible with no end date. Item 6 is the `members` input. Item 5 stays manual.

**To activate:** go to **PIM > My roles > Groups > Activate**. If a portal still shows the old access, sign out and back in.

### Step 5: Lock down AKS

Contributor can download the local cluster admin credential and bypass the AKS roles. Disabling local accounts closes that gap. Do non-production first, and use a change window for Production.

1. Find any pipeline that uses `az aks get-credentials --admin` and move it to an Entra identity, or it will break.
2. Turn on Entra integration, which can't be turned off again, and Azure RBAC:

   ```bash
   az aks update -g <resource-group> -n <cluster> --enable-aad --enable-azure-rbac
   ```

3. Test each group against the cluster:

   ```bash
   az aks get-credentials -g <resource-group> -n <cluster> --overwrite-existing
   kubelogin convert-kubeconfig -l azurecli
   kubectl auth can-i delete pods -A    # Reader: no
   kubectl auth can-i '*' '*' -A        # Operator: yes
   ```

4. **Only after both pass:**

   ```bash
   az aks update -g <resource-group> -n <cluster> --disable-local-accounts
   ```

> **Lockout risk:** without working Entra admin access, step 4 locks you out of the cluster.

Admin credentials downloaded earlier can stay valid until you rotate the cluster certificates. Rotation causes downtime, so plan it separately.

### Step 6: Check the Defender portal

Open **Permissions** and check whether unified RBAC is active.

- **Not active:** leave it off. Turning on Defender for Endpoint RBAC removes access from Security Readers until they are given a role there.
- **Active:** you may also need to assign Defender roles to groups 1, 3, 4, 6, 7 and 8.

### Step 7: Remove old access

After every test below passes:

1. Remove direct Owner, Contributor and User Access Administrator assignments from individuals.
2. Remove Global Administrator, Intune Administrator and User Administrator from daily-use accounts.
3. Keep the break-glass accounts, and check pipeline identities before removing any.

## Verify

- [ ] Group 1 can view Production but not change it
- [ ] Group 2 can change Non-Prod but not Production
- [ ] Creating a peering between a Production and a Non-Prod VNet is denied by policy, even for group 4
- [ ] Group 3 can change Production only after activating
- [ ] Group 4 can't activate without another person's approval
- [ ] `az aks get-credentials --admin` fails on every cluster
- [ ] Group 5 can sync and reboot a device, but can't wipe, retire, delete or Fresh Start it
- [ ] Group 5 can reset a staff member's password, but not the password of anyone in groups 1 to 8
- [ ] Group 6 can edit a test policy and reset a staff member's MFA after activating
- [ ] Group 7 can wipe a test device after activating, with a second approval if Multi Admin Approval is on
- [ ] MDM groups can't see any Azure subscription
- [ ] Group 8 is read-only everywhere
- [ ] Both break-glass accounts can sign in

### If something goes wrong

| Problem | Action |
| --- | --- |
| Someone lost access they need | Add them to the right group |
| PIM activation fails | A Privileged Role Administrator adds a time-limited active membership |
| Locked out of AKS | Activate the operator group, then run `az aks update -g <rg> -n <cluster> --enable-local-accounts` |
| A compliance policy blocks everyone | Use a break-glass account to set the Conditional Access policy to report-only |

### Ongoing

- **Same day:** update groups when people join or leave.
- **Monthly:** review activations of groups 4 and 7.
- **Quarterly:** review access for all 8 groups and test the break-glass accounts.
- **Alert on:** break-glass sign-ins, activations of groups 4 and 7, Conditional Access changes, and new Owner or Contributor assignments.
- **New region (Indonesia, UK):** give its subscriptions the step 2 assignments. Create regional groups only when the region has its own staff.
- **Cloudflare:** manage its admin roles in Cloudflare, because Azure roles don't cover it.

**ISO 27001:2022 controls supported:** A.5.3, A.5.15, A.5.16, A.5.18, A.8.2 and A.8.15. Keep the access reviews and PIM history as evidence, and confirm the mapping with your auditor.

## References

- [Intune built-in role permissions](https://learn.microsoft.com/en-us/intune/intune-service/fundamentals/role-based-access-control-reference)
- [Create a custom Intune role](https://learn.microsoft.com/en-us/intune/intune-service/fundamentals/create-custom-role)
- [Assign Intune roles](https://learn.microsoft.com/en-us/intune/intune-service/fundamentals/assign-role)
- [PIM for Groups](https://learn.microsoft.com/en-us/entra/id-governance/privileged-identity-management/concept-pim-for-groups)
- [Role-assignable groups](https://learn.microsoft.com/azure/active-directory/roles/groups-concept)
- [Entra ID authorization for AKS](https://learn.microsoft.com/azure/aks/entra-id-authorization)
- [Defender unified RBAC](https://learn.microsoft.com/defender-xdr/manage-rbac)
