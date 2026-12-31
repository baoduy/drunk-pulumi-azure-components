# InfraPulumiDeployer

`InfraPulumiDeployer` creates the Entra ID app registration and service principal a pipeline signs in as to run Pulumi deployments, with `Owner` on the subscriptions and the Microsoft Graph permissions the components need.

```typescript
import { InfraPulumiDeployer } from '@drunk-pulumi/azure-components/azAd';
```

The same inputs work as a `pulumiDeployers` entry of [EntraIDResources](../EntraIDResources.md).

## 🚀 Usage

```typescript
import { InfraPulumiDeployer } from '@drunk-pulumi/azure-components/azAd';

const deployer = new InfraPulumiDeployer('pulumi-deployer', {
  enableIntuneDeployment: true, // also needed for MDMRoles and InfraRoles
  subscriptionIds: ['<second subscription id>'],
  owners: ['<break-glass owner object id>'],
  federatedCredentials: [
    {
      name: 'github-main',
      issuer: 'https://token.actions.githubusercontent.com',
      subject: 'repo:<org>/<repo>:ref:refs/heads/main',
    },
  ],
});

export const deployerIds = deployer.getOutputs(); // tenantId, clientId, applicationId, servicePrincipalId, vaultSecrets
```

- **Azure option.** `enableAzureDeployment` defaults to `true`. It grants `Owner` on the stack's own subscription, then on each of `subscriptionIds`, and declares the Graph permissions Azure components need.
- **Intune option.** `enableIntuneDeployment` defaults to `false`. It declares the Graph permissions Intune components need. [MDMRoles](MDMRoles.md) and [InfraRoles](InfraRoles.md) need both options on.
- **Sign-in.** With `federatedCredentials` the pipeline signs in with no stored secret. A client secret is created only with `enableClientSecret: true`. The service principal is always created, with no password.
- **Name.** The Entra application is named `<stack>-<name>`, unless `info.displayName` says otherwise.
- **Vault.** Given `vaultInfo`, the ids are written to that vault as `<name>-client-id`, `<name>-principal-id` and, with a client secret, `<name>-client-secret`.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — (the deployer's service principal) | `<stack>-<name>` | nothing | Azure: `Owner` (the stack's subscription and each of `subscriptionIds`; Azure option only). Microsoft Graph application permissions, declared only (see below) | not applicable |

Microsoft Graph application permissions the deployer declares:

| Option | Permissions |
|---|---|
| `enableAzureDeployment` | `Application.ReadWrite.All`, `Group.ReadWrite.All`, `GroupMember.ReadWrite.All`, `AppRoleAssignment.ReadWrite.All`, `Directory.Read.All`, `RoleManagement.ReadWrite.Directory`, `RoleManagementPolicy.ReadWrite.AzureADGroup`, `PrivilegedEligibilitySchedule.ReadWrite.AzureADGroup` |
| `enableIntuneDeployment` | `DeviceManagementConfiguration.ReadWrite.All`, `DeviceManagementServiceConfig.ReadWrite.All`, `DeviceManagementManagedDevices.ReadWrite.All`, `DeviceManagementRBAC.ReadWrite.All` |

**PIM and approval.** None. The deployer holds its `Owner` assignments and permissions directly.

## ⚠️ Gotchas & limits

- **Admin consent is manual.** The Graph permissions are only declared. A Global Administrator must grant admin consent after the first deploy, and again whenever the permissions change. The deployer never grants consent itself.
- **Both options off is refused.** With `enableAzureDeployment: false` and `enableIntuneDeployment` off, the deploy stops before anything is created: `InfraPulumiDeployer '<name>': enableAzureDeployment and enableIntuneDeployment are both off; turn on at least one.`
- **`subscriptionIds` needs the Azure option.** With `enableAzureDeployment: false` the deployer gets no `Owner` anywhere and `subscriptionIds` is ignored.
- **Federated credentials grant everything the deployer holds.** Restrict who can change them (break-glass owners only).
- **Key Vault access is separate.** `Owner` does not reach Key Vault data. To write secrets into a vault the package created, add the deployer's service principal to that vault's contributor group (`groupMembers.contributor` on [KeyVault](../vault/KeyVault.md)).
- **Deployer keys inside `EntraIDResources`.** A `pulumiDeployers` key must differ from every `appRegistrations` key on the same component. Both write their ids into the same vault under that key (`<key>-client-id`, `<key>-principal-id`), so the same key makes them collide. The code does not check this.

## 🔗 Reference

- Generated API page: none yet (the docs generator has not written one).
- Related: [EntraIDResources](../EntraIDResources.md) (`pulumiDeployers`), [AppRegistration](AppRegistration.md) (what it is built on), [InfraRoles](InfraRoles.md), [KeyVault](../vault/KeyVault.md).
- Guide: [Entra ID Groups for SRE and MDM Teams](SRE-MDM-Access-Guide.md) (the deploying identity).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
