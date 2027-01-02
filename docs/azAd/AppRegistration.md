# AppRegistration

`AppRegistration` creates an Entra ID application and its service principal, plus what hangs off them: a client secret, certificates, federated credentials, one Entra ID group per app role (built on [AzRole](AzRole.md)), Azure role assignments, group memberships and vault secrets.

```typescript
import { AppRegistration } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** `EntraIDResources.appRegistrations` | `ResourceBuilder.defaultAppIdentityCreate` (deprecated)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: a single-tenant app and its service principal.

```typescript
import { AppRegistration } from '@drunk-pulumi/azure-components/azAd';

const app = new AppRegistration('billing-api', {});

export const outputs = app.getOutputs();
```

**Output** (stack `dev`):

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "servicePrincipalId": "<service principal id>",
  "vaultSecrets": {},
  "applicationId": "<application id>",
  "roleGroups": {}
}
```

## 🏭 Production example

The component has no prd-only checks. This example shows an API with app roles, a client secret in the vault, an Azure role and a group membership.

```typescript
import { AppRegistration } from '@drunk-pulumi/azure-components/azAd';

new AppRegistration('billing-api', {
  vaultInfo: { id: '<vault id>', resourceName: '<vault name>', resourceGroupName: '<vault resource group>' },
  owners: ['<owner object id>'],
  enableClientSecret: true, // stored in the vault as <name>-client-secret
  clientSecretOptions: { endDate: '2027-12-31T00:00:00Z' },
  enableDefaultIdentifierUri: true, // api://<client id>
  appRoles: [
    {
      id: '11111111-1111-1111-1111-111111111111',
      value: 'Reader',
      displayName: 'Reader',
      description: 'Can read billing data',
      allowedMemberTypes: ['User'],
      members: ['<user or service principal object id>'],
    },
  ],
  roleAssignments: [{ roleName: 'Reader', scope: '<resource id>' }],
  memberof: [{ objectId: '<group object id>', displayName: 'env-readonly' }],
});
```

**Output** (stack `dev`):

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "servicePrincipalId": "<service principal id>",
  "vaultSecrets": {
    "client-id": {
      "id": "<secret id>",
      "vaultUrl": "<vault url>",
      "version": "<secret version>"
    },
    "client-secret": {
      "id": "<secret id>",
      "vaultUrl": "<vault url>",
      "version": "<secret version>"
    },
    "principal-id": {
      "id": "<secret id>",
      "vaultUrl": "<vault url>",
      "version": "<secret version>"
    }
  },
  "applicationId": "<application id>",
  "roleGroups": {
    "Reader": {
      "objectId": "<group object id>",
      "displayName": "ROL DEV BILLING-API-READER"
    }
  }
}
```

## 🧩 Through AppResources / ResourceBuilder

[EntraIDResources](../EntraIDResources.md) creates one app per `appRegistrations` key, with the key as its name. Each app gets the component's `vaultInfo` unless it sets its own. `memberOfGroups` adds the service principal to groups of the same component, by key.

```typescript
import { EntraIDResources } from '@drunk-pulumi/azure-components';

new EntraIDResources('my-stack', {
  vaultInfo: { id: '<vault id>', resourceName: '<vault name>', resourceGroupName: '<vault resource group>' },
  groupRoles: { env: {} },
  appRegistrations: {
    'billing-api': {
      enableClientSecret: true,
      memberOfGroups: ['env.readOnly'], // a `groups` key, or `<groupRoles key>.contributor` / `.readOnly`
    },
  },
});
```

**Output** (stack `dev`; the app's entry of the `EntraIDResources` outputs):

```json
{
  "appRegistrations": {
    "billing-api": {
      "tenantId": "<tenant id>",
      "clientId": "<client id>",
      "servicePrincipalId": "<service principal id>",
      "vaultSecrets": {
        "client-id": {
          "id": "<secret id>",
          "vaultUrl": "<vault url>",
          "version": "<secret version>"
        },
        "client-secret": {
          "id": "<secret id>",
          "vaultUrl": "<vault url>",
          "version": "<secret version>"
        },
        "principal-id": {
          "id": "<secret id>",
          "vaultUrl": "<vault url>",
          "version": "<secret version>"
        }
      },
      "applicationId": "<application id>",
      "roleGroups": {}
    }
  }
}
```

`ResourceBuilder.defaultAppIdentityCreate` also creates one, and adds its service principal to the builder's env group and the vault group named by `memberof` (default `'readOnly'`). It is deprecated: use `EntraIDResources` instead.

[Apim](../apim/Apim.md), [AzKubernetes](../aks/AzKubernetes.md), [InfraPulumiDeployer](InfraPulumiDeployer.md), [ReadOnlyAgentApp](ReadOnlyAgentApp.md) and the `CloudflareAzIdentity` helper create their own app with this component.

`createCloudflareAzIdentity(name, { vaultInfo })` creates the app that Cloudflare Access signs users in with, named `<name>-cloudflare-idp`, where `<name>` is the Cloudflare Zero Trust team name. It turns on a client secret, reuses a service principal Entra ID may already have created, sets the redirect URI `https://<name>.cloudflareaccess.com/cdn-cgi/access/callback` and requests Microsoft Graph permissions. It returns the `AppRegistration`.

```typescript
import { createCloudflareAzIdentity } from '@drunk-pulumi/azure-components/azAd';

const cloudflareIdp = createCloudflareAzIdentity('my-team', {
  vaultInfo: { id: '<vault id>', resourceName: '<vault name>', resourceGroupName: '<vault resource group>' },
});

export const outputs = cloudflareIdp.getOutputs();
```

**Output** (stack `dev`):

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "servicePrincipalId": "<service principal id>",
  "vaultSecrets": {
    "client-id": {
      "id": "<secret id>",
      "vaultUrl": "<vault url>",
      "version": "<secret version>"
    },
    "client-secret": {
      "id": "<secret id>",
      "vaultUrl": "<vault url>",
      "version": "<secret version>"
    },
    "principal-id": {
      "id": "<secret id>",
      "vaultUrl": "<vault url>",
      "version": "<secret version>"
    }
  },
  "applicationId": "<application id>",
  "roleGroups": {}
}
```

## 🎬 Scenarios

Each example shows the inputs for one common case, then what you get. Group names are for stack `dev` (scenario 6 uses stack `prd`).

### 1. API with app roles

An API that users call with one of two roles. Each role gets its own Entra ID group. Put people in the role's `members`, not in the app.

```typescript
import { AppRegistration } from '@drunk-pulumi/azure-components/azAd';

const api = new AppRegistration('billing-api', {
  enableDefaultIdentifierUri: true, // api://<client id>
  appRoles: [
    {
      id: '6f1d2c3a-0000-4000-8000-000000000001',
      value: 'Reader',
      displayName: 'Reader',
      description: 'Read invoices',
      allowedMemberTypes: ['User'],
      members: ['<user object id>'],
    },
    {
      id: '6f1d2c3a-0000-4000-8000-000000000002',
      value: 'Approver',
      displayName: 'Approver',
      description: 'Approve invoices',
      allowedMemberTypes: ['User'],
      members: ['<user object id>', '<service principal object id>'],
    },
  ],
});

export const readerGroup = api.getOutputs().roleGroups['Reader'].displayName;
```

**Output** of `api.getOutputs()`:

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "servicePrincipalId": "<service principal id>",
  "vaultSecrets": {},
  "applicationId": "<application id>",
  "roleGroups": {
    "Reader": {
      "objectId": "<group object id>",
      "displayName": "ROL DEV BILLING-API-READER"
    },
    "Approver": {
      "objectId": "<group object id>",
      "displayName": "ROL DEV BILLING-API-APPROVER"
    }
  }
}
```

**What you get:**

- Two groups, `ROL DEV BILLING-API-READER` and `ROL DEV BILLING-API-APPROVER`, in `roleGroups['Reader']` and `roleGroups['Approver']`.
- Each group is assigned its role on the service principal, and its `members` join the group.
- The service principal requires assignment, so only members of the two groups can get a token for the API.
- A member's token carries the role `value` in its `roles` claim: `Reader`, `Approver`, or both.

### 2. Web sign-in app (AKS / Argo CD)

A web app, such as Argo CD behind AKS, that signs users in and reads their groups. Only assigned groups may sign in.

```typescript
new AppRegistration('argocd', {
  web: { redirectUris: ['https://argocd.example.com/auth/callback'] },
  enableClientSecret: true,
  optionalClaims: { enableGroup: true },
  servicePrincipal: {
    appRoleAssignmentRequired: true,
    assignedGroupIds: ['<argocd admins group object id>'],
  },
});
```

**Output:**

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "servicePrincipalId": "<service principal id>",
  "vaultSecrets": {},
  "applicationId": "<application id>",
  "roleGroups": {}
}
```

**What you get:**

- `groupMembershipClaims` defaults to `['ApplicationGroup']`, because role assignment is required. Only groups assigned to the app go into the `groups` claim.
- The `groups` claim is added to access, ID and SAML tokens.
- The admins group is assigned to Entra ID's default access role, since the app declares no app roles.
- A client secret, stored in the vault as `argocd-client-secret` when `vaultInfo` is set.

### 3. SPA / internal portal

A single-page app that every user in the tenant may open. It reads the user's groups to decide what to show.

```typescript
new AppRegistration('portal', {
  singlePageApplication: { redirectUris: ['https://portal.example.com/'] },
  optionalClaims: { enableGroup: true },
});
```

**Output:**

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "servicePrincipalId": "<service principal id>",
  "vaultSecrets": {},
  "applicationId": "<application id>",
  "roleGroups": {}
}
```

**What you get:**

- `groupMembershipClaims` defaults to `['SecurityGroup']`, because role assignment is not required.
- Any user in the tenant can sign in. The `groups` claim lists the user's security groups.
- No client secret, since `enableClientSecret` is off.

### 4. Service-to-service (daemon) app

A background job calls an API with its own identity, with no user. The API declares an app role that allows only `Application`.

```typescript
const ordersApi = new AppRegistration('orders-api', {
  enableDefaultIdentifierUri: true,
  appRoles: [
    {
      id: '0b7f4a52-0000-4000-8000-000000000001',
      value: 'Orders.Sync',
      displayName: 'Orders sync',
      description: 'Sync orders from a background job',
      allowedMemberTypes: ['Application'],
    },
  ],
});

new AppRegistration('orders-sync', {
  enableClientSecret: true,
  requiredResourceAccesses: [
    {
      resourceAppId: ordersApi.clientId,
      resourceAccesses: [{ id: '0b7f4a52-0000-4000-8000-000000000001', type: 'Role' }],
    },
  ],
});
```

**Output** (each app's `getOutputs()`, keyed by its name):

```json
{
  "orders-api": {
    "tenantId": "<tenant id>",
    "clientId": "<client id>",
    "servicePrincipalId": "<service principal id>",
    "vaultSecrets": {},
    "applicationId": "<application id>",
    "roleGroups": {}
  },
  "orders-sync": {
    "tenantId": "<tenant id>",
    "clientId": "<client id>",
    "servicePrincipalId": "<service principal id>",
    "vaultSecrets": {},
    "applicationId": "<application id>",
    "roleGroups": {}
  }
}
```

**What you get:**

- No group for `Orders.Sync`, and `roleGroups` is empty: a group holds users, and the role allows only applications.
- The API's service principal still requires assignment, because it declares an app role.
- `requiredResourceAccesses` only asks for the role. The component creates no app role assignment for the daemon: grant admin consent for `orders-sync` outside this component.

### 5. Mixed roles

Roles for users, for applications, for both, and a disabled role, on one app.

```typescript
new AppRegistration('hr-portal', {
  appRoles: [
    { id: 'a0000000-0000-4000-8000-000000000001', value: 'Employee', displayName: 'Employee',
      description: 'Staff sign-in', allowedMemberTypes: ['User'], members: ['<user object id>'] },
    { id: 'a0000000-0000-4000-8000-000000000002', value: 'Payroll.Export', displayName: 'Payroll export',
      description: 'Nightly export job', allowedMemberTypes: ['Application'] },
    { id: 'a0000000-0000-4000-8000-000000000003', value: 'Auditor', displayName: 'Auditor',
      description: 'Users and jobs that audit', allowedMemberTypes: ['User', 'Application'] },
    { id: 'a0000000-0000-4000-8000-000000000004', value: 'Legacy', displayName: 'Legacy',
      description: 'Old role, kept for existing tokens', allowedMemberTypes: ['User'], enabled: false },
  ],
});
```

**Output:**

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "servicePrincipalId": "<service principal id>",
  "vaultSecrets": {},
  "applicationId": "<application id>",
  "roleGroups": {
    "Employee": {
      "objectId": "<group object id>",
      "displayName": "ROL DEV HR-PORTAL-EMPLOYEE"
    },
    "Auditor": {
      "objectId": "<group object id>",
      "displayName": "ROL DEV HR-PORTAL-AUDITOR"
    }
  }
}
```

**What you get:**

| Role | `allowedMemberTypes` | `enabled` | Group |
|---|---|---|---|
| `Employee` | `User` | default | `ROL DEV HR-PORTAL-EMPLOYEE` |
| `Payroll.Export` | `Application` | default | none |
| `Auditor` | `User`, `Application` | default | `ROL DEV HR-PORTAL-AUDITOR` |
| `Legacy` | `User` | `false` | none |

All four roles are declared on the application. `roleGroups` has two keys, `Employee` and `Auditor`.

### 6. GitHub Actions OIDC

A GitHub Actions workflow deploys to Azure with no client secret. Entra ID trusts GitHub's tokens for the listed branch and environment.

```typescript
new AppRegistration('gh-deployer', {
  federatedCredentials: [
    {
      name: 'main',
      issuer: 'https://token.actions.githubusercontent.com',
      subject: 'repo:my-org/my-infra:ref:refs/heads/main',
    },
    {
      name: 'prd-env',
      issuer: 'https://token.actions.githubusercontent.com',
      subject: 'repo:my-org/my-infra:environment:prd',
    },
  ],
  roleAssignments: [{ roleName: 'Contributor', scope: '<resource group id>' }],
});
```

**Output:**

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "servicePrincipalId": "<service principal id>",
  "vaultSecrets": {},
  "applicationId": "<application id>",
  "roleGroups": {}
}
```

**What you get:**

- Two federated credentials, each with the default audience `api://AzureADTokenExchange`.
- No client secret and no service-principal password, so nothing secret is stored. With `vaultInfo`, only `gh-deployer-client-id` and `gh-deployer-principal-id` are written.
- `Contributor` on the resource group for the service principal.

For a subject pattern instead of one exact subject, give `claimsMatchingExpression` (and optionally `audience`) in place of `subject`. The component then creates a flexible federated credential.

### 7. Certificate sign-in

A job signs in with a certificate it holds, instead of a client secret.

```typescript
import * as fs from 'node:fs';

new AppRegistration('reports-job', {
  certificates: [
    {
      name: '2027',
      type: 'AsymmetricX509Cert',
      encoding: 'pem',
      value: fs.readFileSync('certs/reports-job.pem', 'utf8'), // public part only
      endDate: '2027-12-31T00:00:00Z',
    },
  ],
});
```

**Output:**

```json
{
  "tenantId": "<tenant id>",
  "clientId": "<client id>",
  "servicePrincipalId": "<service principal id>",
  "vaultSecrets": {},
  "applicationId": "<application id>",
  "roleGroups": {}
}
```

**What you get:**

- One certificate on the app. Pulumi names it `reports-job-cert-2027`, so a new `name` adds a certificate next to the old one while you roll over.
- No secret: the private key stays with the job.
- Removing an entry from `certificates` deletes that certificate, so Entra ID stops trusting it.

### 8. API plus client app

A web client calls an API's scope. The API pre-authorizes the client, so users see no consent prompt.

```typescript
const ordersWeb = new AppRegistration('orders-web', {
  singlePageApplication: { redirectUris: ['https://orders.example.com/'] },
});

new AppRegistration('orders-api', {
  enableDefaultIdentifierUri: true,
  api: {
    oauth2PermissionScopes: [
      {
        id: 'c3d9e1f0-0000-4000-8000-000000000001',
        value: 'Orders.Read',
        type: 'User',
        enabled: true,
        adminConsentDisplayName: 'Read orders',
        adminConsentDescription: 'Read orders',
        userConsentDisplayName: 'Read your orders',
        userConsentDescription: 'Read your orders',
      },
    ],
  },
  preAuthorizedApplications: [
    {
      name: 'orders-web',
      clientId: ordersWeb.clientId,
      permissionIds: ['c3d9e1f0-0000-4000-8000-000000000001'],
    },
  ],
});
```

**Output** (each app's `getOutputs()`, keyed by its name):

```json
{
  "orders-web": {
    "tenantId": "<tenant id>",
    "clientId": "<client id>",
    "servicePrincipalId": "<service principal id>",
    "vaultSecrets": {},
    "applicationId": "<application id>",
    "roleGroups": {}
  },
  "orders-api": {
    "tenantId": "<tenant id>",
    "clientId": "<client id>",
    "servicePrincipalId": "<service principal id>",
    "vaultSecrets": {},
    "applicationId": "<application id>",
    "roleGroups": {}
  }
}
```

**What you get:**

- The API at `api://<client id>` with the scope `Orders.Read`.
- `orders-web` pre-authorized for that scope: its users get a token for `api://<client id>/Orders.Read` with no consent prompt.
- Create the client first: the API needs its `clientId`.

## ⚙️ Inputs

Only the inputs this component adds. The shared input `vaultInfo` is on the [Common inputs](../types.md) page. Inputs not listed here (`api`, `web`, `singlePageApplication`, `publicClient`, `requiredResourceAccesses`, `owners`, `featureTags`, `templateId` and others) pass to the `azuread` `Application` unchanged.

| Input | Type | Default | What it does |
|---|---|---|---|
| `info` | `{ displayName?, description?, notes?, … }` | display name and description `<stack>-<name>` | App details shown in Entra ID. |
| `signInAudience` | `Input<string>` | `'AzureADMyOrg'` | Who can sign in. The default is single tenant. |
| `preventDuplicateNames` | `Input<boolean>` | `true` | Fails if another app has the same display name. |
| `appRoles` | `ApplicationAppRole[]` | — | App roles. Declaring any forces `servicePrincipal.appRoleAssignmentRequired` to `true`. |
| `appRoles[].members` | `Input<string>[]` | — | Members of the role's group. Users or service principals only. |
| `optionalClaims` | `{ enableGroup; accessTokens?; idTokens?; saml2Tokens? }` | — | Optional claims. A claim is a name or a full claim object. `enableGroup` adds the `groups` claim to all three token types. |
| `groupMembershipClaims` | `Input<('None' \| 'SecurityGroup' \| 'DirectoryRole' \| 'ApplicationGroup' \| 'All')[]>` | with `optionalClaims.enableGroup`: `['ApplicationGroup']` when role assignment is required, else `['SecurityGroup']` | Which groups go into the `groups` claim. See [groupMembershipClaims](#-groupmembershipclaims). |
| `enableDefaultIdentifierUri` | `boolean` | off | Adds `api://<client id>` as an identifier URI. |
| `identifierUris` | `Input<string[]>` | — | Identifier URIs. They cannot refer to the app's own client id; use `enableDefaultIdentifierUri` for that. |
| `preAuthorizedApplications` | `{ name; clientId; permissionIds }[]` | — | Client apps that may call this app's API scopes with no consent prompt. |
| `federatedCredentials` | `{ name; issuer; subject; audiences? }` or `{ name; issuer; claimsMatchingExpression; audience? }`, as a list | — | Trusts tokens from an external identity provider (GitHub, AKS…). Audience default `api://AzureADTokenExchange`. |
| `enableClientSecret` | `boolean` | off | Creates a client secret on the app. |
| `clientSecretOptions` | `{ startDate?, endDate?, rotateWhenChanged? }` | — | Expiry and rotation of the client secret. Changing any of them replaces the secret. |
| `certificates` | `({ name } & ApplicationCertificateArgs)[]` | — | Public certificates the app signs in with, instead of a secret. |
| `servicePrincipal.enable` | `boolean` | `true` | `false` creates only the application. |
| `servicePrincipal.disablePassword` | `boolean` | `true` | `false` adds a service-principal password. |
| `servicePrincipal.appRoleAssignmentRequired` | `Input<boolean>` | — | Only assigned principals may sign in. Always `true` when `appRoles` is set. |
| `servicePrincipal.assignedGroupIds` | `Input<string>[]` | — | Groups assigned to the app's first app role, or to Entra ID's default access role when the app has no roles. |
| `servicePrincipal.*` | other `azuread` `ServicePrincipal` inputs | — | `accountEnabled`, `notificationEmailAddresses`, `preferredSingleSignOnMode`, `samlSingleSignOn`, `loginUrl`, `useExisting` and others, passed unchanged. |
| `roleAssignments` | `{ roleName; scope; … }[]` | — | Azure roles granted to the service principal, through [RoleAssignment](RoleAssignment.md). |
| `memberof` | `Input<{ objectId; displayName }>[]` | — | Entra ID groups the service principal joins. |

## 📤 Outputs

What `getOutputs()` returns.

| Property | Type | Notes |
|---|---|---|
| `tenantId` | `Output<string>` | |
| `clientId` | `Output<string>` | Client (application) id |
| `applicationId` | `Output<string>` | Resource id of the Entra application |
| `servicePrincipalId` | `Output<string> \| undefined` | Resource id of the service principal; `undefined` with `servicePrincipal.enable: false` |
| `vaultSecrets` | `Record<string, { id; vaultUrl; version }>` | One entry per vault secret; empty without `vaultInfo` |
| `roleGroups` | `Record<string, { objectId; displayName }>` | The group of each app role, keyed by the role's `value` |

The component also has the public properties `clientSecret` and `servicePrincipalPassword` (secret outputs, `undefined` when not created). They are not in `getOutputs()`.

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| Application `<stack>-<name>` | `azuread:Application` | always |
| Service principal | `azuread:ServicePrincipal` | unless `servicePrincipal.enable: false` |
| Client secret | `azuread:ApplicationPassword` | `enableClientSecret: true` |
| Certificate | `azuread:ApplicationCertificate` | one per `certificates` entry |
| Federated credential | `azuread:ApplicationFederatedIdentityCredential`, or `ApplicationFlexibleFederatedIdentityCredential` for a `claimsMatchingExpression` | one per `federatedCredentials` entry |
| Identifier URI `api://<client id>` | `azuread:ApplicationIdentifierUri` | `enableDefaultIdentifierUri: true` |
| Pre-authorized client | `azuread:ApplicationPreAuthorized` | one per `preAuthorizedApplications` entry |
| Service-principal password | `azuread:ServicePrincipalPassword` | `servicePrincipal.disablePassword: false` |
| App role group `ROL <STACK> <NAME>-<ROLE VALUE>` | [AzRole](AzRole.md) | one per enabled app role that allows `User` |
| App role assignment | `azuread:AppRoleAssignment` | one per app role group, and one per `servicePrincipal.assignedGroupIds` entry |
| Azure role assignment | [RoleAssignment](RoleAssignment.md) | one per `roleAssignments` entry |
| Group membership | `azuread:GroupMember` | one per `memberof` entry |
| Vault secrets `<name>-client-id`, `<name>-client-secret`, `<name>-principal-id`, `<name>-principal-secret` | Key Vault secret | `vaultInfo` is set; each secret only when its value exists |

## 🎭 App roles and their groups

Each enabled app role that users can hold gets one Entra ID group, built with [AzRole](AzRole.md). You manage who holds the role by managing the group.

![Each appRoles entry is checked: when it is enabled and allowedMemberTypes includes User, AppRegistration creates the group ROL <STACK> <NAME>-<VALUE>, returned in roleGroups, adds the role's members to it, and assigns the group the app role on the service principal, so a member's token carries the role value in its roles claim; an Application-only or disabled role gets no group and no assignment.](diagrams/app-role-groups.svg)

**Which roles get a group:**

| Role | Group? |
|---|---|
| Enabled (the default), `allowedMemberTypes` includes `'User'` | yes, one per role |
| `allowedMemberTypes: ['Application']` only | no: a group holds users, not applications |
| `enabled: false` | no: Entra ID refuses assignments to a disabled role |

**Group name.** `ROL <STACK> <NAME>-<ROLE VALUE>`, in upper case, where `<NAME>` is the component name. If the component name plus the role value already contains the stack name, the stack prefix is dropped: `ROL <NAME>-<ROLE VALUE>`.

| Stack | Component name | Role `value` | Group |
|---|---|---|---|
| `dev` | `billing-api` | `Reader` | `ROL DEV BILLING-API-READER` |
| `dev` | `hr-portal` | `Auditor` | `ROL DEV HR-PORTAL-AUDITOR` |
| `dev` | `devportal` | `Admin` | `ROL DEVPORTAL-ADMIN` (the name contains `dev`) |

**What to know:**

- The role's `members` join its group. Use users or service principals: Entra ID ignores nested groups in app role assignments.
- Each group is returned in `roleGroups[<role value>]`, with its `objectId` and `displayName`. Add more members elsewhere with that `objectId`.
- Declaring any app role forces `servicePrincipal.appRoleAssignmentRequired` to `true`. Only principals holding a role, or in a group assigned to the app, can sign in.
- `servicePrincipal.assignedGroupIds` are assigned to the **first** app role only, or to Entra ID's default access role when the app declares no roles. To give a group another role, add it to that role's group.
- The groups are not role-assignable and have no PIM. For PIM, create your own group with [AzRole](AzRole.md) and `enablePIM`.
- The groups outlive the service principal: recreating it does not delete them.
- [EntraIDResources](../EntraIDResources.md) `appRegistrations` passes `appRoles` to this component, so the same groups are created there.

## 👥 groupMembershipClaims

`groupMembershipClaims` tells Entra ID which of the user's groups go into the token's `groups` claim. Values, as [Microsoft describes them](https://learn.microsoft.com/en-us/entra/identity-platform/reference-microsoft-graph-app-manifest):

| Value | What goes into the `groups` claim |
|---|---|
| `'None'` | No groups |
| `'SecurityGroup'` | Security groups and Entra ID roles the user is a member of |
| `'DirectoryRole'` | Entra ID directory roles the user is a member of |
| `'ApplicationGroup'` | Only groups assigned to the application |
| `'All'` | Security groups, distribution groups and Entra ID directory roles the user is a member of |

**How the value is set:**

1. **Your value**, when you set `groupMembershipClaims`.
2. **The default**, when you leave it out and set `optionalClaims.enableGroup: true`: `['ApplicationGroup']` when role assignment is required (any app role, or `servicePrincipal.appRoleAssignmentRequired: true`), else `['SecurityGroup']`.
3. **Nothing**, when neither is set.

Setting `groupMembershipClaims` without `optionalClaims.enableGroup` adds no `groups` entry to `optionalClaims`. Entra ID drives the `groups` claim from `groupMembershipClaims`; the `groups` optional claim only changes how the values are written ([optional claims](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims)).

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any stack check | none | none — the component behaves the same on every stack |
| `servicePrincipal.enable: false` with `roleAssignments` | **throws** | **throws** |

## 🔐 Security and access

- **Identity:** the service principal is the identity other resources grant roles to.
- **Sign-in:** with `federatedCredentials` or `certificates` no secret is stored. A client secret exists only with `enableClientSecret`; a service-principal password only with `servicePrincipal.disablePassword: false`.
- **Encryption:** not applicable.
- **Secrets written to the vault** (only with `vaultInfo`): `<name>-client-id` always; `<name>-client-secret` with `enableClientSecret`; `<name>-principal-id` unless `servicePrincipal.enable: false`; `<name>-principal-secret` with `servicePrincipal.disablePassword: false`.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| One per enabled app role whose `allowedMemberTypes` includes `'User'` | `ROL <STACK> <NAME>-<ROLE VALUE>`, upper case (`ROL <NAME>-<ROLE VALUE>` if the name already contains the stack) | nothing | Entra app role `<role value>` on the app's service principal — an app role assignment, not an Azure role | `appRoles[].members` (users or service principals only) |
| — | The app's service principal | `memberof` | each `roleAssignments[].roleName` (`roleAssignments[].scope`) | set through `roleAssignments` and `memberof` |

**PIM and approval.** None. The app role groups are created with only `members` set, so they are not role-assignable and have no PIM policy.

## ⚠️ Gotchas and limits

- `servicePrincipal.enable: false` with a non-empty `roleAssignments` throws at construction: `AppRegistration '<name>' sets roleAssignments but servicePrincipal.enable is false.` The service principal is what every role is granted to.
- Entra ID ignores nested groups in app role assignments, so list users or service principals in `appRoles[].members`, not groups.
- Certificates, federated credentials, the default identifier URI and pre-authorized apps are deleted with the application. App role assignments, group memberships and the service-principal password are deleted with the service principal.
- `roleAssignments` (the Azure roles) are **not** deleted with the service principal.
- The app role groups outlive the service principal: recreating it does not delete them.
- A `deletedWith` resource option passed to the component is dropped, so deleting a parent resource (for example `Apim`) never deletes this app, its groups or its vault secrets.
- Changes to `tags` and `identifierUris` on the application are ignored after it is created.
- Two `roleAssignments` entries with the same `roleName` are allowed. The first keeps the name `<name>-<roleName>`; the next get `-2`, `-3`, ….

## 🔗 Reference

- Source: `src/azAd/AppRegistration.ts`
- Related: [AzRole](AzRole.md), [RoleAssignment](RoleAssignment.md), [EntraIDResources](../EntraIDResources.md), [InfraPulumiDeployer](InfraPulumiDeployer.md), [ReadOnlyAgentApp](ReadOnlyAgentApp.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
