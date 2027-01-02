# Apim

Creates an Azure API Management service, on `Consumption` unless you pick a tier, and adds the pieces around it: TLS 1.0/1.1 and SSL 3.0 turned off on the backend, an optional Entra ID sign-in provider, private endpoint or VNet injection, gateway logs, an Application Insights logger, products, and role grants for the service's own identity.

```typescript
import { Apim } from '@drunk-pulumi/azure-components/apim';
```

> **Status:** stable
> **Also created by:** `AppResources.apim`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: a `Consumption` service with no sign-in provider.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { Apim } from '@drunk-pulumi/azure-components/apim';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const apim = new Apim('apim', {
  rsGroup: rs.rsGroup.getOutputs(),
  disableSignIn: true,
});

export const outputs = apim.getOutputs();
```

**Output:**

```json
{
  "id": "<resource id>",
  "resourceName": "<service name>",
  "resourceGroupName": "<resource group name>",
  "outboundPublicIPAddresses": [
    "<outbound public IP address>"
  ]
}
```

## 🏭 Production example

`Apim` has no prd check that throws or warns. On a prd stack the only difference is the default zones (see dev vs prd below). The comments mark the settings you usually want there.

```typescript
const rs = new ResourceBuilder('my-stack', {
  vaultCreate: {},
  logsCreate: { workspace: { enabled: true, appInsightEnabled: true } },
});

const apim = new Apim('apim', {
  ...rs.getOutputs(),                         // rsGroup, vaultInfo, defaultUAssignedId, logs…
  sku: { name: 'Premium', capacity: 1 },      // prd: zones 1, 2 and 3 by default on Premium
  disableSignIn: false,                       // Entra ID sign-in for the developer portal
  enableResourceIdentity: true,               // system identity, needed for `permissions`
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // public network access Disabled
  logWorkspace: { id: '<log analytics workspace id>' },     // GatewayLogs diagnostic setting
  products: [{ name: 'public', subscriptionRequired: true }],
  permissions: [
    {
      roleNames: ['Azure Service Bus Data Sender'],
      resource: { id: '<service bus id>', resourceName: 'bus', resourceGroupName: 'rg' },
    },
  ],
});
```

**Output** of `apim.getOutputs()`:

```json
{
  "id": "<resource id>",
  "resourceName": "<service name>",
  "resourceGroupName": "<resource group name>",
  "outboundPublicIPAddresses": [
    "<outbound public IP address>"
  ]
}
```

## 🧩 Through AppResources / ResourceBuilder

`AppResources` creates the service when you set `apim`. `sku` and `disableSignIn` are required there; the rest of `AppResources`' own inputs (`rsGroup`, `groupRoles`, the shared `network`…) flow in, and its vault is passed as `vaultInfo`. The service is named `apim.name`, or the `AppResources` name when it is omitted.

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  apim: { sku: { name: 'Developer', capacity: 1 }, disableSignIn: true },
});
```

**Output** (the service's entry of the `AppResources` outputs):

```json
{
  "apim": {
    "id": "<resource id>",
    "resourceName": "<service name>",
    "resourceGroupName": "<resource group name>",
    "outboundPublicIPAddresses": [
      "<outbound public IP address>"
    ]
  }
}
```

## ⚙️ Inputs

Only the inputs this component adds or changes. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`) are on the [Common inputs](../types.md) page. Every other `ApiManagementServiceArgs` input of `@pulumi/azure-native` (`zones`, `apiVersionConstraint`, `notificationSenderEmail`…) is passed to the service as is.

| Input | Type | Default | What it does |
|---|---|---|---|
| `disableSignIn` | `boolean` | required | `false` creates the Entra ID sign-in provider (see Security and access below); `true` creates none. |
| `sku` | `{ name: SkuType \| 'PremiumV2'; capacity }` | `{ name: 'Consumption', capacity: 0 }` | The pricing tier. Also decides `zones` and `additionalLocations` (below). |
| `zones` | `string[]` | prd: `['1','2','3']` on `Premium`, `StandardV2`, `PremiumV2` | Dropped on `Basic` and `Consumption`. On `Premium`, `StandardV2` and `PremiumV2` your value wins, else a prd stack gets 3 zones. Any other tier keeps your value. |
| `additionalLocations` | `AdditionalLocationArgs[]` | — | Used on `Premium` only; each location gets the service `sku` and the same zones rule. Dropped on every other tier. |
| `publisherName` | `string` | the Pulumi organization | |
| `publisherEmail` | `string` | `'apimgmt-noreply@mail.windowsazure.com'` | `notificationSenderEmail` has the same default. |
| `apiVersionConstraint` | `ApiVersionConstraintArgs` | `{ minApiVersion: '2019-12-01' }` | |
| `customProperties` | see Gotchas below | — | Merged over the defaults: HTTP/2 on; SSL 3.0, TLS 1.0 and TLS 1.1 to the backend off. |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint (`azApi`) and sets public network access to `Disabled`. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public network access `Enabled` even with `privateLink`. |
| `network.vnetRules` | `{ subnetId }[]` | — | Injects the service into the first subnet in the list, in `External` mode. An empty list means no VNet. |
| `network.internal` | `boolean` | `false` | With `vnetRules`, uses `Internal` mode instead of `External`. |
| `hostnameConfigurations` | `{ hostName; cert; negotiateClientCertificate?; defaultSslBinding? }[]` | `[]` | Custom `Proxy` hostnames. A vault cert (`{ vaultCertName, version? }`) binds by Key Vault reference; a file (`{ certificatePath, certificatePassword? }`) or base64 PFX (`{ encodedCertificate, certificatePassword? }`) is uploaded. |
| `certificates.caCerts` / `.rootCerts` | same cert shapes | — | Uploaded to the `CertificateAuthority` / `Root` store. A vault cert is read from the vault as a secret at deploy time. |
| `logs.appInsight` | `AppInsightInputs` | — | Creates an Application Insights logger with id `<service name>-appInsight`. Products and APIs under this service turn on their diagnostics only when it is set. |
| `logWorkspace` / `logStorage` | `{ id }` | — | Sends the `GatewayLogs` category to a Log Analytics workspace and/or storage account. `logCategories` / `metricCategories` replace the defaults. |
| `permissions` | `{ roleNames: string[]; resource: ResourceInputs }[]` | — | Grants each role to the service's system-assigned identity at `resource.id`. |
| `products` | `ApimProductType[]` | — | Creates one [ApimProduct](ApimProduct.md) per entry, each needing a `name`. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id |
| `resourceName` | `Output<string>` | Service name; pass it as `serviceName` to [ApimProduct](ApimProduct.md), [ApimApiSet](ApimApiSet.md) and [ApimApi](ApimApi.md) |
| `resourceGroupName` | `Output<string>` | |
| `outboundPublicIPAddresses` | `Output<string[]>` | The service's outbound public IPs |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `apimanagement:ApiManagementService` | always (`deleteBeforeReplace`) |
| `<name>-diag` | `monitor:DiagnosticSetting` | `logWorkspace.id` or `logStorage.id` is set |
| `<name>-apim` [AppRegistration](../azAd/AppRegistration.md) | Entra ID app + service principal | `disableSignIn: false` |
| `<name>` identity provider | `apimanagement:IdentityProvider` (`aad`) | `disableSignIn: false` |
| `<name>` [PrivateEndpoint](../vnet/PrivateEndpoint.md) | `PrivateEndpoint` | `network.privateLink` is set |
| `<name>-insight` | `apimanagement:Logger` | `logs.appInsight` is set |
| one [ApimProduct](ApimProduct.md) per entry | `ApimProduct` | `products` is set |
| one role assignment per role | `authorization:RoleAssignment` | `permissions` is set and the service has a system-assigned identity |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Default `zones` on `Premium`, `StandardV2`, `PremiumV2` | none | `['1','2','3']` (also for each `additionalLocations` entry) |
| Public network access | `Enabled` unless `privateLink` | same — no check throws or warns |

## 🔐 Security and access

- **Identity:** `enableResourceIdentity` gives a system-assigned identity; `defaultUAssignedId` adds that user-assigned identity. With both, the service gets `SystemAssigned, UserAssigned`. With neither, it has no identity.
- **Key Vault hostnames:** a vault-referenced hostname certificate is read with `defaultUAssignedId`'s client id, so set `defaultUAssignedId` and give that identity read access to the vault's secrets. The reference points at the vault's `secrets/<vaultCertName>`.
- **Encryption:** no customer-managed key.
- **Sign-in:** with `disableSignIn: false`, the AppRegistration `<name>-apim` gets a client secret, and the identity provider lets only the current tenant sign in. The AppRegistration writes its client id and secret to `vaultInfo` — see [AppRegistration](../azAd/AppRegistration.md) for the secret names.
- **Secrets written to the vault:** none by `Apim` itself. Each product with a subscription writes its keys (see [ApimProduct](ApimProduct.md)).

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | the service's system-assigned identity | nothing | each `permissions[].roleNames` entry (`permissions[].resource`) — none by default | `permissions` |

## ⚠️ Gotchas and limits

- `permissions` uses the service's system-assigned principal. With only `defaultUAssignedId` (no `enableResourceIdentity`), or no identity at all, the grants are skipped without an error.
- `permissions` role assignments are kept in Azure when they are removed from the stack (`retainOnDelete`).
- `disableSignIn: true` only skips the Entra ID provider. It does not turn off self-service sign-up on the developer portal: that code is commented out.
- The Entra ID AppRegistration is not deleted with the service: Entra keeps the app and its vault secrets when the APIM service is deleted.
- Only `network.vnetRules[0]` is used. `network.ipRules`, `defaultAction`, `bypass` and `allowAllInbound` are ignored.
- `customProperties` is typed `string[]`, but the code spreads it into an object of property name → value. Pass an object such as `{ 'Microsoft.WindowsAzure.ApiManagement.Gateway.Protocols.Server.Http2': 'false' }` with a cast; an array adds keys `'0'`, `'1'`… instead.
- A vault hostname certificate without `vaultInfo` fails at deploy time.
- `Consumption` and `Basic` never get zones, even when you pass them.

## 🔗 Reference

- Source: `src/apim/Apim.ts`
- Related: [ApimProduct](ApimProduct.md), [ApimApiSet](ApimApiSet.md), [ApimApi](ApimApi.md), [AppRegistration](../azAd/AppRegistration.md), [PrivateEndpoint](../vnet/PrivateEndpoint.md), [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
