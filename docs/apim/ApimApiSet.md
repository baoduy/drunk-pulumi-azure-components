# ApimApiSet

Creates an API Management version set and one [ApimApi](ApimApi.md) per version in it, passing the service, product, subscription and diagnostic settings down to every API.

```typescript
import { ApimApiSet } from '@drunk-pulumi/azure-components/apim/ApimApiSet';
```

> **Status:** stable
> **Also created by:** [ApimProduct](ApimProduct.md) `apiSets` (and so [Apim](Apim.md) `products`)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: two versions of one API, told apart by a path segment (`/orders/v1`, `/orders/v2`).

```typescript
import { ApimApiSet } from '@drunk-pulumi/azure-components/apim/ApimApiSet';

const set = new ApimApiSet('orders', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  serviceName: apim.resourceName,          // an Apim component, or the name of any APIM service
  apis: [
    { name: 'orders-v1', apiVersion: 'v1', path: 'orders', serviceUrl: 'https://orders.example.com' },
    { name: 'orders-v2', apiVersion: 'v2', path: 'orders', serviceUrl: 'https://orders.example.com' },
  ],
});

export const outputs = set.getOutputs();
```

## 🏭 Production example

`ApimApiSet` has no prd check. This example uses header versioning, a product link and a subscription key, and builds its API with the proxy helper below.

```typescript
import { apimHelpers } from '@drunk-pulumi/azure-components/apim';

new ApimApiSet('hooks', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  serviceName: apim.resourceName,
  productId: 'public',          // every API in the set joins this product
  subscriptionRequired: true,   // set it here: it replaces each API's own value
  versioningScheme: 'Header',
  versionHeaderName: 'api-version',
  apis: [
    apimHelpers.createProxyApi({
      name: 'hook-delivery',
      apiVersion: 'v1',
      path: 'hooks',
      targetUrlHeaderKey: 'x-target-url',
      subscriptionKeyParameterNames: { header: 'x-hook-key' },
    }),
  ],
});
```

### Proxy API helper

`apimHelpers.createProxyApi` returns one `apis` entry for an API that forwards each `POST /` to the URL the caller puts in a header. You give `name`, `apiVersion`, `path`, `targetUrlHeaderKey` and, optionally, `apiRevision` and `subscriptionKeyParameterNames`. The entry has:

- one `POST` operation on `/` that returns 200;
- a placeholder `serviceUrl` (`https://<name>-hook-delivery.local`), replaced per request by the policy;
- a policy that returns 401 when the `targetUrlHeaderKey` header is missing, sets the backend to that header's value, and removes the subscription key header (`subscriptionKeyParameterNames.header`, else `x-apim-header`) before forwarding;
- `subscriptionRequired` set when `subscriptionKeyParameterNames` is given — but inside an `ApimApiSet` the set's `subscriptionRequired` replaces it (see Gotchas).

## 🧩 Through AppResources / ResourceBuilder

Neither creates a version set directly. An [ApimProduct](ApimProduct.md) creates one per `apiSets` entry, passing `rsGroup`, `serviceName`, its product id, `subscriptionRequired` and `enableDiagnostic`:

```typescript
new ApimProduct('public', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  serviceName: apim.resourceName,
  subscriptionRequired: true,
  apiSets: [{ name: 'orders', apis: [{ name: 'orders-v1', apiVersion: 'v1', path: 'orders' }] }],
});
```

## ⚙️ Inputs

Only the inputs this component adds or changes. Shared inputs (`rsGroup`) are on the [Common inputs](../types.md) page; `groupRoles` and `vaultInfo` are accepted but not used. Every other `ApiVersionSetArgs` input of `@pulumi/azure-native` (`versionHeaderName`, `versionQueryName`…) is passed to the version set as is.

| Input | Type | Default | What it does |
|---|---|---|---|
| `serviceName` | `Input<string>` | required | The API Management service. |
| `apis` | `ApimApiType[]` | required | One [ApimApi](ApimApi.md) per entry, each needing a `name`. An entry takes the `ApimApi` inputs except `rsGroup`, `serviceName`, `productId` and `enableDiagnostic`, which come from the set. |
| `versionSetId` | `Input<string>` | the component name | |
| `displayName` / `description` | `Input<string>` | the component name | |
| `versioningScheme` | `VersioningScheme` | `'Segment'` | `Segment`, `Header` or `Query`. `Header` needs `versionHeaderName`, `Query` needs `versionQueryName`. |
| `productId` | `Input<string>` | — | Links every API in the set to this product. |
| `subscriptionRequired` | `boolean` | — | Passed to every API, replacing the API's own value. |
| `enableDiagnostic` | `boolean` | — | Passed to every API (see [ApimApi](ApimApi.md)). |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id of the version set |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `apimanagement:ApiVersionSet` | always |
| one [ApimApi](ApimApi.md) per entry, named by its `name` | `ApimApi` (deleted with the version set) | `apis` is not empty |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none — `ApimApiSet` behaves the same on every stack |

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- `subscriptionRequired` on the set always replaces the value on each API, even when the set leaves it unset. A `createProxyApi` entry with `subscriptionKeyParameterNames` ends up with `subscriptionRequired` unset unless the set sets it.
- The APIs are named by their own `name`, not prefixed by the set name, so two sets on one stack cannot both hold an API called `orders-v1`.

## 🔗 Reference

- Source: `src/apim/ApimApiSet.ts`, `src/apim/helpers.ts`
- Related: [ApimApi](ApimApi.md), [ApimProduct](ApimProduct.md), [Apim](Apim.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
