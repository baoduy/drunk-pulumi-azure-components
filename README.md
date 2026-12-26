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
  ResourceBuilder.ts # Main builder for composing resources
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

#### Example: Creating a Resource Group with Key Vault and Logging

```typescript
import { ResourceBuilder } from '../src/ResourceBuilder';

const builder = new ResourceBuilder('my-stack', {
  groupRoles: { createWithName: 'my-rg-roles' },
  vault: {
    /* vault config */
  },
  logs: {
    /* logs config */
  },
  enableDefaultUAssignId: true,
});

export const outputs = builder.getOutputs();
```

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

- **ResourceBuilder**: Main entry point for composing resources (resource group, roles, vault, logs, disk encryption, etc.)
- **azAd/**: Azure AD roles, group roles, user-assigned identities
- **vault/**: Key Vaults, encryption keys, secrets
- **vm/**: Virtual machines, disk encryption sets
- **vnet/**: Virtual networks, firewalls, peering, endpoints
- **logs/**: Log analytics and monitoring
- **database/**: SQL, MySQL, Postgres, Redis
- **storage/**: Storage accounts
- **app/**: App Service, IoT Hub, Logic Apps, SignalR
- **services/**: Automation, Search, Service Bus

## Access Groups and Roles

Access is "add someone to an Entra group", not "assign a role by hand". There are two kinds of group.

### Env roles (shared)

The env `groupRoles` (`contributor`, `readOnly`) are made once per stack by `ResourceBuilder` (`groupRolesCreate`) and passed to components. They are the shared roles for components that have **no** groups of their own. `RsGroup` grants them the lists in `rsRoleDefinitions` (`src/azAd/helpers/rsRoleDefinition.ts`) at resource-group scope, but only the lists passed in its `roleAssignments`; by default it grants nothing (the `rsGroup` list is empty on purpose, so env readOnly cannot query every Log Analytics workspace).

### Dedicated groups

These components create their own groups and grant roles on themselves only. Their groups are **never linked to the env roles**, in either direction: no env group is a member of them, and none of them joins an env group. Set members through each component's `groupMembers` prop (`types.GroupMembersArgs`), the deployer included.

Group names follow `ROL <STACK> <NAME>`, upper case. `→` means "is a member of", so the left group gets everything the right one has.

| Component | Groups | Roles / permissions (scope) | Members |
|---|---|---|---|
| **KeyVault** (`src/vault/KeyVault.ts`) | `<name>-KV CONTRIBUTOR` → `<name>-KV READONLY` | **readOnly** (vault): `Key Vault Crypto Service Encryption User`, plus the custom `Key Vault Read By Url (<vault>)` (`secrets/getSecret/action` only: secrets and certs are read by URL, never listed).<br>**contributor** (vault): `Key Vault Certificates Officer`, `Key Vault Crypto Officer`, `Key Vault Secrets Officer`. | `groupMembers.contributor` / `.readOnly`. The shared default identity joins readOnly. **The deployer must be in `contributor`** to write `additionalSecrets` or any component's vault secrets. |
| **Logs** (`src/logs/Logs.ts`) | `<name>-LOGS READONLY` (only when a workspace is created) | `Log Analytics Reader` (workspace and App Insights). The workspace is in workspace-permission mode, so this group is the only way to query. | `groupMembers.readOnly` |
| **AzKubernetes** (`src/aks/AzKubernetes.ts`) | `<name>-AKS ADMIN` → `<name>-AKS CONTRIBUTOR` → `<name>-AKS READONLY` | **admin**: cluster-admin inside Kubernetes via `aadProfile.adminGroupObjectIDs` (set only when `groupRoles` is passed).<br>**contributor** (cluster): `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Writer` (core objects and secrets, not CRDs or RBAC).<br>**readOnly** (cluster): `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Reader`. | `groupMembers.admin` / `.contributor` / `.readOnly` |
| **AzSql** (`src/database/AzSql.ts`) | `<name>-SQL-ADMIN` (`<name>-ADMIN` when the name has `sql`) | The server's Entra administrator (`administrators`), with Entra-only auth unless `administrators.azureAdOnlyAuthentication: false`. | `groupMembers.admin` |
| **Postgres** (`src/database/Postgres.ts`) | `<name>-POSTGRES-ADMIN` (`<name>-ADMIN` when the name has `postgres`), only when `enableAzureADAdmin` | The server's Microsoft Entra administrator. | `groupMembers.admin` |
| **MySql** (`src/database/MySql.ts`) | `<name>-MYSQL-ADMIN` (`<name>-ADMIN` when the name has `mysql`), only when `enableAzureADAdmin` | The server's Azure AD administrator. | `groupMembers.admin` |
| **VirtualMachine** (`src/vm/VirtualMachine.ts`) | `<name> JIT`, only when `jitAccess` is set | `Desktop Virtualization Power On Off Contributor` (VM), `Reader` (VM, NIC, and `jitAccess.bastionId`), and `Virtual Machine Administrator Login` (VM) when `jitAccess.entraLogin`. | `jitAccess.members` / `jitAccess.owners` |

### Who joins a Key Vault's groups

Components reach a vault only through its own groups (`addMemberToVaultRole`); the vault's roles are not granted at resource-group level.

| Joiner | Vault group | Why |
|---|---|---|
| `ResourceBuilder` default user-assigned identity | `defaultUAssignedIdCreate.memberof` (default `readOnly`) | Apps read vault secrets with it. |
| StorageAccount, AzSql, DiskEncryptionSet identity (`enableResourceIdentity`) | readOnly | Unwraps its CMK / TDE key. |
| Postgres, MySql CMK identity | readOnly | Unwraps the CMK key. |
| Automation identity (CMK, no default identity) | readOnly | Unwraps the CMK key. |
| AzCdn identity (`enableResourceIdentity`) | readOnly | Reads its custom-domain certificates. |
| AKS Key Vault secrets provider identity (`features.enableAzureKeyVault`) | readOnly | The CSI driver reads secrets. |
| AppCert: the `Microsoft.Azure.CertificateRegistration` service principal | contributor | Writes the App Service certificate into the vault. |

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
