# AzFrontDoor

Puts Azure Front Door Standard/Premium in front of a static origin, such as a storage account's static website: profile, endpoint, origin group, origin, route, a rule set (HTTPS redirect, 8-hour `index.html` cache, optional security headers and CORS), and custom domains with Front-Door-managed certificates. It replaces the deprecated [AzCdn](AzCdn.md).

```typescript
import { AzFrontDoor } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** stable
> **Also created by:** [StorageAccount](../storage/StorageAccount.md) `policies.staticWebsite.endpoint` (and so `AppResources.storageAccount`)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { AzFrontDoor } from '@drunk-pulumi/azure-components/vnet';

const site = new AzFrontDoor('site', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  endpoint: { originHost: 'stgaccount.z13.web.core.windows.net' },
});

export const outputs = site.getOutputs();
```

## 🏭 Production example

`AzFrontDoor` has no prd check. A site with a custom domain, CORS and security headers, on a shared profile:

```typescript
const site = new AzFrontDoor('site', {
  rsGroup: { resourceGroupName: 'rg-shared-afd', location: 'eastus' }, // the profile's resource group
  existingProfile: { resourceName: 'shared-afd-pfl' },                 // reuse one profile for many sites
  endpoint: {
    originHost: 'stgaccount.z13.web.core.windows.net',
    domainNames: ['www.example.com'],                                  // managed certificate, TLS 1.2
    cors: ['https://app.example.com'],
    securityResponseHeaders: {
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      'X-Content-Type-Options': 'nosniff',
    },
  },
});

// DNS records for each custom domain, made by the caller
export const domains = site.customDomains;
```

## 🧩 Through AppResources / ResourceBuilder

[StorageAccount](../storage/StorageAccount.md) creates an `AzFrontDoor` named `<storage name>-afd` when `policies.staticWebsite.endpoint` is set, after the static website is turned on, and it is deleted with the storage account. You give `endpoint.originHost` yourself: the storage account does not fill it in. `policies.staticWebsite.existingProfile` (`{ id, resourceName, rsGroup }`) reuses another Front Door profile, and the endpoint then goes in that profile's resource group.

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  storageAccount: {
    policies: {
      staticWebsite: {
        enabled: true,
        endpoint: { originHost: 'stgaccount.z13.web.core.windows.net', domainNames: ['www.example.com'] },
      },
    },
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. `rsGroup` is on the [Common inputs](../types.md) page. `vaultInfo` and `groupRoles` are accepted but not used.

| Input | Type | Default | What it does |
|---|---|---|---|
| `endpoint.originHost` | `Input<string>` | required | Host name of the origin. Also sent as the origin host header, over HTTPS on port 443 with the certificate name checked. |
| `endpoint.domainNames` | `string[]` | — | One custom domain per entry, with a Front-Door-managed certificate and TLS 1.2 minimum, attached to the route. |
| `endpoint.cors` | `string[]` | — | One rule per origin: a request whose `Origin` header contains it gets `Access-Control-Allow-Origin` set to it. |
| `endpoint.securityResponseHeaders` | `Record<string, string>` | — | One rule that overwrites each header on every response. An empty object adds no rule. |
| `existingProfile` | `{ resourceName }` | — | Adds the endpoint to this profile instead of creating one. `rsGroup` must then be that profile's resource group. |
| `sku` | `Input<SkuName \| string>` | `'Standard_AzureFrontDoor'` | Profile SKU. Ignored with `existingProfile`. |

## 📤 Outputs

What `getOutputs()` returns. All four are also public properties.

| Property | Type | Notes |
|---|---|---|
| `profile` | `Output<{ resourceName; id }> \| undefined` | `undefined` with `existingProfile` |
| `endpoint` | `Output<{ resourceName; id; hostName }>` | `hostName` is the `*.azurefd.net` name |
| `customDomains` | `{ hostName; validationToken; cnameTarget }[]` | One per `domainNames` entry. Create a TXT record `_dnsauth.<hostName>` with `validationToken` and a CNAME `hostName` → `cnameTarget`. |
| `rsGroup` | `Output<{ resourceGroupName; location }>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>-pfl` | `cdn:Profile` | no `existingProfile` |
| `<name>-endpoint` | `cdn:AFDEndpoint` | always, enabled |
| `<name>-origins` | `cdn:AFDOriginGroup` | always, no health probe |
| `<name>-origin` | `cdn:AFDOrigin` | always |
| `<name>-rules` rule set `<name letters and digits>Rules` | `cdn:RuleSet` | always |
| `enforceHttps`, `indexCache` rules | `cdn:Rule` | always |
| `defaultResponseHeaders` rule | `cdn:Rule` | `securityResponseHeaders` has at least one header |
| `allowsCors1`, `allowsCors2`… rules | `cdn:Rule` | one per `cors` entry |
| `<name>-<domain>` | `cdn:AFDCustomDomain` | one per `domainNames` entry |
| `<name>-route` | `cdn:Route` | always, after the origin |

**The route** matches `/*`, accepts HTTP and HTTPS, forwards to the origin over HTTPS only, is linked to the endpoint's default domain, ignores query strings when caching and compresses text, HTML, XML, CSS and JavaScript.

**The rules**, in this order: `enforceHttps` redirects HTTP to HTTPS (302 `Found`); `indexCache` caches any URL whose file name contains `index.html` for 8 hours; then the headers rule; then the CORS rules.

## 🌍 dev vs prd

`AzFrontDoor` behaves the same in every stack: no check throws or warns on prd.

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** TLS 1.2 minimum on custom domains, with Front-Door-managed certificates.
- **Secrets written to the vault:** none; `vaultInfo` is not read.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- The DNS records for custom domains are not created: use the `customDomains` output (for example with [DnsZone](DnsZone.md)).
- The rule-set name keeps only the letters and digits of the component name (`<name>Rules`), so two components whose names differ only by punctuation, on the same profile, get the same rule-set name.
- The `index.html` rule uses a route configuration override, not a cache expiration action, because Front Door does not accept `CacheExpiration`. The override repeats the route's query-string and compression settings.
- The rule order is fixed; you cannot reorder or add rules through the component.

## 🔗 Reference

- Source: `src/vnet/AzFrontDoor.ts`
- Related: [AzCdn](AzCdn.md) (deprecated predecessor), [StorageAccount](../storage/StorageAccount.md) (static websites), [DnsZone](DnsZone.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
