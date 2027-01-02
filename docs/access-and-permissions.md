# Access and permissions reference

Who gets which access when you deploy with `@drunk-pulumi/azure-components`: every Entra ID group the package creates, which group is a member of which, the roles each group or identity gets and where, how members are set, and where PIM applies. It describes the current code on `dev`. Each component's own page, listed in [Component pages](index.md), has a usage example and its role map.

Access is "add someone to an Entra group", not "assign a role by hand". There are four kinds of access:

- **Env roles.** One shared contributor/readOnly pair per stack ([GroupRole](azAd/GroupRole.md)), for components that have no groups of their own. A resource group grants it the role lists you pick from `rsRoleDefinitions` ([Env role map](#env-role-map-rsroledefinitions)).
- **Dedicated groups.** Components such as [KeyVault](vault/KeyVault.md), [AzKubernetes](aks/AzKubernetes.md) and [ServiceBus](services/ServiceBus.md) create their own groups and grant roles on themselves only. They are never linked to the env roles, in either direction.
- **Infra groups.** [AzSRERoles](azAd/AzSRERoles.md) and [MDMRoles](azAd/MDMRoles.md) create eight fixed, tenant-wide `ROL INFRA` groups for the SRE, MDM and audit teams, plus an optional ninth, `ROL INFRA AS CODE AZ-DEVELOPER`, for Pulumi developers who preview on non-prod.
- **Identities.** Some components grant a role, or a vault group membership, to a managed identity or service principal instead of a group. [InfraPulumiDeployer](azAd/InfraPulumiDeployer.md) is the identity Pulumi deploys with.

![Your Pulumi program creates four kinds of access: the env group pair gets the rsRoleDefinitions lists on each resource group through RsGroup; dedicated component groups get roles on their own resource; the eight ROL INFRA groups, plus an optional developer group, get Entra, Azure subscription and Intune roles, with PIM on four of them; and identities join Key Vault readOnly groups or get direct roles, with InfraPulumiDeployer holding Owner through its Azure option and declaring the Graph permissions through its Entra, Intune and access review options.](diagrams/access.svg)

## Group names

Every group is an [AzRole](azAd/AzRole.md): `ROL <STACK> <NAME>`, upper case. When the name already contains the stack name, or the component sets `disableStackPrefix` (the `ROL INFRA` groups do), the stack is left out: `ROL <NAME>`. A [GroupRole](azAd/GroupRole.md) pair adds ` CONTRIBUTOR` and ` READONLY` to its name. In the tables, `→` means "is a member of", so the left group gets everything the right one has.

Members of a component's own groups are set through its `groupMembers` prop (`types.GroupMembersArgs`). Every group ignores member changes made outside Pulumi, so members added by hand stay.

## Components that create groups or grant roles

| Component | Groups and naming | Nesting | Roles | Scope | Members setting | PIM and approval | Since |
|---|---|---|---|---|---|---|---|
| [AzRole](azAd/AzRole.md) | one group, `ROL <STACK> <NAME>` (or `ROL <NAME>` with `disableStackPrefix`); optionally role-assignable | none | none itself | — | `members`; `eligibleMembers`, `eligibleOwners` | optional: `enablePIM`, settings in `pim`, approval when `requireApproval` | before v1.6.0; stack prefix option, role-assignable and PIM in v1.7.3 |
| [GroupRole](azAd/GroupRole.md) | `ROL <STACK> <NAME> CONTRIBUTOR`, `ROL <STACK> <NAME> READONLY` | contributor → readOnly | none itself | — | `contributor.members`, `readOnly.members` | none | before v1.6.0 |
| [EntraIDResources](EntraIDResources.md) | `groups`: `ROL <STACK> <KEY>`; `groupRoles`: a GroupRole pair per key; app-role groups; `infraRoles`: the 8 `ROL INFRA` groups | as the components it builds | as the components it builds | — | per entry | `groups` and `infraRoles` can use PIM | before v1.6.0; `infraRoles` and `pulumiDeployers` unreleased (on `dev`) |
| [ResourceBuilder](ResourceBuilder.md) | env pair through the deprecated `groupRolesCreate`: `ROL <STACK> <NAME> CONTRIBUTOR` / `READONLY` | contributor → readOnly | through [RsGroup](common/RsGroup.md): its `roleAssignments` lists | resource group | `groupRolesCreate.<tier>.members` | none | before v1.6.0 |
| [RsGroup](common/RsGroup.md) | none: grants to the env pair it is given | — | each `roleAssignments` list (`readOnly` to env readOnly, `contributor` to env contributor) | resource group | — | none | before v1.6.0; least-privilege map and refused entries in v1.7.0 |
| [KeyVault](vault/KeyVault.md) | `ROL <STACK> <NAME>-KV CONTRIBUTOR`, `ROL <STACK> <NAME>-KV READONLY` | contributor → readOnly | readOnly: `Key Vault Crypto Service Encryption User`, custom `Key Vault Read By Url (<vault>)`. contributor: `Key Vault Secrets Officer`, `Key Vault Certificates Officer`. The identity running `pulumi up`, directly: `Key Vault Crypto Officer` | vault | `groupMembers.contributor`, `groupMembers.readOnly`; the shared default identity joins readOnly | none | before v1.6.0; deployer grant and readOnly-only joins in v1.7.0 |
| [Logs](logs/Logs.md) | `ROL <STACK> <NAME>-LOGS READONLY`, only when a workspace is created | none | `Log Analytics Reader` | workspace and App Insights | `groupMembers.readOnly` | none | before v1.6.0 |
| [AzKubernetes](aks/AzKubernetes.md) | `ROL <STACK> <NAME>-AKS-ADMIN`, `ROL <STACK> <NAME>-AKS CONTRIBUTOR`, `ROL <STACK> <NAME>-AKS READONLY` | admin → contributor → readOnly | admin: Kubernetes cluster-admin (`aadProfile.adminGroupObjectIDs`, only when env `groupRoles` is passed). contributor: `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Writer`. readOnly: `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Reader`. System identity: `Contributor`. App registration: `Reader`. Automatic cluster identity: `Network Contributor`. Kubelet identity (`attachToAcr`): `Container Registry Repository Reader` | cluster; system identity on the resource group and node resource group; app registration on the resource group; cluster identity on the VNet; kubelet on the registry | `groupMembers.admin`, `.contributor`, `.readOnly` | none | before v1.6.0 |
| [ServiceBus](services/ServiceBus.md) | `ROL <STACK> <NAME>-SB CONTRIBUTOR`, `ROL <STACK> <NAME>-SB READONLY`, always | contributor → readOnly | readOnly: `Reader`. contributor: `Azure Service Bus Data Sender`, `Azure Service Bus Data Receiver` | namespace | `groupMembers.contributor`, `groupMembers.readOnly`; the shared default identity joins neither | none | v1.7.0 |
| [AzSql](database/AzSql.md) | `ROL <STACK> <NAME>-SQL-ADMIN` (`<NAME>-ADMIN` when the name contains `sql`) | none | the server's Entra administrator; Entra-only auth unless `administrators.azureAdOnlyAuthentication: false` | server | `groupMembers.admin` | none | before v1.6.0 |
| [Postgres](database/Postgres.md) | `ROL <STACK> <NAME>-POSTGRES-ADMIN` (`<NAME>-ADMIN` when the name contains `postgres`), only with `enableAzureADAdmin` | none | the server's Entra administrator | server | `groupMembers.admin` | none | before v1.6.0 |
| [MySql](database/MySql.md) | `ROL <STACK> <NAME>-MYSQL-ADMIN` (`<NAME>-ADMIN` when the name contains `mysql`), only with `enableAzureADAdmin` | none | the server's Entra administrator | server | `groupMembers.admin` | none | before v1.6.0 |
| [ManagedRedis](database/ManagedRedis.md) | none (Redis takes no Entra groups) | — | Redis `default` access policy (full data access) for each admin and app identity | the cluster's database | `groupMembers.admin` (users or service principals); `additionalUserAssignedIds` | none | v1.6.0; admins in v1.7.1 |
| [Redis](database/Redis.md) (deprecated) | none | — | Redis access policy: `Data Contributor` for the default identity, each extra identity's own policy | cache | `additionalUserAssignedIds` | none | before v1.6.0 |
| [VirtualMachine](vm/VirtualMachine.md) | `ROL <STACK> <NAME> JIT`, only with `jitAccess` | none | `Desktop Virtualization Power On Off Contributor` (VM), `Reader` (VM, NIC, `jitAccess.bastionId`), `Virtual Machine Administrator Login` (VM, with `jitAccess.entraLogin`) | VM, NIC, Bastion | `jitAccess.members`, `jitAccess.owners` | none | before v1.6.0 |
| [AppRegistration](azAd/AppRegistration.md) | `ROL <STACK> <NAME>-<ROLE VALUE>`, one per enabled app role that allows `User` | none; the service principal joins `memberof` | the app role on the app's service principal; the service principal's `roleAssignments` | the app; each assignment's `scope` | `appRoles[].members` (users or service principals); `memberof` | none | before v1.6.0 |
| [AzSRERoles](azAd/AzSRERoles.md) | `ROL INFRA AZ-SRE-READER`, `-NONPROD-OPERATOR`, `-PROD-OPERATOR`, `-PLATFORM-ADMIN`, `ROL INFRA SEC-AUDIT-READER`, and `ROL INFRA AS CODE AZ-DEVELOPER` only with `infraAsCodeDeveloper`; role-assignable | none | Entra directory roles and Azure roles; the developer group's custom key-read role ([SRE and MDM groups](#sre-and-mdm-groups-rol-infra)) | directory; subscriptions | per group | groups 3 and 4 with `enablePIM`; group 4 needs approval by default | v1.7.2; PIM settings configurable in v1.7.3 |
| [MDMRoles](azAd/MDMRoles.md) | `ROL INFRA MDM-HELPDESK`, `-ENGINEER`, `-ADMIN`; role-assignable | none | Entra directory roles and Intune roles ([SRE and MDM groups](#sre-and-mdm-groups-rol-infra)) | directory; Intune scope groups | per group | groups 6 and 7 with `enablePIM`; group 7 needs approval by default | v1.7.2; PIM settings configurable in v1.7.3 |
| [InfraRoles](azAd/InfraRoles.md) | the groups of AzSRERoles and MDMRoles | none | as those two | as those two | `sre.*`, `mdm.*` | as those two; shared `enablePIM`, `approvers`, `pim` | v1.7.2 |
| [InfraPulumiDeployer](azAd/InfraPulumiDeployer.md) | none: one service principal | — | `Owner` (Azure option); Microsoft Graph application permissions (Entra, Intune and access review options; declared, admin consent by hand) | the stack's subscription and `subscriptionIds` | — | none | v1.7.4; Entra option in v1.7.6; access review option unreleased (on `dev`) |
| [SignalR](app/SignalR.md) | none | — | `SignalR App Server` to the shared default identity it is given | that SignalR | `defaultUAssignedId` | none | v1.7.0 |
| [Apim](apim/Apim.md) | none | — | each `permissions[].roleNames` entry to the APIM identity | each `permissions[].resource` | `permissions` | none | before v1.6.0 |
| [RoleAssignment](azAd/RoleAssignment.md) | none | — | any Azure role, by name | `scope` | `principalId` | none | before v1.6.0 |
| [AppCert](app/AppCert.md) | none | — | none: the `Microsoft.Azure.CertificateRegistration` service principal joins the vault contributor group | vault | — | none | before v1.6.0 |
| [AzCdn](vnet/AzCdn.md) (deprecated), [StorageAccount](storage/StorageAccount.md), [DiskEncryptionSet](vm/DiskEncryptionSet.md), [Automation](services/Automation.md), [ResourceBuilder](ResourceBuilder.md) identities | none | the identity → the vault readOnly group ([Who joins a Key Vault's groups](#who-joins-a-key-vaults-groups)); the Automation identity also joins an env group | none directly | vault | — | none | before v1.6.0; vault joins changed in v1.7.0 |

## Roles and the components that grant them

| Role | Kind | Granted by (to) |
|---|---|---|
| `Owner` | Azure | AzSRERoles (`AZ-SRE-PLATFORM-ADMIN`, every subscription); InfraPulumiDeployer (the deployer, its subscriptions; `enableAzureDeployment`) |
| `Contributor` | Azure | AzSRERoles (`AZ-SRE-NONPROD-OPERATOR`, `AZ-SRE-PROD-OPERATOR`); AzKubernetes (system identity, resource group and node resource group) |
| `Network Contributor` | Azure | AzKubernetes (Automatic cluster identity, the VNet) |
| `Container Registry Repository Reader` | Azure | AzKubernetes (kubelet identity, the `attachToAcr` registry); RsGroup (`containerRegistry` readOnly list) |
| `Reader` | Azure | AzSRERoles (`AZ-SRE-READER`, `SEC-AUDIT-READER`, `AS CODE AZ-DEVELOPER`); ServiceBus (`-SB READONLY`); VirtualMachine (`JIT`); AzKubernetes (its app registration, resource group) |
| `Azure Kubernetes Service Cluster User Role` | Azure | AzKubernetes (`-AKS CONTRIBUTOR`, `-AKS READONLY`); AzSRERoles (`AZ-SRE-READER`, `AS CODE AZ-DEVELOPER`) |
| `Azure Kubernetes Service RBAC Reader` | Azure | AzKubernetes (`-AKS READONLY`); AzSRERoles (`AZ-SRE-READER`, `AS CODE AZ-DEVELOPER`) |
| `Azure Kubernetes Service RBAC Writer` | Azure | AzKubernetes (`-AKS CONTRIBUTOR`) |
| `Azure Kubernetes Service RBAC Cluster Admin` | Azure | AzSRERoles (`AZ-SRE-NONPROD-OPERATOR`, `AZ-SRE-PROD-OPERATOR`) |
| Kubernetes cluster-admin (in-cluster) | Kubernetes | AzKubernetes (`-AKS-ADMIN`) |
| `Key Vault Secrets Officer` | Azure | KeyVault (`-KV CONTRIBUTOR`); AzSRERoles (`AZ-SRE-NONPROD-OPERATOR`, `AZ-SRE-PROD-OPERATOR`) |
| `Key Vault Certificates Officer` | Azure | KeyVault (`-KV CONTRIBUTOR`) |
| `Key Vault Secrets User` | Azure | AzSRERoles (`AS CODE AZ-DEVELOPER`, non-prod subscriptions) |
| `Key Vault Crypto Service Encryption User` | Azure | KeyVault (`-KV READONLY`) |
| `Key Vault Read By Url (<vault>)` | Azure, custom | KeyVault (`-KV READONLY`) |
| `Infra As Code Key Reader (<subscription id>)` | Azure, custom | AzSRERoles (`AS CODE AZ-DEVELOPER`, non-prod subscriptions; lists the keys of Redis, Managed Redis, App Configuration, SignalR, Storage, Service Bus and AI Search) |
| `Key Vault Crypto Officer` | Azure | KeyVault (the identity running `pulumi up`, on a vault its own stack creates) |
| `Log Analytics Reader` | Azure | Logs (`-LOGS READONLY`) |
| `Azure Service Bus Data Sender`, `Azure Service Bus Data Receiver` | Azure | ServiceBus (`-SB CONTRIBUTOR`) |
| `SignalR App Server` | Azure | SignalR (the shared default identity) |
| `Desktop Virtualization Power On Off Contributor`, `Virtual Machine Administrator Login` | Azure | VirtualMachine (`JIT`) |
| Every role in an `rsRoleDefinitions` entry with resource-group scope (`iotHub`, `storage`, `containerRegistry`, `appConfig`, `signalR`, `redis`, `virtualMachine`, `search`, `apim`) | Azure | RsGroup (the env pair), for the lists in its `roleAssignments`; see [Env role map](#env-role-map-rsroledefinitions) |
| Any role you name | Azure | RoleAssignment; AppRegistration (`roleAssignments`, its service principal); Apim (`permissions`, its identity) |
| Entra server administrator | Database | AzSql, Postgres, MySql (their `-ADMIN` group) |
| Redis `default` access policy | Redis | ManagedRedis (admins and app identities) |
| Redis `Data Owner`, `Data Contributor`, `Data Reader` access policies | Redis | Redis (default identity and extra identities) |
| App role `<value>` | Entra app | AppRegistration (`<NAME>-<ROLE VALUE>` groups) |
| Security Reader | Entra | AzSRERoles (`AZ-SRE-READER`); MDMRoles (`MDM-ENGINEER`, `MDM-ADMIN`) |
| Security Operator | Entra | AzSRERoles (`AZ-SRE-PROD-OPERATOR`) |
| Security Administrator | Entra | AzSRERoles (`AZ-SRE-PLATFORM-ADMIN`) |
| Global Reader | Entra | AzSRERoles (`SEC-AUDIT-READER`) |
| Helpdesk Administrator | Entra | MDMRoles (`MDM-HELPDESK`) |
| Authentication Administrator | Entra | MDMRoles (`MDM-HELPDESK`, `MDM-ENGINEER`, `MDM-ADMIN`) |
| Cloud Device Administrator | Entra | MDMRoles (`MDM-ENGINEER`, `MDM-ADMIN`) |
| Intune Administrator, User Administrator | Entra | MDMRoles (`MDM-ADMIN`) |
| `custom-mdm-help-desk-operator` | Intune, custom | MDMRoles (`MDM-HELPDESK`, `MDM-ENGINEER`; `supportScopeGroups`) |
| Policy and Profile Manager, Application Manager, Endpoint Security Manager | Intune | MDMRoles (`MDM-ENGINEER`; `managedScopeGroups`) |
| Microsoft Graph application permissions | Graph | InfraPulumiDeployer (the deployer; `enableEntraDeployment`, `enableIntuneDeployment`, `enableAccessReviewDeployment`; declared only) |

## Env role map (`rsRoleDefinitions`)

The env `groupRoles` (`contributor`, `readOnly`) are made once per stack, as a `groupRoles` entry of `EntraIDResources` (or the deprecated `ResourceBuilder.groupRolesCreate`), and passed to components. They are the shared roles for components that have **no** groups of their own. `RsGroup` grants them the lists in `rsRoleDefinitions` (`src/azAd/helpers/rsRoleDefinition.ts`) at resource-group scope, but only the lists passed in its `roleAssignments`. A resource group given no list grants nothing (the `rsGroup` list is empty on purpose, so env readOnly cannot query every Log Analytics workspace).

Every entry states in `allowResourceGroupScope` whether a resource group may grant it. An entry whose component has its own groups (`aks`, `keyVault`, `logs`, `serviceBus`) is refused: `RsGroup` fails the preview with an error that names the entry and says its component grants it through its own groups. The entry is refused in every form (the entry itself, `getReadOnly()`, `getContributor()`). A hand-built `{ readOnly: [...], contributor: [...] }` list is granted as given.

| Entry | readOnly | contributor | Resource-group scope |
|---|---|---|---|
| `rsGroup` | none | none | yes |
| `aks` | `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Reader` | `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Writer` | **no** (AzKubernetes groups) |
| `iotHub` | `IoT Hub Data Reader` | `IoT Hub Data Contributor` | yes |
| `keyVault` | `Key Vault Crypto Service Encryption User` | `Key Vault Secrets Officer`, `Key Vault Certificates Officer` | **no** (KeyVault groups) |
| `storage` | `Storage Blob Data Reader`, `Storage Queue Data Reader`, `Storage Table Data Reader`, `Storage File Data SMB Share Reader` | `Storage Blob Data Contributor`, `Storage Queue Data Contributor`, `Storage Table Data Contributor`, `Storage File Data SMB Share Contributor` | yes |
| `containerRegistry` | `Container Registry Repository Reader` | `Container Registry Repository Writer` | yes |
| `appConfig` | `App Configuration Data Reader` | `App Configuration Data Owner` | yes |
| `serviceBus` | `Reader` | `Azure Service Bus Data Sender`, `Azure Service Bus Data Receiver` | **no** (ServiceBus groups) |
| `signalR` | `SignalR REST API Reader` | `SignalR REST API Owner` | yes |
| `redis` | none | `Redis Cache Contributor` | yes |
| `virtualMachine` | none | `Virtual Machine User Login` | yes |
| `logs` | `Log Analytics Reader` | none | **no** (Logs group) |
| `search` | `Search Index Data Reader` | `Search Index Data Contributor` | yes |
| `apim` | `API Management Service Reader Role` | none | yes |

`SignalR App Server` is in no list: the `SignalR` component grants it to the shared default identity it is given (`defaultUAssignedId`), on that SignalR only. With no default identity nobody gets it; grant it yourself to any other app identity.


## Group descriptions

Every readOnly and contributor group the package creates in pairs says what it grants and who belongs in it. An upgrade changes the description in place: each group keeps its name, object ID and members.

| Group | Description |
|---|---|
| Env readOnly | `Shared read access for stack <stack>. Gets the readOnly roles that resource groups grant, for components without their own groups.` |
| Env contributor | `Shared write access for stack <stack>. Gets the contributor roles that resource groups grant. Member of the env readOnly group.` |
| Key Vault readOnly | `Component identities only, no people. Reads secrets and certificates of vault <name> by URL, and uses its keys to encrypt.` |
| Key Vault contributor | `People, under PIM. Manages and lists secrets and certificates of vault <name>. Member of the vault readOnly group.` |
| AKS readOnly | `Read-only access to cluster <name>: views Kubernetes objects.` |
| AKS contributor | `Write access to cluster <name>: changes core Kubernetes objects and secrets. Member of the cluster readOnly group.` |
| Service Bus readOnly | `Read-only view of Service Bus namespace <name>: queues, topics, subscriptions and message counts. Cannot read messages.` |
| Service Bus contributor | `People, under PIM. Sends, receives and peeks messages of Service Bus namespace <name>, dead-letter queues included. Member of the namespace readOnly group.` |
| A pair a caller creates (`GroupRole`, `EntraIDResources`) | the caller's `readOnly.description` / `contributor.description`, else `<tier> group of <name>.` |


## SRE and MDM groups (`ROL INFRA`)

`AzSRERoles`, `MDMRoles` and `InfraRoles` (which creates both from one set of inputs) are in the `azAd` module (`@drunk-pulumi/azure-components/azAd`). They create 8 fixed, role-assignable groups for the SRE, MDM and audit teams, plus the optional developer group (below), with their Entra, Azure and Intune roles and, with `enablePIM: true`, their PIM policies. These groups are not linked to the env roles. Setup, the deploying identity's permissions and the manual steps: [Entra ID Groups for SRE and MDM Teams](azAd/SRE-MDM-Access-Guide.md).

| # | Group | Made by | Description |
|---|---|---|---|
| 1 | `ROL INFRA AZ-SRE-READER` | `AzSRERoles` | Read-only access to both Azure subscriptions (Production and Non-Prod), including AKS and Defender. Standing membership for SRE engineers. |
| 2 | `ROL INFRA AZ-SRE-NONPROD-OPERATOR` | `AzSRERoles` | Operate the Non-Prod subscription (Dev and Sandbox): change Azure resources, administer AKS clusters and manage Key Vault secrets. Standing membership for SRE engineers. |
| 3 | `ROL INFRA AZ-SRE-PROD-OPERATOR` | `AzSRERoles` | Change and fix the Production subscription: Azure resources, AKS clusters, Key Vault secrets and Defender alerts. Eligible through PIM, 4-hour activation with a ticket. |
| 4 | `ROL INFRA AZ-SRE-PLATFORM-ADMIN` | `AzSRERoles` | Owner of every Azure subscription and Security Administrator in Entra ID, including granting access. Eligible through PIM, 2-hour activation with a ticket and approval. 2 members at most. |
| 5 | `ROL INFRA MDM-HELPDESK` | `MDMRoles` | Everyday device and user support: sync, reboot and lock devices in Intune (no wipe, retire, delete or reset), and manage users and passwords. Standing membership for helpdesk technicians. |
| 6 | `ROL INFRA MDM-ENGINEER` | `MDMRoles` | Manage Intune policies, profiles, apps and endpoint security, Entra ID devices and user MFA resets. Eligible through PIM, 8-hour activation. |
| 7 | `ROL INFRA MDM-ADMIN` | `MDMRoles` | Tenant-wide Intune administration, including wipe and retire, plus Entra ID device, user and authentication administration. Eligible through PIM, 2-hour activation with a ticket and approval. 2 members at most. |
| 8 | `ROL INFRA SEC-AUDIT-READER` | `AzSRERoles` | Read-only access to Entra ID, Intune, Defender and every Azure subscription for auditors. Active membership with an end date. |
| developer (optional) | `ROL INFRA AS CODE AZ-DEVELOPER` | `AzSRERoles` | Preview infrastructure-as-code changes on the Non-Prod subscription: read Azure resources, AKS and Key Vault secrets, and list the keys a preview reads. No change rights, nothing on Production. Standing membership for developers. Created only with `sre.infraAsCodeDeveloper`. |

Entra roles are active, at directory scope. Azure roles are granted at subscription scope, on the subscriptions in `sre.subscriptions` split by `isPrd`.

| # | Entra roles | Intune roles (scope) | Non-Prod subscriptions | Production subscriptions | Members |
|---|---|---|---|---|---|
| 1 | Security Reader | none | Read set | Read set | `sre.reader.members` |
| 2 | none | none | Operate set | none | `sre.nonProdOperator.members` |
| 3 | Security Operator | none | none | Operate set | `sre.prodOperator.eligibleMembers` (PIM only) |
| 4 | Security Administrator | none | Owner | Owner | `sre.platformAdmin.eligibleMembers` (PIM only) |
| 5 | Helpdesk Administrator, Authentication Administrator | `custom-mdm-help-desk-operator` (`supportScopeGroups`) | none | none | `mdm.helpdesk.members` |
| 6 | Cloud Device Administrator, Authentication Administrator, Security Reader | `custom-mdm-help-desk-operator` (`supportScopeGroups`); Policy and Profile Manager, Application Manager, Endpoint Security Manager (`managedScopeGroups`) | none | none | `mdm.engineer.eligibleMembers` (PIM only) |
| 7 | Intune Administrator, Cloud Device Administrator, Security Reader, User Administrator, Authentication Administrator | none | none | none | `mdm.admin.eligibleMembers` (PIM only) |
| 8 | Global Reader | none | Reader | Reader | none: add auditors by hand |
| developer | none | none | Developer set | none | `sre.infraAsCodeDeveloper.members` |

- **Read set:** Reader, Azure Kubernetes Service Cluster User Role, Azure Kubernetes Service RBAC Reader.
- **Operate set:** Contributor, Azure Kubernetes Service RBAC Cluster Admin, Key Vault Secrets Officer.
- **Developer set:** Reader, the custom key-read role `Infra As Code Key Reader (<first non-prod subscription id>)`, Key Vault Secrets User, Azure Kubernetes Service Cluster User Role, Azure Kubernetes Service RBAC Reader. With no non-prod subscription, the group gets no Azure role and the custom role is not created. The custom role's actions: [AzSRERoles](azAd/AzSRERoles.md).
- `custom-mdm-help-desk-operator` is the built-in Help Desk Operator Intune role without remote wipe, retire, Clean PC, device delete or managed app wipe.
- **PIM settings are configurable.** With `enablePIM: true`, groups 3, 4, 6 and 7 get PIM. The activation times, ticket and approval in the descriptions above are the built-in member settings. Each setting can be changed for all four groups with the component-wide `pim`, or for one group with that group's own `pim`; the group's own wins, then the component-wide setting, then the built-in one, then the [AzRole](azAd/AzRole.md) default. The owner role has no built-in settings. The group descriptions stay the same when you change the settings.
- **Approvers.** Groups 4 and 7 require approval by default. A group that requires approval takes its own `approvers`, else the global `approvers`; with neither, the deploy stops before anything is created.
- **Where to deploy them.** The standalone components, or the `infraRoles` entry of [EntraIDResources](EntraIDResources.md). Use one, once per tenant: the names are fixed.


## Managed Redis admins

`ManagedRedis` creates no Entra group: Redis does not support Entra groups. List admins in `groupMembers.admin` (`types.GroupMembersArgs<'admin'>`) as object IDs of Entra users or service principals. Each becomes its own Redis user on the cache with the `default` access policy (full data access), next to the shared default identity and `additionalUserAssignedIds`. A group object ID grants nothing. An admin taken off the list loses access on the next deploy; the other admins and the app identities keep their Redis users unchanged. An object ID listed twice, among the admins or equal to an app identity's principal ID (compared without case), fails the deploy with an error naming it. Pass object IDs as plain strings: an ID only known at deploy time is named by its list position.


## Who joins a Key Vault's groups

Components reach a vault only through its readOnly group (`addMemberToVaultRole`); no component identity gets a direct key role, and the vault's roles are never granted at resource-group level. A vault the package did not create (it has no groups) gets no grant and no membership. A vault another stack created works the same way: components join its groups when it has them.

| Joiner | Vault group | Why |
|---|---|---|
| `ResourceBuilder` default user-assigned identity | readOnly, unless `defaultUAssignedIdCreate.joinVaultReadOnly: false` (then none). `memberof` picks only its env group. | Apps read vault secrets with it; components encrypt with it. |
| StorageAccount, AzSql, DiskEncryptionSet identity | readOnly, only when no shared default identity is given (the component then turns its own identity on). Given the default identity, it encrypts with that and adds nobody. | Unwraps its CMK / TDE key. |
| Postgres, MySql own identity (created whenever no default identity is given, with or without CMK) | readOnly | Unwraps the CMK key. Azure accepts only a user-assigned identity here. |
| Automation identity (CMK, no default identity) | readOnly | Unwraps the CMK key. |
| AzCdn identity (`enableResourceIdentity`) | readOnly | Reads its custom-domain certificates. |
| AKS Key Vault secrets provider identity (`features.enableAzureKeyVault`) | readOnly | The CSI driver reads secrets. |
| AppCert: the `Microsoft.Azure.CertificateRegistration` service principal | contributor | Writes the App Service certificate into the vault. |

With `joinVaultReadOnly: false`, nothing gives the shared default identity key access: a component that encrypts with it adds nobody to the vault group, so grant the identity access by hand.


## The identity Pulumi deploys with

[InfraPulumiDeployer](azAd/InfraPulumiDeployer.md) creates the app registration and service principal a pipeline signs in as. It can also be a `pulumiDeployers` entry of [EntraIDResources](EntraIDResources.md).

| Access | When |
|---|---|
| `Owner` on the stack's subscription and each of `subscriptionIds` | `enableAzureDeployment` (default `true`) |
| Microsoft Graph application permissions for groups, app registrations, directory roles and PIM for Groups | `enableEntraDeployment` (default: the value of `enableAzureDeployment`) |
| Microsoft Graph application permissions for Intune configuration, devices and Intune RBAC | `enableIntuneDeployment` (default `false`); `MDMRoles` and `InfraRoles` need it |
| Microsoft Graph application permission `AccessReview.ReadWrite.All`, to create, change and delete access reviews | `enableAccessReviewDeployment` (default `false`); [AccessReview](azAd/AccessReview.md) needs it |
| `Key Vault Crypto Officer` on a vault | granted by [KeyVault](vault/KeyVault.md) to whichever identity runs `pulumi up`, only on a vault its own stack creates |
| Secret write access in a vault | only through the vault's contributor group: add the deployer to `groupMembers.contributor` |

- `enableAzureDeployment` grants `Owner` only, no Graph permission. With none of the Entra, Intune and access review options on, the deployer declares no API permission. A deployer with only the access review option on builds and declares only `AccessReview.ReadWrite.All`.
- The Graph permissions are only declared. A Global Administrator grants admin consent after the first deploy and again whenever the permissions change. Turning an option off removes its permissions from the declared list only: consent already granted stays active until a Global Administrator revokes it by hand.
- The deployer signs in with federated credentials; a client secret exists only with `enableClientSecret: true`. Anyone who can change its federated credentials can act as the deployer, so keep that to break-glass owners.
- On one `EntraIDResources`, a `pulumiDeployers` key must differ from every `appRegistrations` key. Both store their ids in the same vault under that key (`<key>-client-id`, `<key>-principal-id`), so the same key makes them collide. The code does not check this.
- The full list of Graph permissions is on the [InfraPulumiDeployer](azAd/InfraPulumiDeployer.md) page. What a person running the deploy needs instead is in [the SRE and MDM guide](azAd/SRE-MDM-Access-Guide.md#the-deploying-identity).

### Which options a stack needs

Many Azure components create Entra groups, so a deployer with only the Azure option cannot deploy them. [Apim](apim/Apim.md) needs the Entra option as well, unless `disableSignIn` is set, because it creates an app registration for sign-in.

| Stack contains | Azure | Entra | Intune | Access review |
|---|---|---|---|---|
| Azure resources with no Entra groups or app registrations | Yes | No | No | No |
| KeyVault, ServiceBus, AzKubernetes, AzSql, or Logs with a workspace | Yes | Yes | No | No |
| Postgres or MySql with `enableAzureADAdmin`, or VirtualMachine with `jitAccess` | Yes | Yes | No | No |
| Any component that joins an existing vault or env group | Yes | Yes | No | No |
| EntraIDResources with only groups and app registrations | No | Yes | No | No |
| AzSRERoles | Yes | Yes | No | No |
| MDMRoles | No | Yes | Yes | No |
| InfraRoles with `sre` and `mdm` | Yes | Yes | Yes | No |
| InfraRoles with only `sre` | Yes | Yes | No | No |
| InfraRoles with only `mdm` | No | Yes | Yes | No |
| AccessReview, on groups another stack creates | No | No | No | Yes |

An `EntraIDResources` stack that also creates a deployer with `Owner`, or sets `roleAssignments` on an app, needs the Azure option too. A stack that creates the reviewed groups and their `AccessReview` needs the options for both.

### Upgrading to the Entra option (v1.7.6)

Upgrading without setting `enableEntraDeployment` changes no resource: the Entra option follows the Azure option, which declared the same 8 permissions before.

| Inputs in use today | Entra option resolves to | Change on upgrade |
|---|---|---|
| none | on | none |
| `enableIntuneDeployment: true` | on | none |
| `enableAzureDeployment: false`, `enableIntuneDeployment: true` | off | none |

### Splitting an existing deployer

1. Create the new deployers, each with its own federated credential.
2. Have a Global Administrator grant consent to the Entra and Intune deployers.
3. Move each stack to the deployer that matches its contents ([Which options a stack needs](#which-options-a-stack-needs)). The stack that defines the deployers belongs to the Entra deployer, or to a person, and also needs `Owner` wherever it assigns roles.
4. Set `enableEntraDeployment: false` on the original deployer.
5. Revoke its old Graph consent by hand in Entra ID.

> ⚠️ **Step 5 is required.** Turning the option off only removes the permissions from the app registration's declared list. Consent that was already granted stays active until someone revokes it.

```typescript
import { EntraIDResources } from '@drunk-pulumi/azure-components';

new EntraIDResources('identity', {
  pulumiDeployers: {
    'azure-deployer': { enableEntraDeployment: false },
    'entra-deployer': { enableAzureDeployment: false, enableEntraDeployment: true },
    'intune-deployer': { enableAzureDeployment: false, enableIntuneDeployment: true },
  },
});
```

The example leaves out `federatedCredentials`, which each deployer needs. An `intune-deployer` set up this way suits Intune policies but not MDMRoles, which also needs the Entra option.

## Upgrading to the least-privilege role map (v1.7.0, MINOR)

The least-privilege role map is a breaking change. Check each point before you upgrade:

- **Refused entries.** A resource group given the `aks`, `keyVault`, `logs` or `serviceBus` entry now fails the preview. Remove it from `roleAssignments`: those components grant the roles through their own groups.
- **Removed roles.** These roles left the map and are removed from live stacks on the next `pulumi up`. Grant any you still need yourself:
  - `keyVault` contributor: `Key Vault Crypto Officer`. People in the vault contributor group can no longer create or delete keys.
  - `storage` contributor: `Storage Account Backup Contributor`, `Storage Account Contributor`, `Storage File Data Privileged Reader`, `Storage File Data SMB Share Elevated Contributor`, `Storage Queue Data Message Processor`, `Storage Queue Data Message Sender`.
  - `containerRegistry`: `AcrPull` (readOnly); `AcrPush`, `Container Registry Repository Contributor`, `Container Registry Data Importer and Data Reader` (contributor).
  - `signalR` contributor: `SignalR App Server`, replaced by `SignalR REST API Owner`.
  - `virtualMachine`: `Virtual Machine User Login`, `Virtual Machine Local User Login` (readOnly); `Virtual Machine Contributor` (contributor). The contributor list is now `Virtual Machine User Login`.
- **Deployer on another stack's vault.** The identity running `pulumi up` gets `Key Vault Crypto Officer` only on a vault its own stack creates. On a vault another stack created, a person grants it by hand.
- **Default identity at the contributor tier.** A shared default identity with `memberof: 'contributor'` no longer joins the vault contributor group; it joins the vault readOnly group (unless `joinVaultReadOnly: false`).
- **`joinVaultReadOnly: false`.** The shared default identity joins no vault group, and a component that encrypts with it adds nobody. Grant that identity key access by hand.
- **SignalR App Server.** Only the shared default identity given to `SignalR` gets it. Grant it yourself to any other app identity.
- **Own identities of encrypting components.** On new stacks, a storage account, SQL server or disk encryption set given the shared default identity no longer adds its own identity to the vault group. A caller who reads the vault with that identity must grant access by hand.
- **Service Bus data access.** App identities lose Service Bus data access through the env groups. The env groups no longer get any Service Bus role. A person grants `Azure Service Bus Data Sender` or `Azure Service Bus Data Receiver` to each app identity by hand, on the namespace it uses.
- **Service Bus entry.** A resource group given the `serviceBus` entry now fails the preview. Remove it from `roleAssignments`. Each namespace grants the roles through its own `<name>-SB` groups.
- **Service Bus shared access keys.** Connection strings in the vault still work when local auth is on.
- **Memberships left behind.** The upgrade removes no vault group membership. You may remove these by hand: the own identities of storage accounts, SQL servers and disk encryption sets that also use the shared default identity.

