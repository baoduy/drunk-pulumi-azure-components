# AzSRERoles

`AzSRERoles` creates the five fixed, role-assignable SRE and audit groups (`ROL INFRA …`) with their Entra roles, their Azure roles on each subscription and, optionally, PIM. On request it also creates a sixth group, `ROL INFRA AS CODE AZ-DEVELOPER`, whose members can run `pulumi preview` on the non-production subscriptions but cannot deploy.

```typescript
import { AzSRERoles } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** [InfraRoles](InfraRoles.md) (`sre`), and so `EntraIDResources.infraRoles`

The team setup, the deploying identity's rights and the manual steps are in [Entra ID Groups for SRE and MDM Teams](SRE-MDM-Access-Guide.md).

## 🚀 Quick start

```typescript
import { AzSRERoles } from '@drunk-pulumi/azure-components/azAd';

const sre = new AzSRERoles('sre', {
  subscriptions: [{ id: '<subscription id>', isPrd: false }],
});

export const sreGroups = sre.getOutputs(); // reader, nonProdOperator, prodOperator, platformAdmin, auditReader
```

## 🏭 Production example

The groups are tenant-wide and behave the same on every stack. This example covers a production subscription and turns PIM on.

```typescript
const sre = new AzSRERoles('sre', {
  subscriptions: [
    { id: '<non-prod subscription id>', isPrd: false },
    { id: '<production subscription id>', isPrd: true }, // gets the prodOperator roles
  ],
  enablePIM: true, // needs Entra ID P2
  approvers: ['<approver group object id>'], // required: platformAdmin needs approval
  reader: { members: ['<sre engineer object id>'] },
  nonProdOperator: { members: ['<sre engineer object id>'] },
  prodOperator: { eligibleMembers: ['<sre engineer object id>'] },
  platformAdmin: { eligibleMembers: ['<sre lead object id>'], pim: { members: { maxActivationHours: 1 } } },
  infraAsCodeDeveloper: { members: ['<pulumi developer object id>'] }, // optional: preview-only on non-prod
});
```

## 🧩 Through AppResources / ResourceBuilder

To create the SRE and the MDM groups together, use [InfraRoles](InfraRoles.md) or the `infraRoles` entry of [EntraIDResources](../EntraIDResources.md): the fields of `AzSRERoles` go under `sre`, apart from the shared `enablePIM`, `approvers`, `owners` and `pim`.

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `subscriptions` | `{ id: string; isPrd: boolean }[]` | required | The subscriptions the groups get their Azure roles on. `isPrd` decides which ones groups 2 and 3 get. |
| `enablePIM` | `boolean` | `false` | Turns PIM on for groups 3 and 4. Needs Entra ID P2. |
| `approvers` | `Input<string>[]` | — | Global approvers (user or group object ids) of PIM activations. |
| `pim.members` / `pim.owners` | PIM settings | see below | Component-wide PIM settings of groups 3 and 4. |
| `owners` | `Input<string>[]` | — | Owners of every group. |
| `reader.members` | `Input<string>[]` | — | Standing members of group 1. |
| `nonProdOperator.members` | `Input<string>[]` | — | Standing members of group 2. |
| `prodOperator`, `platformAdmin` | `{ eligibleMembers?, approvers?, pim? }` | — | Groups 3 and 4: eligible members (PIM only), approvers replacing the global ones, and PIM settings overriding the component-wide ones. |
| `infraAsCodeDeveloper` | `{ members?: Input<string>[] }` | — | Given, creates the developer group `ROL INFRA AS CODE AZ-DEVELOPER`; left out, creates neither the group nor its custom key-read role. `members` are its standing members (user or group object ids), none by default. |

The PIM settings are those of [AzRole](AzRole.md), without `approvers`.

## 📤 Outputs

`getOutputs()` returns these five properties, each `{ objectId, displayName }` as outputs, plus `infraAsCodeDeveloper` when that input is given.

| Property | Group |
|---|---|
| `reader` | 1 `ROL INFRA AZ-SRE-READER` |
| `nonProdOperator` | 2 `ROL INFRA AZ-SRE-NONPROD-OPERATOR` |
| `prodOperator` | 3 `ROL INFRA AZ-SRE-PROD-OPERATOR` |
| `platformAdmin` | 4 `ROL INFRA AZ-SRE-PLATFORM-ADMIN` |
| `auditReader` | 8 `ROL INFRA SEC-AUDIT-READER` |
| `infraAsCodeDeveloper` | developer `ROL INFRA AS CODE AZ-DEVELOPER`; only when the `infraAsCodeDeveloper` input is given, otherwise the key is absent |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| five groups | [AzRole](AzRole.md) (role-assignable, no stack prefix, duplicate names refused) | always |
| one Entra role per group and role in the role map | `azuread:DirectoryRoleAssignment`, directory scope | always |
| one Azure role per group, role and subscription in the role map | [RoleAssignment](RoleAssignment.md), subscription scope | always |
| member and owner PIM policies of groups 3 and 4 | `azuread:GroupRoleManagementPolicy` | `enablePIM: true` |
| the developer group and its Azure roles | [AzRole](AzRole.md), [RoleAssignment](RoleAssignment.md) | `infraAsCodeDeveloper` given |
| custom role `Infra As Code Key Reader (<first non-prod subscription id>)`, assignable on every non-prod subscription, and one assignment of it to the developer group per non-prod subscription | `azure-native:authorization:RoleDefinition`, `azure-native:authorization:RoleAssignment` | `infraAsCodeDeveloper` given and at least one subscription has `isPrd: false` |

## 🌍 dev vs prd

No difference: the groups have the same names on every stack (no stack prefix), so deploy them once per tenant. `isPrd` on a subscription, not the stack, decides what groups 2 and 3 and the developer group get.

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map.** Every group is role-assignable, and no group is a member of another. Entra roles are active, at directory scope.

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| 1 reader | `ROL INFRA AZ-SRE-READER` | nothing | Entra: Security Reader. Azure (every subscription): Reader, Azure Kubernetes Service Cluster User Role, Azure Kubernetes Service RBAC Reader | `reader.members` (standing) |
| 2 nonProdOperator | `ROL INFRA AZ-SRE-NONPROD-OPERATOR` | nothing | Azure (subscriptions with `isPrd: false`): Contributor, Azure Kubernetes Service RBAC Cluster Admin, Key Vault Secrets Officer | `nonProdOperator.members` (standing) |
| 3 prodOperator | `ROL INFRA AZ-SRE-PROD-OPERATOR` | nothing | Entra: Security Operator. Azure (subscriptions with `isPrd: true`): Contributor, Azure Kubernetes Service RBAC Cluster Admin, Key Vault Secrets Officer | `prodOperator.eligibleMembers` (PIM only) |
| 4 platformAdmin | `ROL INFRA AZ-SRE-PLATFORM-ADMIN` | nothing | Entra: Security Administrator. Azure (every subscription): Owner | `platformAdmin.eligibleMembers` (PIM only) |
| 8 auditReader | `ROL INFRA SEC-AUDIT-READER` | nothing | Entra: Global Reader. Azure (every subscription): Reader | none: add auditors by hand |
| developer infraAsCodeDeveloper (optional) | `ROL INFRA AS CODE AZ-DEVELOPER` | nothing | Entra: none. Azure (subscriptions with `isPrd: false`): Reader, the custom key-read role, Key Vault Secrets User, Azure Kubernetes Service Cluster User Role, Azure Kubernetes Service RBAC Reader. Production: none | `infraAsCodeDeveloper.members` (standing) |

![Given infraAsCodeDeveloper, AzSRERoles creates ROL INFRA AS CODE AZ-DEVELOPER with standing members and no PIM; on each subscription with isPrd false it grants Reader, Key Vault Secrets User, the two AKS reader roles and the custom key-read role, which lists keys only; with no non-prod subscription the group gets no Azure role and no custom role is created; left out, nothing is created.](diagrams/developer-group.svg)

**Custom key-read role.** It allows only these actions, the key reads `pulumi preview` does for the package's components, and nothing that creates, changes or deletes a resource:

| Service | Action |
|---|---|
| Redis | `Microsoft.Cache/redis/listKeys/action` |
| Managed Redis | `Microsoft.Cache/redisEnterprise/databases/listKeys/action` |
| App Configuration | `Microsoft.AppConfiguration/configurationStores/ListKeys/action` |
| SignalR | `Microsoft.SignalRService/SignalR/listkeys/action` |
| Storage | `Microsoft.Storage/storageAccounts/listkeys/action` |
| Service Bus | `Microsoft.ServiceBus/namespaces/authorizationRules/listkeys/action` |
| AI Search | `Microsoft.Search/searchServices/listQueryKeys/action` (query keys only) |

**PIM and approval.** Off by default. With `enablePIM: true`, groups 3 and 4 get PIM policies for their member and owner roles, and their `eligibleMembers` become eligible. Without PIM those groups get no eligible members at all. Each PIM setting is taken, in this order, from the group's own `pim`, the component-wide `pim`, and the built-in member settings below; anything still unset takes the [AzRole](AzRole.md) default. The owner role has no built-in settings.

| Group | Built-in member settings |
|---|---|
| 3 prodOperator | 4-hour activation, MFA, justification, ticket; no approval; permanent eligible assignments |
| 4 platformAdmin | 2-hour activation, MFA, justification, ticket, approval; permanent eligible assignments |

A group that requires approval (on either role) takes its own `approvers`, else the global `approvers`, for both roles.

## ⚠️ Gotchas and limits

- With PIM on, group 4 requires approval by default. With no approver given, the deploy stops before any resource is created: `ROL INFRA AZ-SRE-PLATFORM-ADMIN: PIM is on but no approver is given. Set its own approvers or the global approvers.`
- A PIM setting outside its limits fails the deploy the same way, naming the group and the role. An approver must be a user or a group.
- The component never adds members to group 8.
- Removing a subscription from `subscriptions` removes that subscription's role assignments on the next deploy.
- The group names are tenant-wide: create one set per tenant.
- The developer group is opt-in. Its members are standing members: it has no PIM and no Entra role.
- The developer group gets roles on the non-production subscriptions only, never on a production one. With no subscription at `isPrd: false`, the group is created with no Azure role and the custom key-read role is not created.
- The custom key-read role's name carries the first non-prod subscription id. When that first subscription changes, the role is replaced under a new name.
- The developer group cannot preview Kubernetes resources on a cluster that has local accounts on: that needs the cluster's admin credentials, which the group does not hold.
- The component grants the developer group no access to the Pulumi state, the state encryption key, Entra roles or Intune; grant state access separately. The key-read role's Storage action covers every storage account in a non-prod subscription, so a state backend kept in one is readable through its keys: keep the state outside the non-prod subscriptions if that matters.

## 🔗 Reference

- Source: `src/azAd/AzSRERoles.ts`
- Related: [MDMRoles](MDMRoles.md), [InfraRoles](InfraRoles.md), [EntraIDResources](../EntraIDResources.md), [InfraPulumiDeployer](InfraPulumiDeployer.md) (the identity that deploys these groups)
- Guide: [Entra ID Groups for SRE and MDM Teams](SRE-MDM-Access-Guide.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
