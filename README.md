# Drunk Pulumi Azure Components

A modular, reusable TypeScript library of Pulumi components for rapidly building and managing Azure infrastructure. This project provides high-level abstractions for common Azure resources, enabling you to compose complex cloud environments with minimal boilerplate.

## Features

- **Composable Components:** Build infrastructure using reusable building blocks (e.g., Resource Groups, Key Vaults, VMs, Networking, Storage, Databases, etc.).
- **Opinionated Defaults:** Sensible defaults for security, tagging, and resource configuration.
- **Extensible:** Easily extend or customize components for your organization's needs.
- **Pulumi Native:** Leverages Pulumi's TypeScript SDK for full infrastructure-as-code power.
- **Azure Best Practices:** Implements patterns for identity, encryption, logging, and networking.

## Project Structure

```
src/
  aks/           # Azure Kubernetes Service components
  app/           # App-related Azure resources (App Service, IoT Hub, etc.)
  azAd/          # Azure Active Directory (roles, identities, etc.)
  base/          # Base classes and helpers for components
  common/        # Common utilities and resource helpers
  database/      # Database resources (SQL, MySQL, Postgres, Redis)
  helpers/       # Utility functions and configuration helpers
  logs/          # Logging and monitoring components
  services/      # Azure services (Automation, Search, Service Bus)
  storage/       # Storage account components
  vault/         # Key Vault and encryption helpers
  vm/            # Virtual machine and disk encryption components
  vnet/          # Networking (VNet, Firewall, CDN, etc.)
  types.ts       # Shared TypeScript types
  EntraIDResources.ts # Entry point: Entra ID groups, group roles, app registrations
  ResourceBuilder.ts  # Entry point: resource group and foundation resources
  AppResources.ts     # Entry point: every other Azure resource
```

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v16+ recommended)
- [Pulumi CLI](https://www.pulumi.com/docs/get-started/install/)
- Azure account with sufficient permissions
- [pnpm](https://pnpm.io/) (or npm/yarn)

### Installation

Clone the repository and install dependencies:

```bash
git clone <repo-url>
cd drunk-pulumi-azure-components
pnpm install
```

### Set Default Config

```
pulumi org set-default YOUR_ORG_NAME

pulumi config set azure-native:tenantId YOUR_AZ_TENANT_ID
pulumi config set azure-native:subscriptionId YOUR_AZ_SUBSCRIPTION_ID
pulumi config set azure-native:location YOUR_AZ_LOCATION
```

### Usage

You can use the components in your own Pulumi project or in the provided `pulumi-test/` directory for examples.

#### The three entry points

The package root exports three components, plus `helpers`, `types` and `rsRoleDefinitions`:

| Component | Use it for |
|-----------|------------|
| `EntraIDResources` | Anything in Entra ID: keyed lists of `groups` (one `ROL` group each), `groupRoles` (contributor/readOnly pairs) and `appRegistrations`; one optional `infraRoles` set (the `InfraRoles` SRE and MDM groups, under their fixed, tenant-wide names); and keyed `pulumiDeployers` (`InfraPulumiDeployer` identities, stored in the component's vault unless they name their own). An app joins this component's groups by key with `memberOfGroups` (`'ops'`, `'env.readOnly'`); unknown keys fail at `pulumi preview`. |
| `ResourceBuilder` | The resource group and its foundation: Key Vault, Log Analytics, default user-assigned identity, disk encryption set, VNet. |
| `AppResources` | Every other Azure resource: storage, Service Bus, Redis, SQL/MySQL/Postgres, APIM, App Service, Container Apps, Container Registry, AKS, VMs, and more. It takes `ResourceBuilder`'s outputs as its base (`...rs.getOutputs()`). |

Every other component is still published, but you import it from its module, e.g.
`import { StorageAccount } from '@drunk-pulumi/azure-components/storage'`.

#### Example: one stack with all three

```typescript
import { AppResources, EntraIDResources, ResourceBuilder, rsRoleDefinitions } from '@drunk-pulumi/azure-components';

const deployerObjectId = '<deployer object id>';
const opsUserObjectId = '<ops user object id>';

// 1. Entra ID first: the env group roles and any extra groups. No vault exists yet.
const entra = new EntraIDResources('my-stack', {
  groupRoles: { env: { contributor: { members: [deployerObjectId] } } },
  groups: { ops: { members: [opsUserObjectId] } },
});

// 2. Foundation: resource group, Key Vault and Log Analytics, granted to the env group roles from step 1.
const rs = new ResourceBuilder('my-stack', {
  groupRoles: entra.groupRoles.env,
  roleAssignments: [rsRoleDefinitions.storage],
  vaultCreate: { groupMembers: { contributor: [deployerObjectId] } },
  logsCreate: {},
});

// 3. App registrations that keep their secrets in the vault from step 2.
//    Groups of another EntraIDResources are joined through `memberof`; `memberOfGroups` only names this one's keys.
const identities = new EntraIDResources('my-stack-apps', {
  vaultInfo: rs.vaultInfo,
  appRegistrations: {
    api: { servicePrincipal: { enable: true }, memberof: [entra.groups.ops] },
  },
});

// 4. Every other Azure resource, in the resource group and vault from step 2.
const apps = new AppResources('my-stack', {
  ...rs.getOutputs(),
  enableEncryption: true,
  storageAccount: {},
  serviceBus: { sku: { name: 'Standard' }, disableLocalAuth: true },
  redis: { sku: { name: 'Basic', family: 'C', capacity: 0 }, disableAccessKeyAuthentication: true },
});

export const outputs = {
  entra: entra.getOutputs(),
  identities: identities.getOutputs(),
  rs: rs.getOutputs(),
  apps: apps.getOutputs(),
};
```

Why two `EntraIDResources`: `ResourceBuilder` needs the group roles before it creates the resource group, and the app registrations need the vault that `ResourceBuilder` creates. Groups go first, apps after.

Notes:

- `ResourceBuilder.groupRolesCreate` and `defaultAppIdentityCreate` still work but are deprecated in favour of `EntraIDResources`. Moving an existing stack's groups or app across recreates them unless you alias the resources.
- `AppResources.vaultCreate` makes a second, app-level vault next to the `ResourceBuilder` one. Use it when the apps' secrets must sit apart from the foundation vault; otherwise pass nothing and the apps use `rs.vaultInfo`.
- `AppResources` passes its shared settings (`network`, `enableEncryption`, `diskEncryptionSet`, identity, roles, vault) to every resource it creates. A slot's own `network` replaces the shared one for that resource (it is not merged). `aks` and `virtualMachine` never get the shared `network`, because theirs have a different shape; give it in their slot.

See `pulumi-test/samples/` for more usage examples.

### Project Scripts

- `pnpm build` – Compile TypeScript sources
- `pnpm test` – Run tests (if available)

### Directory Reference

- **src/**: All core component code
- **pulumi-test/**: Example Pulumi stacks and sample usage
- **Skills/**: GitHub Copilot skills for enhanced developer productivity
- **.devcontainer/**: Development container setup for VS Code

## Component Overview

Entry points (package root): **EntraIDResources**, **ResourceBuilder**, **AppResources**; see [The three entry points](#the-three-entry-points).

Building blocks (import from the module, e.g. `@drunk-pulumi/azure-components/vault`):

- **azAd/**: Azure AD roles, group roles, user-assigned identities, the Pulumi deployer identity (`InfraPulumiDeployer`)
- **vault/**: Key Vaults, encryption keys, secrets
- **vm/**: Virtual machines, disk encryption sets
- **vnet/**: Virtual networks, firewalls, peering, endpoints
- **logs/**: Log analytics and monitoring
- **database/**: SQL, MySQL, Postgres, Redis
- **storage/**: Storage accounts
- **app/**: App Service, IoT Hub, Logic Apps, SignalR
- **services/**: Automation, Search, Service Bus

## Runtime architecture

![Your Pulumi program creates the entry points and the access-group components inside its own process; they reach Azure Resource Manager through the azure-native provider, and Microsoft Graph (Entra ID directory, PIM for Groups, Intune RBAC) through the azuread provider and the @drunk-pulumi/azure-providers dynamic providers.](docs/diagrams/runtime.svg)

The package runs inside your Pulumi program. It crosses two trust boundaries: Azure Resource Manager (resources, Azure RBAC, Key Vault data) and Microsoft Graph (Entra ID groups and directory roles, PIM for Groups, Intune roles). The dynamic providers of `@drunk-pulumi/azure-providers` sign in with `DefaultAzureCredential`; the `azuread` and `azure-native` providers use their own provider configuration.

## Access Groups and Roles

Access is "add someone to an Entra group", not "assign a role by hand". There are two kinds of group.

### Env roles (shared)

The env `groupRoles` (`contributor`, `readOnly`) are made once per stack by `ResourceBuilder` (`groupRolesCreate`) and passed to components. They are the shared roles for components that have **no** groups of their own. `RsGroup` grants them the lists in `rsRoleDefinitions` (`src/azAd/helpers/rsRoleDefinition.ts`) at resource-group scope, but only the lists passed in its `roleAssignments`. A resource group given no list grants nothing (the `rsGroup` list is empty on purpose, so env readOnly cannot query every Log Analytics workspace).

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

### Group descriptions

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

### Dedicated groups

These components create their own groups and grant roles on themselves only. Their groups are **never linked to the env roles**, in either direction: no env group is a member of them, and none of them joins an env group. Set members through each component's `groupMembers` prop (`types.GroupMembersArgs`).

Group names follow `ROL <STACK> <NAME>`, upper case. `→` means "is a member of", so the left group gets everything the right one has.

| Component | Groups | Roles / permissions (scope) | Members |
|---|---|---|---|
| **KeyVault** (`src/vault/KeyVault.ts`) | `<name>-KV CONTRIBUTOR` → `<name>-KV READONLY` | **readOnly** (vault): `Key Vault Crypto Service Encryption User`, plus the custom `Key Vault Read By Url (<vault>)` (`secrets/getSecret/action` only: secrets and certs are read by URL, never listed). For component identities only, no people.<br>**contributor** (vault): `Key Vault Secrets Officer`, `Key Vault Certificates Officer`. For people, under PIM: manages and lists secrets and certificates, never keys.<br>**deployer** (vault, direct): `Key Vault Crypto Officer` to the identity running `pulumi up`, only on a vault its own stack creates. | `groupMembers.contributor` / `.readOnly`. The shared default identity joins readOnly. **The deployer must be in `contributor`** to write `additionalSecrets` or any component's vault secrets. |
| **Logs** (`src/logs/Logs.ts`) | `<name>-LOGS READONLY` (only when a workspace is created) | The `rsRoleDefinitions.logs` readOnly roles, `Log Analytics Reader` (workspace and App Insights). The workspace is in workspace-permission mode, so this group is the only way to query. | `groupMembers.readOnly` |
| **AzKubernetes** (`src/aks/AzKubernetes.ts`) | `<name>-AKS ADMIN` → `<name>-AKS CONTRIBUTOR` → `<name>-AKS READONLY` | **admin**: cluster-admin inside Kubernetes via `aadProfile.adminGroupObjectIDs` (set only when `groupRoles` is passed).<br>**contributor** (cluster): `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Writer` (core objects and secrets, not CRDs or RBAC).<br>**readOnly** (cluster): `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Reader`. | `groupMembers.admin` / `.contributor` / `.readOnly` |
| **ServiceBus** (`src/services/ServiceBus.ts`) | `<name>-SB CONTRIBUTOR` → `<name>-SB READONLY`, always | The `rsRoleDefinitions.serviceBus` roles.<br>**readOnly** (namespace): `Reader`. Sees queues, topics, subscriptions and message counts; no message access.<br>**contributor** (namespace): `Azure Service Bus Data Sender`, `Azure Service Bus Data Receiver`. For people, under PIM: sends, receives and peeks messages, dead-letter queues included. Both groups are in the outputs (`groupRoles`) for PIM setup. | `groupMembers.contributor` / `.readOnly`. The shared default identity joins neither group. |
| **AzSql** (`src/database/AzSql.ts`) | `<name>-SQL-ADMIN` (`<name>-ADMIN` when the name has `sql`) | The server's Entra administrator (`administrators`), with Entra-only auth unless `administrators.azureAdOnlyAuthentication: false`. | `groupMembers.admin` |
| **Postgres** (`src/database/Postgres.ts`) | `<name>-POSTGRES-ADMIN` (`<name>-ADMIN` when the name has `postgres`), only when `enableAzureADAdmin` | The server's Microsoft Entra administrator. | `groupMembers.admin` |
| **MySql** (`src/database/MySql.ts`) | `<name>-MYSQL-ADMIN` (`<name>-ADMIN` when the name has `mysql`), only when `enableAzureADAdmin` | The server's Azure AD administrator. | `groupMembers.admin` |
| **AppRegistration** (`src/azAd/AppRegistration.ts`) | `<app>-<role value>`, one per enabled app role that allows `User` | Assigned to its app role on the app's service principal. Declaring any app role forces `appRoleAssignmentRequired: true`, so only assigned principals can sign in. | `appRoles[].members` (users or service principals: nested groups are ignored by Entra ID) |
| **VirtualMachine** (`src/vm/VirtualMachine.ts`) | `<name> JIT`, only when `jitAccess` is set | `Desktop Virtualization Power On Off Contributor` (VM), `Reader` (VM, NIC, and `jitAccess.bastionId`), and `Virtual Machine Administrator Login` (VM) when `jitAccess.entraLogin`. | `jitAccess.members` / `jitAccess.owners` |

### SRE and MDM groups (`ROL INFRA`)

`AzSRERoles`, `MDMRoles` and `InfraRoles` (which creates both from one set of inputs) are in the `azAd` module (`@drunk-pulumi/azure-components/azAd`). They create 8 fixed, role-assignable groups for the SRE, MDM and audit teams, with their Entra, Azure and Intune roles and, with `enablePIM: true`, their PIM policies. These groups are not linked to the env roles. Setup, the deploying identity's permissions and the manual steps: [Entra ID Groups for SRE and MDM Teams](docs/azAd/SRE-MDM-Access-Guide.md).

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

- **Read set:** Reader, Azure Kubernetes Service Cluster User Role, Azure Kubernetes Service RBAC Reader.
- **Operate set:** Contributor, Azure Kubernetes Service RBAC Cluster Admin, Key Vault Secrets Officer.
- `custom-mdm-help-desk-operator` is the built-in Help Desk Operator Intune role without remote wipe, retire, Clean PC, device delete or managed app wipe.
- With `enablePIM: true`, groups 4 and 7 need approvers (their own or the global `approvers`); without them the deploy stops before anything is created.

### Managed Redis admins

`ManagedRedis` creates no Entra group: Redis does not support Entra groups. List admins in `groupMembers.admin` (`types.GroupMembersArgs<'admin'>`) as object IDs of Entra users or service principals. Each becomes its own Redis user on the cache with the `default` access policy (full data access), next to the shared default identity and `additionalUserAssignedIds`. A group object ID grants nothing. An admin taken off the list loses access on the next deploy; the other admins and the app identities keep their Redis users unchanged. An object ID listed twice, among the admins or equal to an app identity's principal ID (compared without case), fails the deploy with an error naming it. Pass object IDs as plain strings: an ID only known at deploy time is named by its list position.

### Who joins a Key Vault's groups

Components reach a vault only through its readOnly group (`addMemberToVaultRole`); no component identity gets a direct key role, and the vault's roles are never granted at resource-group level. A vault the package did not create (it has no groups) gets no grant and no membership. A vault another stack created works the same way: components join its groups when it has them.

| Joiner | Vault group | Why |
|---|---|---|
| `ResourceBuilder` default user-assigned identity | readOnly, unless `defaultUAssignedIdCreate.joinVaultReadOnly: false` (then none). `memberof` picks only its env group. | Apps read vault secrets with it; components encrypt with it. |
| StorageAccount, AzSql, DiskEncryptionSet identity | readOnly, only when no shared default identity is given (the component then turns its own identity on). Given the default identity, it encrypts with that and adds nobody. | Unwraps its CMK / TDE key. |
| Postgres, MySql CMK identity (no default identity) | readOnly | Unwraps the CMK key. Azure accepts only a user-assigned identity here. |
| Automation identity (CMK, no default identity) | readOnly | Unwraps the CMK key. |
| AzCdn identity (`enableResourceIdentity`) | readOnly | Reads its custom-domain certificates. |
| AKS Key Vault secrets provider identity (`features.enableAzureKeyVault`) | readOnly | The CSI driver reads secrets. |
| AppCert: the `Microsoft.Azure.CertificateRegistration` service principal | contributor | Writes the App Service certificate into the vault. |

With `joinVaultReadOnly: false`, nothing gives the shared default identity key access: a component that encrypts with it adds nobody to the vault group, so grant the identity access by hand.

### Migration (MINOR)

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

## GitHub Copilot Skills

This project includes a comprehensive set of **GitHub Copilot Skills** to help developers work more efficiently with the library. These skills provide context-aware guidance for common tasks and best practices.

### Available Skills

1. **[Component Development](./Skills/component-development.md)** - Creating new Azure infrastructure components
2. **[ResourceBuilder Usage](./Skills/resource-builder.md)** - Composing complex infrastructure with ResourceBuilder
3. **[Testing & Validation](./Skills/testing-validation.md)** - Testing strategies and validation approaches
4. **[Security Best Practices](./Skills/security-practices.md)** - Implementing secure Azure infrastructure
5. **[Troubleshooting & Debugging](./Skills/troubleshooting.md)** - Diagnosing and resolving common issues
6. **[Migration & Refactoring](./Skills/migration-refactoring.md)** - Migrating from other IaC tools and refactoring code

### Using the Skills

Reference skills in GitHub Copilot Chat:

```
@workspace Using the Component Development skill, help me create a new Azure Cognitive Search component
```

Or simply browse the [Skills directory](./Skills/README.md) for detailed guidance on each topic.

## Contributing

1. Fork the repository
2. Create a new branch (`git checkout -b feature/my-feature`)
3. Make your changes
4. Run tests and linting
5. Submit a pull request

## License

MIT License

## Support & Contact

For questions, issues, or feature requests, please open an issue on GitHub or contact the maintainer.
