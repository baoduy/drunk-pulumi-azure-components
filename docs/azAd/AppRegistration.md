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

`ResourceBuilder.defaultAppIdentityCreate` also creates one, and adds its service principal to the builder's env group and the vault group named by `memberof` (default `'readOnly'`). It is deprecated: use `EntraIDResources` instead.

[Apim](../apim/Apim.md), [AzKubernetes](../aks/AzKubernetes.md), [InfraPulumiDeployer](InfraPulumiDeployer.md) and the `CloudflareAzIdentity` helper create their own app with this component.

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
| `groupMembershipClaims` | `Input<string[]>` | with `optionalClaims.enableGroup`: `['ApplicationGroup']` when role assignment is required, else `['SecurityGroup']` | Which groups go into the `groups` claim. |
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
- Related: [AzRole](AzRole.md), [RoleAssignment](RoleAssignment.md), [EntraIDResources](../EntraIDResources.md), [InfraPulumiDeployer](InfraPulumiDeployer.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
