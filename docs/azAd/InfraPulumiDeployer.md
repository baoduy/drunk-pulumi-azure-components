# InfraPulumiDeployer

`InfraPulumiDeployer` creates the Entra ID app registration and service principal a pipeline signs in as to run Pulumi deployments. It is an [AppRegistration](AppRegistration.md) with four deployment options: Azure (`Owner` on the subscriptions), Entra (the Entra Graph permissions), Intune (the Intune Graph permissions) and access review (the Graph permission [AccessReview](AccessReview.md) needs), in any combination.

```typescript
import { InfraPulumiDeployer } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** `EntraIDResources.pulumiDeployers`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack. With no inputs the deployer gets `Owner` on the stack's subscription and the 8 Entra Graph permissions.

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

**Output:**

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "applicationId": "<application id>",
  "servicePrincipalId": "<service principal id>",
  "vaultSecrets": {}
}
```

## 🏭 Production example

The component has no prd-only checks. This example covers Azure, Entra and Intune (Entra follows Azure), a second subscription, break-glass owners, and the ids written to a vault.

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

**Output:**

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "applicationId": "<application id>",
  "servicePrincipalId": "<service principal id>",
  "vaultSecrets": {
    "client-id": {
      "id": "<secret id>",
      "vaultUrl": "<vault url>",
      "version": "<secret version>"
    },
    "principal-id": {
      "id": "<secret id>",
      "vaultUrl": "<vault url>",
      "version": "<secret version>"
    }
  }
}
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

**Output** (the deployer's entry of the `EntraIDResources` outputs):

```json
{
  "pulumiDeployers": {
    "deployer": {
      "tenantId": "<tenant id>",
      "clientId": "<client id>",
      "applicationId": "<application id>",
      "servicePrincipalId": "<service principal id>",
      "vaultSecrets": {
        "client-id": {
          "id": "<secret id>",
          "vaultUrl": "<vault url>",
          "version": "<secret version>"
        },
        "principal-id": {
          "id": "<secret id>",
          "vaultUrl": "<vault url>",
          "version": "<secret version>"
        }
      }
    }
  }
}
```

## ⚙️ Inputs

Only the inputs this component adds. The shared input `vaultInfo` is on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `enableAzureDeployment` | `boolean` | `true` | Grants `Owner` on the stack's subscription and on each of `subscriptionIds`. Declares no Graph permission. |
| `enableEntraDeployment` | `boolean` | the value of `enableAzureDeployment` | Declares the 8 Entra Graph permissions. |
| `enableIntuneDeployment` | `boolean` | `false` | Declares the 4 Intune Graph permissions. |
| `enableAccessReviewDeployment` | `boolean` | `false` | Declares the Graph permission `AccessReview.ReadWrite.All`, which [AccessReview](AccessReview.md) needs. |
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
| All four deployment options off | **throws** | **throws** |

## 🔐 Security and access

- **Identity:** the deployer is a service principal. With `federatedCredentials` the pipeline signs in with no stored secret.
- **Encryption:** not applicable.
- **Secrets written to the vault:** the client id and the service principal id, plus the client secret when `enableClientSecret` is on.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — (the deployer's service principal) | `<stack>-<name>` | nothing | Azure `Owner` (the stack's subscription and each of `subscriptionIds`; `enableAzureDeployment` only); Microsoft Graph application permissions, declared only (`enableEntraDeployment`, `enableIntuneDeployment`, `enableAccessReviewDeployment`; below) | not applicable |

What each deployment option grants:

| Option | Default | Azure role | Microsoft Graph application permissions (declared) |
|---|---|---|---|
| `enableAzureDeployment` | `true` | `Owner` on the stack's subscription and each of `subscriptionIds` | none |
| `enableEntraDeployment` | the value of `enableAzureDeployment` | none | `Application.ReadWrite.All`, `Group.ReadWrite.All`, `GroupMember.ReadWrite.All`, `AppRoleAssignment.ReadWrite.All`, `Directory.Read.All`, `RoleManagement.ReadWrite.Directory`, `RoleManagementPolicy.ReadWrite.AzureADGroup`, `PrivilegedEligibilitySchedule.ReadWrite.AzureADGroup` |
| `enableIntuneDeployment` | `false` | none | `DeviceManagementConfiguration.ReadWrite.All`, `DeviceManagementServiceConfig.ReadWrite.All`, `DeviceManagementManagedDevices.ReadWrite.All`, `DeviceManagementRBAC.ReadWrite.All` |
| `enableAccessReviewDeployment` | `false` | none | `AccessReview.ReadWrite.All` |

With the Entra, Intune and access review options all on, the deployer declares all 13. With none of them on, the app registration declares no API permission at all. A deployer without the access review option declares exactly the permissions it declared before the option existed.

The package exports the lists as `ENTRA_DEPLOYER_GRAPH_PERMISSIONS`, `INTUNE_DEPLOYER_GRAPH_PERMISSIONS` and `ACCESS_REVIEW_DEPLOYER_GRAPH_PERMISSIONS` (permission name → app role id). `AZURE_DEPLOYER_GRAPH_PERMISSIONS` is a deprecated alias of `ENTRA_DEPLOYER_GRAPH_PERMISSIONS` with the same 8 permissions; use the new name.

Which options a stack needs, and how to split one deployer into Azure, Entra and Intune deployers, is in [Access and permissions](../access-and-permissions.md#which-options-a-stack-needs).

**PIM and approval.** None. The deployer holds its `Owner` assignments and permissions directly.

## ⚠️ Gotchas and limits

- **Admin consent is manual.** The Graph permissions are only declared. A Global Administrator must grant admin consent after the first deploy, and again whenever the permissions change. The deployer never grants consent itself.
- **Turning an option off does not revoke consent.** Turning `enableEntraDeployment`, `enableIntuneDeployment` or `enableAccessReviewDeployment` off removes the permissions from the declared list only. Consent already granted stays active until a Global Administrator revokes it by hand in Entra ID.
- **All four options off is refused.** When `enableAzureDeployment`, `enableEntraDeployment`, `enableIntuneDeployment` and `enableAccessReviewDeployment` all resolve to off, construction throws before anything is created: `InfraPulumiDeployer '<name>': enableAzureDeployment, enableEntraDeployment and enableIntuneDeployment are all off; turn on at least one.` Because the Entra option follows the Azure one, `enableAzureDeployment: false` alone is refused. `assertInfraPulumiDeployerArgs(name, args)` runs the same check without creating anything. The message does not name the access review option, but the option counts: a deployer with only `enableAccessReviewDeployment` on (the Azure, Entra and Intune options off) builds and declares only `AccessReview.ReadWrite.All`.
- **Upgrading changes nothing.** A deployer that does not set `enableEntraDeployment` keeps the access it had before the option existed: the Entra option follows the Azure option, which used to declare the same 8 permissions.
- **MDMRoles and InfraRoles need the Entra and Intune options.** [MDMRoles](MDMRoles.md) needs `enableEntraDeployment` and `enableIntuneDeployment`; [InfraRoles](InfraRoles.md) needs `enableAzureDeployment` as well.
- **`subscriptionIds` needs the Azure option.** With `enableAzureDeployment: false` the deployer gets no `Owner` anywhere and `subscriptionIds` is ignored.
- **Federated credentials grant everything the deployer holds.** Restrict who can change them (break-glass owners only).
- **Key Vault access is separate.** `Owner` does not reach Key Vault data. To write secrets into a vault the package created, add the deployer's service principal to that vault's contributor group (`groupMembers.contributor` on [KeyVault](../vault/KeyVault.md)).
- **Deployer keys inside `EntraIDResources`.** A `pulumiDeployers` key must differ from every `appRegistrations` key on the same component. Both write their ids into the same vault under that key (`<key>-client-id`, `<key>-principal-id`), so the same key makes them collide. The code does not check this.

## 🔗 Reference

- Source: `src/azAd/InfraPulumiDeployer.ts`
- Related: [EntraIDResources](../EntraIDResources.md), [AppRegistration](AppRegistration.md), [AccessReview](AccessReview.md), [InfraRoles](InfraRoles.md), [KeyVault](../vault/KeyVault.md)
- Guide: [Entra ID Groups for SRE and MDM Teams](SRE-MDM-Access-Guide.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
