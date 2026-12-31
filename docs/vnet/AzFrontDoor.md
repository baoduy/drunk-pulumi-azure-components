# AzFrontDoor

`AzFrontDoor` fronts a static origin (such as a storage account's static website) with Azure Front Door Standard/Premium: profile, endpoint, origin group and origin, route, a rule set (HTTPS redirect, 8-hour `index.html` cache, optional security headers and CORS), and custom domains with Front-Door-managed certificates. It is the replacement for the deprecated [AzCdn](AzCdn.md).

```typescript
import { AzFrontDoor } from '@drunk-pulumi/azure-components/vnet';
```

## 🚀 Usage

```typescript
import { AzFrontDoor } from '@drunk-pulumi/azure-components/vnet';

const site = new AzFrontDoor('site', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  endpoint: {
    originHost: 'stgaccount.z13.web.core.windows.net',
    domainNames: ['www.example.com'],
    cors: ['https://app.example.com'],
  },
});

export const siteHostName = site.getOutputs().endpoint.hostName;
```

- **Profile.** With no `existingProfile`, `AzFrontDoor` creates its own profile on `sku` (defaults to `Standard_AzureFrontDoor`). With `existingProfile` given, no profile is created — the endpoint is added to that profile's resource group instead.
- **Static websites.** `StorageAccount`'s `policies.staticWebsite` (`src/storage/StorageAccount.ts`) creates a child `AzFrontDoor` named `<name>-afd` once `policies.staticWebsite.endpoint` is set, deleted together with the storage account. The caller supplies `endpoint.originHost` directly (typically the storage account's static-website host) — `StorageAccount` does not derive it automatically — and `policies.staticWebsite.existingProfile` reuses another stack's Front Door profile and resource group.
- **Delivery rules.** Every route gets a fixed HTTPS-redirect rule and an 8-hour cache override for `index.html`; `endpoint.securityResponseHeaders` (only when non-empty) and `endpoint.cors` each add their own rule, in that order.
- **Custom domains.** Each entry in `endpoint.domainNames` gets an `AFDCustomDomain` with a Front-Door-managed certificate (`TLS12` minimum); `customDomains` on the component exposes the `hostName`, `validationToken` and `cnameTarget` so the caller can create the DNS `TXT`/`CNAME` records.
- `AzFrontDoor` creates no Entra ID group, grants no Azure role, and does not read `vaultInfo` — it has no role map.

## ⚠️ Gotchas & limits

- The route is explicitly made to depend on the origin, because Azure rejects a route whose origin group has no origin yet.
- The `index.html` cache rule uses `RouteConfigurationOverride`, not `CacheExpiration` — Azure Front Door does not accept a `CacheExpiration` action, so the override repeats the route's query-string and compression settings.
- Rule-set names strip everything but letters and digits from the component's name (`<name>Rules`), so two components whose names differ only by punctuation collide on the rule-set name.
- An empty `endpoint.securityResponseHeaders` object adds no rule at all (Azure rejects a rule with no actions).

## 🔗 Reference

- Generated API page: none yet (the docs generator has not written one).
- Related: [AzCdn](AzCdn.md) (the deprecated predecessor), [StorageAccount](../storage/StorageAccount.md) (static websites).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
