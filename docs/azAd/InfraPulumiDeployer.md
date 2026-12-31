# InfraPulumiDeployer

`InfraPulumiDeployer` creates the Entra ID app registration and service principal a pipeline signs in as to run Pulumi deployments. It is an [AppRegistration](AppRegistration.md) with `Owner` on the subscriptions and the Microsoft Graph permissions the components need.

```typescript
import { InfraPulumiDeployer } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** `EntraIDResources.pulumiDeployers`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack. With no inputs the deployer gets `Owner` on the stack's subscription and the Azure Graph permissions.

```typescript
import { InfraPulumiDeployer } from '@drunk-pulumi/azure-components/azAd';

const deployer = new InfraPulumiDeployer('pulumi-deployer', {
  federatedCredentials: [
    {
      name: 'github-main',
      issuer: 'https://token.actions.githubusercontent.com',
      subject: 'repo:<org>/<repo>:ref:refs/heads/main',
    },
  ],
});

export const outputs = deployer.getOutputs();
```

## 🏭 Production example

The component has no prd-only checks. This example covers Azure and Intune, a second subscription, break-glass owners, and the ids written to a vault.

```typescript
import { InfraPulumiDeployer } from '@drunk-pulumi/azure-components/azAd';

new InfraPulumiDeployer('pulumi-deployer', {
  enableIntuneDeployment: true, // also needed for MDMRoles and InfraRoles
  subscriptionIds: ['<second subscription id>'],
  owners: ['<break-glass owner object id>'], // only they can change the federated credentials
  vaultInfo: { id: '<vault id>', resourceName: '<vault name>', resourceGroupName: '<vault resource group>' },
  federatedCredentials: [
    {
      name: 'github-main',
      issuer: 'https://token.actions.githubusercontent.com',
      subject: 'repo:<org>/<repo>:ref:refs/heads/main',
    },
  ],
});
```

## 🧩 Through AppResources / ResourceBuilder

[EntraIDResources](../EntraIDResources.md) creates one deployer per `pulumiDeployers` key, with the key as its name. Each deployer gets the component's `vaultInfo` unless it sets its own.

```typescript
import { EntraIDResources } from '@drunk-pulumi/azure-components';

new EntraIDResources('my-stack', {
  vaultInfo: { id: '<vault id>', resourceName: '<vault name>', resourceGroupName: '<vault resource group>' },
  pulumiDeployers: {
    deployer: { enableIntuneDeployment: true /* same inputs as above */ },
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. The shared input `vaultInfo` is on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `enableAzureDeployment` | `boolean` | `true` | Grants `Owner` on the stack's subscription and on each of `subscriptionIds`, and declares the Azure Graph permissions. |
| `enableIntuneDeployment` | `boolean` | `false` | Declares the Intune Graph permissions. |
| `subscriptionIds` | `Input<string>[]` | `[]` | More subscriptions that get `Owner`, after the stack's own. Ignored when `enableAzureDeployment` is off. |
| `federatedCredentials` | see [AppRegistration](AppRegistration.md) | — | Lets a pipeline sign in with no stored secret. |
| `enableClientSecret` | `boolean` | off | Creates a client secret. |
| `clientSecretOptions` | see [AppRegistration](AppRegistration.md) | — | Expiry and rotation of the client secret. |
| `owners` | `Input<string>[]` | — | Owners of the application and its service principal. |
| `info` | see [AppRegistration](AppRegistration.md) | — | Display name, description and other app details. |

## 📤 Outputs

What `getOutputs()` returns. The same values, apart from `vaultSecrets`, are public properties of the component.

| Property | Type | Notes |
|---|---|---|
| `tenantId` | `Output<string>` | |
| `clientId` | `Output<string>` | Client (application) id the pipeline signs in with |
| `applicationId` | `Output<string>` | Resource id of the Entra application |
| `servicePrincipalId` | `Output<string>` | Resource id of the service principal |
| `vaultSecrets` | `Record<string, { id; vaultUrl; version }>` | One entry per vault secret; empty without `vaultInfo` |

## 🧱 What it creates

Everything is created by the inner [AppRegistration](AppRegistration.md), named like the component.

| Resource | Azure type | Created when |
|---|---|---|
| Application `<stack>-<name>` | `azuread:Application` | always |
| Service principal | `azuread:ServicePrincipal` | always; it has no password |
| `Owner` role assignment | `authorization:RoleAssignment` | one per subscription, `enableAzureDeployment` on |
| Federated credential | `azuread:ApplicationFederatedIdentityCredential` | one per `federatedCredentials` entry |
| Client secret | `azuread:ApplicationPassword` | `enableClientSecret: true` |
| Vault secrets `<name>-client-id`, `<name>-principal-id`, `<name>-client-secret` | Key Vault secret | `vaultInfo` is set; the client secret only with `enableClientSecret` |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any stack check | none | none — the component behaves the same on every stack |
| Both deployment options off | **throws** | **throws** |

## 🔐 Security and access

- **Identity:** the deployer is a service principal. With `federatedCredentials` the pipeline signs in with no stored secret.
- **Encryption:** not applicable.
- **Secrets written to the vault:** the client id and the service principal id, plus the client secret when `enableClientSecret` is on.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — (the deployer's service principal) | `<stack>-<name>` | nothing | Azure `Owner` (the stack's subscription and each of `subscriptionIds`; `enableAzureDeployment` only); Microsoft Graph application permissions, declared only (below) | not applicable |

Microsoft Graph application permissions the deployer declares:

| Option | Permissions |
|---|---|
| `enableAzureDeployment` | `Application.ReadWrite.All`, `Group.ReadWrite.All`, `GroupMember.ReadWrite.All`, `AppRoleAssignment.ReadWrite.All`, `Directory.Read.All`, `RoleManagement.ReadWrite.Directory`, `RoleManagementPolicy.ReadWrite.AzureADGroup`, `PrivilegedEligibilitySchedule.ReadWrite.AzureADGroup` |
| `enableIntuneDeployment` | `DeviceManagementConfiguration.ReadWrite.All`, `DeviceManagementServiceConfig.ReadWrite.All`, `DeviceManagementManagedDevices.ReadWrite.All`, `DeviceManagementRBAC.ReadWrite.All` |

The package exports both lists as `AZURE_DEPLOYER_GRAPH_PERMISSIONS` and `INTUNE_DEPLOYER_GRAPH_PERMISSIONS` (permission name → app role id).

**PIM and approval.** None. The deployer holds its `Owner` assignments and permissions directly.

## ⚠️ Gotchas and limits

- **Admin consent is manual.** The Graph permissions are only declared. A Global Administrator must grant admin consent after the first deploy, and again whenever the permissions change. The deployer never grants consent itself.
- **Both options off is refused.** With `enableAzureDeployment: false` and `enableIntuneDeployment` off, construction throws before anything is created: `InfraPulumiDeployer '<name>': enableAzureDeployment and enableIntuneDeployment are both off; turn on at least one.` `assertInfraPulumiDeployerArgs(name, args)` runs the same check without creating anything.
- **MDMRoles and InfraRoles need both options.** [MDMRoles](MDMRoles.md) and [InfraRoles](InfraRoles.md) need `enableIntuneDeployment` as well as `enableAzureDeployment`.
- **`subscriptionIds` needs the Azure option.** With `enableAzureDeployment: false` the deployer gets no `Owner` anywhere and `subscriptionIds` is ignored.
- **Federated credentials grant everything the deployer holds.** Restrict who can change them (break-glass owners only).
- **Key Vault access is separate.** `Owner` does not reach Key Vault data. To write secrets into a vault the package created, add the deployer's service principal to that vault's contributor group (`groupMembers.contributor` on [KeyVault](../vault/KeyVault.md)).
- **Deployer keys inside `EntraIDResources`.** A `pulumiDeployers` key must differ from every `appRegistrations` key on the same component. Both write their ids into the same vault under that key (`<key>-client-id`, `<key>-principal-id`), so the same key makes them collide. The code does not check this.

## 🔗 Reference

- Source: `src/azAd/InfraPulumiDeployer.ts`
- Related: [EntraIDResources](../EntraIDResources.md), [AppRegistration](AppRegistration.md), [InfraRoles](InfraRoles.md), [KeyVault](../vault/KeyVault.md)
- Guide: [Entra ID Groups for SRE and MDM Teams](SRE-MDM-Access-Guide.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
