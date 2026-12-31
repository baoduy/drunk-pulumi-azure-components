# AzCdn

Puts a classic Azure CDN profile and endpoint in front of a static origin, such as a storage account's static website, with delivery rules (HTTPS redirect, 8-hour `index.html` cache, optional security headers and CORS) and custom domains with managed HTTPS.

```typescript
import { AzCdn } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** deprecated — use [AzFrontDoor](AzFrontDoor.md) instead. Classic Azure CDN Standard from Microsoft retires on 30 Sep 2027.
> **Also created by:** standalone only

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { AzCdn } from '@drunk-pulumi/azure-components/vnet';

const cdn = new AzCdn('legacy-site', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  endpoint: { originHost: 'stgaccount.z13.web.core.windows.net' },
});

export const outputs = cdn.getOutputs();
```

## 🏭 Production example

`AzCdn` has no prd check. A site with a custom domain and an identity that can read the vault:

```typescript
const cdn = new AzCdn('legacy-site', {
  ...rs.getOutputs(),                  // rsGroup, vaultInfo, defaultUAssignedId…
  enableResourceIdentity: true,        // system identity joins the vault readOnly group
  endpoint: {
    originHost: 'stgaccount.z13.web.core.windows.net',
    domainNames: ['www.example.com'],  // managed HTTPS turned on per domain
    securityResponseHeaders: { 'X-Content-Type-Options': 'nosniff' },
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`) are on the [Common inputs](../types.md) page. `groupRoles` is accepted but not used.

| Input | Type | Default | What it does |
|---|---|---|---|
| `endpoint.originHost` | `Input<string>` | required | Host name of the single origin, also sent as the origin host header. |
| `endpoint.domainNames` | `string[]` | — | One custom domain per entry, each with managed HTTPS turned on. |
| `endpoint.cors` | `string[]` | — | One rule per origin: a request whose `Origin` header contains it gets `Access-Control-Allow-Origin` set to it. |
| `endpoint.securityResponseHeaders` | `Record<string, string>` | — | One rule that overwrites each header on every response. |
| `existingProfile` | `{ resourceName }` | — | Adds the endpoint to this profile instead of creating one. `rsGroup` must then be that profile's resource group. |
| `sku` | `Input<SkuName \| string>` | `'Standard_Microsoft'` | Profile SKU. Ignored with `existingProfile`. |
| `enableResourceIdentity` | `boolean` | — | Gives the profile a system-assigned identity and adds it to the vault's readOnly group. Ignored with `existingProfile`. |
| `defaultUAssignedId` | `UserAssignedIdentityInputs` | — | Adds this user-assigned identity to the profile. Ignored with `existingProfile`. |

## 📤 Outputs

What `getOutputs()` returns. All three are also public properties.

| Property | Type | Notes |
|---|---|---|
| `profile` | `Output<{ resourceName; id }> \| undefined` | `undefined` with `existingProfile` |
| `endpoint` | `Output<{ resourceName; id }>` | |
| `rsGroup` | `Output<{ resourceGroupName; location }>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>-pfl` | `cdn:Profile` | no `existingProfile` |
| `<name>-endpoint` | `cdn:Endpoint` | always |
| `<name>-<domain>` | `cdn:CustomDomain` | one per `domainNames` entry |
| `<name>-<domain>` | `CdnHttpsEnable` (dynamic resource from `@drunk-pulumi/azure-providers`) | one per `domainNames` entry — turns on the domain's managed HTTPS |
| Vault readOnly group membership for the profile identity | Entra ID group member | a profile is created, `enableResourceIdentity` is true, and `vaultInfo` has its own groups |

**The endpoint** allows HTTP and HTTPS, ignores query strings when caching, uses `GeneralWebDelivery` and compresses text, HTML, XML, CSS and JavaScript.

**The delivery rules**, in this order: `enforceHttps` redirects HTTP to HTTPS (302 `Found`); `indexCache` caches any URL whose file name contains `index.html` for 8 hours; then `defaultResponseHeaders`; then one `allowsCors<n>` rule per `cors` entry.

## 🌍 dev vs prd

`AzCdn` behaves the same in every stack: no check throws or warns on prd.

## 🔐 Security and access

- **Identity:** `enableResourceIdentity` gives the profile a system-assigned identity; `defaultUAssignedId` adds that user-assigned identity. With both, the profile gets `SystemAssigned, UserAssigned`. No identity with `existingProfile`.
- **Encryption:** managed HTTPS on each custom domain.
- **Secrets written to the vault:** none.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | The profile's system-assigned identity | The vault's readOnly group (`vaultInfo`) | none — `AzCdn` grants no Azure role itself | `enableResourceIdentity`, only when the profile is created here |

## ⚠️ Gotchas and limits

- Deprecated: classic Azure CDN Standard from Microsoft retires on 30 Sep 2027. Use [AzFrontDoor](AzFrontDoor.md) for new sites.
- With `existingProfile`, no profile, identity or vault membership is created, even with `enableResourceIdentity: true`.
- Only the system-assigned identity joins the vault's readOnly group. A `defaultUAssignedId` is added to the profile but not to any group.
- The endpoint itself accepts plain HTTP; only the `enforceHttps` rule moves requests to HTTPS.
- An empty `securityResponseHeaders` object still adds a `defaultResponseHeaders` rule, with no actions. [AzFrontDoor](AzFrontDoor.md) skips it.
- The rule order is fixed; you cannot reorder or add rules through the component.

## 🔗 Reference

- Source: `src/vnet/AzCdn.ts`
- Replacement: [AzFrontDoor](AzFrontDoor.md). Related: [StorageAccount](../storage/StorageAccount.md), [KeyVault](../vault/KeyVault.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
