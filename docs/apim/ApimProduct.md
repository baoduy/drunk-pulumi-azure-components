# ApimProduct

Creates an API Management product and adds a policy built in code, a subscription whose two keys are generated and saved to Key Vault, and the [ApimApiSet](ApimApiSet.md)s published through it.

```typescript
import { ApimProduct } from '@drunk-pulumi/azure-components/apim/ApimProduct';
```

> **Status:** stable
> **Also created by:** [Apim](Apim.md) `products`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: a product with one subscription, its keys saved to the vault.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { ApimProduct } from '@drunk-pulumi/azure-components/apim/ApimProduct';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const product = new ApimProduct('public', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  serviceName: apim.resourceName,   // an Apim component, or the name of any APIM service
  subscriptionRequired: true,
});

export const outputs = product.getOutputs();
```

## 🏭 Production example

`ApimProduct` has no prd check. This example adds approval, a rate limit and an API set.

```typescript
new ApimProduct('partners', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,          // subscription keys are saved here
  serviceName: apim.resourceName,
  subscriptionRequired: true,       // set it: the default creates no subscription
  approvalRequired: true,
  subscriptionsLimit: 10,
  state: 'published',
  policyBuilder: (p) => p.setRateLimit({ calls: 1000, inSecond: 3600 }),
  apiSets: [
    {
      name: 'orders',
      apis: [{ name: 'orders-v1', apiVersion: 'v1', path: 'orders', serviceUrl: 'https://orders.example.com' }],
    },
  ],
});
```

## 🧩 Through AppResources / ResourceBuilder

[Apim](Apim.md) creates one product per `products` entry. It passes `rsGroup`, `groupRoles`, `serviceName` and its `vaultInfo` (an entry can set its own `vaultInfo`), and turns `enableDiagnostic` on when it has `logs.appInsight`. Through `AppResources`, put `products` inside `apim`.

```typescript
new Apim('apim', {
  ...rs.getOutputs(),
  disableSignIn: true,
  products: [
    {
      name: 'public',
      subscriptionRequired: true,
      apiSets: [{ name: 'orders', apis: [{ name: 'orders-v1', apiVersion: 'v1', path: 'orders' }] }],
    },
  ],
});
```

## ⚙️ Inputs

Only the inputs this component adds or changes. Shared inputs (`rsGroup`, `vaultInfo`) are on the [Common inputs](../types.md) page; `groupRoles` is accepted but not used. Every other `ProductArgs` input of `@pulumi/azure-native` (`state`, `terms`…) is passed to the product as is.

| Input | Type | Default | What it does |
|---|---|---|---|
| `serviceName` | `Input<string>` | required | The API Management service. |
| `productId` | `Input<string>` | the component name | Also the subscription scope and the product the API sets link to. |
| `displayName` / `description` | `Input<string>` | the component name | |
| `subscriptionRequired` | `boolean` | see Gotchas | `true` creates the subscription and its keys, and passes `true` to every API set. |
| `approvalRequired` | `boolean` | — | Sent only when `subscriptionRequired` is not `false`. |
| `subscriptionsLimit` | `number` | `5` | Sent only when `subscriptionRequired` is not `false`. |
| `policyBuilder` | `(p: ApimPolicyBuilder) => ApimPolicyBuilder` | — | Builds the product policy; the builder is described on the [ApimApi](ApimApi.md) page. |
| `enableDiagnostic` | `boolean` | — | Passed to every API set and so to every API. |
| `apiSets` | `ApimApiSetType[]` | — | One [ApimApiSet](ApimApiSet.md) per entry, each needing a `name`. `serviceName`, `productId`, `subscriptionRequired` and `enableDiagnostic` come from the product. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |
| `vaultSecrets` | `Output<string>[]` | Public property, not in `getOutputs()`: names of the secrets written to the vault, when there are any |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `apimanagement:Product` | always |
| `<name>-policy` | `apimanagement:ProductPolicy` | `policyBuilder` is set |
| `apim-<name>-sub-primary`, `apim-<name>-sub-secondary` | `RandomPassword` (50 characters, new value each calendar year) | `subscriptionRequired: true` |
| `<name>-sub` | `apimanagement:Subscription` (active, scope `/products/<productId>`) | `subscriptionRequired: true` |
| Vault secrets `apim-<name>-sub-primary`, `apim-<name>-sub-secondary` | Key Vault secret | `subscriptionRequired: true` and `vaultInfo` is set |
| one [ApimApiSet](ApimApiSet.md) per entry | `ApimApiSet` (deleted with the product) | `apiSets` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none — `ApimProduct` behaves the same on every stack |

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** `apim-<name>-sub-primary` and `apim-<name>-sub-secondary`, the subscription's primary and secondary keys. Without `vaultInfo` the keys are still set on the subscription but saved nowhere else.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- Leaving `subscriptionRequired` out gives a product that requires a subscription (`subscriptionRequired: true` on the product, `subscriptionsLimit: 5`) but creates no subscription and no keys, and passes nothing down to the API sets. Set `subscriptionRequired: true` yourself to get the subscription.
- The subscription keys are regenerated on the first deployment of each calendar year (`RandomPassword` policy `yearly`), which changes the keys callers use.

## 🔗 Reference

- Source: `src/apim/ApimProduct.ts`
- Related: [Apim](Apim.md), [ApimApiSet](ApimApiSet.md), [ApimApi](ApimApi.md) (policy builder)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
