# ReadOnlyAgentApp

`ReadOnlyAgentApp` creates an Entra ID app registration and service principal for a monitoring agent, built on [AppRegistration](AppRegistration.md), and grants it a fixed read-only set in the deployment: 11 Microsoft Graph read permissions with no admin consent step, `Reader` on subscriptions and `Log Analytics Data Reader` on workspaces.

```typescript
import { ReadOnlyAgentApp } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** `EntraIDResources.readOnlyAgents`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack. The agent signs in with a federated credential, so no secret is stored. It gets `Reader` on the stack's subscription and the Graph read set.

```typescript
import { ReadOnlyAgentApp } from '@drunk-pulumi/azure-components/azAd';

const agent = new ReadOnlyAgentApp('monitor-agent', {
  federatedCredentials: [
    { name: 'aks-agent', issuer: '<OIDC issuer URL>', subject: 'system:serviceaccount:monitoring:agent' },
  ],
});

export const outputs = agent.getOutputs();
```

**Output:**

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "applicationId": "<application id>",
  "servicePrincipalId": "<service principal id>"
}
```

## 🏭 Production example

The component has no prd-only checks. This example adds break-glass owners, a second subscription, a Log Analytics workspace and the ids written to a vault.

```typescript
import { ReadOnlyAgentApp } from '@drunk-pulumi/azure-components/azAd';

new ReadOnlyAgentApp('monitor-agent', {
  owners: ['<break-glass owner object id>'], // only they can change the federated credentials
  vaultInfo: { id: '<vault id>', resourceName: '<vault name>', resourceGroupName: '<vault resource group>' },
  subscriptionIds: ['<second subscription id>'], // Reader here too
  logAnalyticsWorkspaceIds: ['<log analytics workspace id>'], // Log Analytics Data Reader
  federatedCredentials: [
    { name: 'aks-agent', issuer: '<OIDC issuer URL>', subject: 'system:serviceaccount:monitoring:agent' },
  ],
});
```

**Output:**

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "applicationId": "<application id>",
  "servicePrincipalId": "<service principal id>"
}
```

The vault secrets are not part of `getOutputs()`.

## 🧩 Through AppResources / ResourceBuilder

[EntraIDResources](../EntraIDResources.md) creates one agent app per `readOnlyAgents` key, with the key as its name. Each agent gets the component's `vaultInfo` unless it sets its own.

```typescript
import { EntraIDResources } from '@drunk-pulumi/azure-components';

new EntraIDResources('my-stack', {
  vaultInfo: { id: '<vault id>', resourceName: '<vault name>', resourceGroupName: '<vault resource group>' },
  readOnlyAgents: {
    'monitor-agent': {
      federatedCredentials: [
        { name: 'aks-agent', issuer: '<OIDC issuer URL>', subject: 'system:serviceaccount:monitoring:agent' },
      ],
    },
  },
});
```

**Output** (the agent's entry of the `EntraIDResources` outputs):

```json
{
  "readOnlyAgents": {
    "monitor-agent": {
      "tenantId": "<tenant id>",
      "clientId": "<client id>",
      "applicationId": "<application id>",
      "servicePrincipalId": "<service principal id>"
    }
  }
}
```

## ⚙️ Inputs

These are the only inputs. Any other option, even one a type cast lets through, throws before anything is created. The shared input `vaultInfo` is on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `federatedCredentials` | see [AppRegistration](AppRegistration.md) | — | Lets the agent sign in with no stored secret. |
| `enableClientSecret` | `boolean` | `false` | Creates a client secret on the app, stored in the vault as `<name>-client-secret` when `vaultInfo` is set. |
| `owners` | `Input<string>[]` | — | Owners of the app and its service principal. Owners can change the federated credentials, so keep this to break-glass owners. |
| `vaultInfo` | `VaultInfoInputs` | — | The vault the app's ids are written to. |
| `subscriptionIds` | `Input<string>[]` | `[]` | More subscriptions that get `Reader`, after the stack's own. Give the subscription id, not its resource id. |
| `logAnalyticsWorkspaceIds` | `Input<string>[]` | `[]` | Log Analytics workspace resource ids that get `Log Analytics Data Reader`. |

## 📤 Outputs

What `getOutputs()` returns. Each entry is also a public property.

| Property | Type | Notes |
|---|---|---|
| `tenantId` | `Output<string>` | |
| `clientId` | `Output<string>` | Client (application) id |
| `applicationId` | `Output<string>` | Resource id of the Entra application |
| `servicePrincipalId` | `Output<string>` | Resource id of the service principal |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| App registration and service principal | [AppRegistration](AppRegistration.md) | always |
| Graph app role assignment | `azuread:AppRoleAssignment` | one per Graph permission below, always |
| `Reader` role assignment | [RoleAssignment](RoleAssignment.md) | on the stack's subscription, and one per `subscriptionIds` entry |
| `Log Analytics Data Reader` role assignment | [RoleAssignment](RoleAssignment.md) | one per `logAnalyticsWorkspaceIds` entry |
| Client secret | `azuread:ApplicationPassword` | `enableClientSecret: true` |
| Vault secrets `<name>-client-id`, `<name>-principal-id`, `<name>-tenant-id`, `<name>-application-id` | Key Vault secret | `vaultInfo` is set |
| Vault secret `<name>-client-secret` | Key Vault secret | `vaultInfo` is set and `enableClientSecret: true` |

![The ReadOnlyAgentApp args are checked first: an option outside the allowed set throws and nothing is created. Otherwise an AppRegistration creates the app and service principal, the service principal gets the 11 Graph read permissions as app role assignments and the Azure roles Reader and Log Analytics Data Reader, and with vaultInfo the four ids are saved to the vault.](diagrams/read-only-agent.svg)

**Microsoft Graph application permissions** (exported as `READ_ONLY_AGENT_GRAPH_PERMISSIONS`): `Directory.Read.All`, `Policy.Read.All`, `AuditLog.Read.All`, `RoleManagement.Read.Directory`, `IdentityRiskyUser.Read.All`, `IdentityRiskEvent.Read.All`, `DeviceManagementManagedDevices.Read.All`, `DeviceManagementConfiguration.Read.All`, `DeviceManagementApps.Read.All`, `DeviceManagementServiceConfig.Read.All`, `DeviceManagementRBAC.Read.All`.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any stack check | none | none — the component behaves the same on every stack |
| An option outside the inputs above | **throws** | **throws** |

## 🔐 Security and access

- **Identity:** the service principal is the agent's identity. It holds only the grants above, and no input can add one.
- **Sign-in:** with `federatedCredentials` no secret is stored. A client secret exists only with `enableClientSecret: true`. The service principal gets no password.
- **Consent:** the Graph permissions are granted in the deployment as app role assignments, so no admin consent step is needed. Granting them needs the deployer's `AppRoleAssignment.ReadWrite.All`, which [InfraPulumiDeployer](InfraPulumiDeployer.md) has with `enableEntraDeployment`.
- **Encryption:** not applicable.
- **Secrets written to the vault** (only with `vaultInfo`): `<name>-client-id`, `<name>-principal-id`, `<name>-tenant-id` and `<name>-application-id`; `<name>-client-secret` with `enableClientSecret: true`.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | The app's service principal | nothing | `Reader` (the stack's subscription and each `subscriptionIds` entry); `Log Analytics Data Reader` (each `logAnalyticsWorkspaceIds` entry); the 11 Graph application permissions above (Microsoft Graph) | automatic |

**PIM and approval.** None. The component creates no group.

## ⚠️ Gotchas and limits

- Any option outside the inputs above throws at construction: `ReadOnlyAgentApp '<name>': option '<key>' is not allowed; the permission set is fixed.` In `EntraIDResources`, one such agent stops the whole component before any child is created.
- Microsoft Graph's service principal is only read, never managed: destroying the stack does not delete it.
- The Graph app role assignments are deleted with the app.
- The stack's subscription keeps the assignment name `<name>-Reader`. Each entry of `subscriptionIds` gets `<name>-Reader-2`, `<name>-Reader-3`, … in list order, so reordering the list recreates those assignments.
- In `EntraIDResources`, a `readOnlyAgents` key must differ from every `appRegistrations` and `pulumiDeployers` key: each uses the key in its app's display name (`<stack>-<key>`, with duplicate names refused) and in its vault secret names. The code does not check this.

## 🔗 Reference

- Source: `src/azAd/ReadOnlyAgentApp.ts`
- Related: [AppRegistration](AppRegistration.md), [RoleAssignment](RoleAssignment.md), [EntraIDResources](../EntraIDResources.md), [InfraPulumiDeployer](InfraPulumiDeployer.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
