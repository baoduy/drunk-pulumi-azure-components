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
  EntraIDResources.ts # Entry point: Entra ID groups, group roles, app registrations, infra roles, Pulumi deployers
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

- **azAd/**: Entra ID groups (`AzRole`, `GroupRole`), the SRE and MDM roles, user-assigned identities, the Pulumi deployer identity (`InfraPulumiDeployer`), recurring access reviews of groups (`AccessReview`)
- **vault/**: Key Vaults, encryption keys, secrets
- **vm/**: Virtual machines, disk encryption sets
- **vnet/**: Virtual networks, firewalls, peering, endpoints
- **logs/**: Log analytics and monitoring
- **database/**: SQL, MySQL, Postgres, Redis
- **storage/**: Storage accounts
- **app/**: App Service, IoT Hub, Logic Apps, SignalR
- **services/**: Automation, Search, Service Bus

## Runtime architecture

![Your Pulumi program creates the entry points and the access-group components inside its own process; they reach Azure Resource Manager through the azure-native provider, and Microsoft Graph (Entra ID directory, PIM for Groups, access reviews, Intune RBAC) through the azuread provider and the @drunk-pulumi/azure-providers dynamic providers.](docs/diagrams/runtime.svg)

The package runs inside your Pulumi program. It crosses two trust boundaries: Azure Resource Manager (resources, Azure RBAC, Key Vault data) and Microsoft Graph (Entra ID groups and directory roles, PIM for Groups, access reviews, Intune roles). The dynamic providers of `@drunk-pulumi/azure-providers` sign in with `DefaultAzureCredential`; the `azuread` and `azure-native` providers use their own provider configuration.

## Access Groups and Roles

Access is "add someone to an Entra group", not "assign a role by hand". Every group, its nesting, its roles and scope, its members setting and its PIM settings are in the **[Access and permissions reference](docs/access-and-permissions.md)**, with a reverse table from each role to the components that grant it. Each component has its own page with an example and its role map: [Component pages](docs/index.md).

In short:

- **Groups are `AzRole`s.** Every group the package creates is an [`AzRole`](docs/azAd/AzRole.md): `ROL <STACK> <NAME>`, upper case (`disableStackPrefix: true` drops the stack). An `AzRole` can be role-assignable (`assignableToRole`) and can turn on PIM (`enablePIM`, with `eligibleMembers`, `eligibleOwners` and the `pim` settings). [`GroupRole`](docs/azAd/GroupRole.md) makes a contributor/readOnly pair, contributor nested in readOnly.
- **Env roles (shared).** One `GroupRole` pair per stack, from an `EntraIDResources` `groupRoles` entry, for components with no groups of their own. A resource group grants it only the `rsRoleDefinitions` lists passed in `roleAssignments`. The entries `aks`, `keyVault`, `logs` and `serviceBus` are refused at resource-group scope: those components grant through their own groups.
- **Dedicated groups.** KeyVault, Logs, AzKubernetes, ServiceBus, AzSql, Postgres, MySql, AppRegistration and VirtualMachine create their own groups and grant roles on themselves only. They are never linked to the env roles; set members with each component's `groupMembers`.
- **Infra groups (`ROL INFRA`).** `AzSRERoles`, `MDMRoles` and `InfraRoles` create 8 fixed, role-assignable groups for the SRE, MDM and audit teams; a 9th, `ROL INFRA AS CODE AZ-DEVELOPER`, is optional and lets Pulumi developers preview on non-prod subscriptions without deploy rights. PIM is on with `enablePIM: true`; the activation hours, ticket and approval of each PIM group are configurable through the component-wide `pim` and each group's own `pim`. Deploy them standalone or as the `infraRoles` entry of `EntraIDResources` (below). Setup and manual steps: [Entra ID Groups for SRE and MDM Teams](docs/azAd/SRE-MDM-Access-Guide.md).
- **The deploying identity.** [`InfraPulumiDeployer`](docs/azAd/InfraPulumiDeployer.md), standalone or as a `pulumiDeployers` entry, gets `Owner` on its subscriptions and declares the Graph permissions the components need; `enableAccessReviewDeployment` adds `AccessReview.ReadWrite.All` for `AccessReview`. A `pulumiDeployers` key must differ from every `appRegistrations` key on the same `EntraIDResources`: both store their ids in the same vault under that key, and the code does not check this.

### Infra roles on `EntraIDResources`

```typescript
import { EntraIDResources } from '@drunk-pulumi/azure-components';

const entra = new EntraIDResources('my-stack', {
  infraRoles: {
    enablePIM: true,
    approvers: ['<approver group object id>'],
    sre: {
      subscriptions: [
        { id: '<non-prod subscription id>', isPrd: false },
        { id: '<production subscription id>', isPrd: true },
      ],
    },
    mdm: {
      supportScopeGroups: ['<group of the staff the helpdesk supports>'],
      managedScopeGroups: ['<group of the users and devices MDM manages>'],
    },
  },
});

export const sreReaderGroupId = entra.infraRoles?.sre?.reader.objectId;
```

`infraRoles` takes the same inputs as [`InfraRoles`](docs/azAd/InfraRoles.md): `sre` and `mdm` are each optional, so one team's groups can be created alone. The `ROL INFRA` names are tenant-wide: create one set, either here or with the standalone components.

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
