# AzCdn

`AzCdn` is deprecated: classic Azure CDN Standard from Microsoft retires 30 Sep 2027. Use [AzFrontDoor](AzFrontDoor.md) instead. `AzCdn` fronts a static origin (such as a storage account's static website) with a CDN profile, endpoint, delivery rules (HTTPS redirect, `index.html` caching, optional CORS/security headers) and custom domains with managed HTTPS.

```typescript
import { AzCdn } from '@drunk-pulumi/azure-components/vnet';
```

## 🚀 Usage

```typescript
import { AzCdn } from '@drunk-pulumi/azure-components/vnet';

const cdn = new AzCdn('legacy-site', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  endpoint: {
    originHost: 'stgaccount.z13.web.core.windows.net',
    domainNames: ['www.example.com'],
  },
  enableResourceIdentity: true,
});

export const cdnEndpoint = cdn.getOutputs().endpoint;
```

- **Profile.** With no `existingProfile`, `AzCdn` creates its own CDN profile on `sku` (defaults to `Standard_Microsoft`). With `existingProfile` given, no profile, identity, or vault membership is created at all — only the endpoint is added to that profile.
- **Delivery rules.** Every endpoint gets a fixed HTTPS-redirect rule and an 8-hour cache rule for `index.html`; `endpoint.securityResponseHeaders` and `endpoint.cors` each add their own rule, in that order. The endpoint itself allows both HTTP and HTTPS traffic — the redirect rule is what forces HTTPS at request time.
- **Custom domains.** Each entry in `endpoint.domainNames` gets its own `CustomDomain` plus a `CdnHttpsEnable` dynamic resource that turns on the domain's managed HTTPS certificate.
- **Identity.** `enableResourceIdentity` and/or `defaultUAssignedId` give the CDN profile a system- and/or user-assigned identity, used to read its custom-domain certificates from `vaultInfo`.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | The CDN profile's identity | Vault readOnly group (`vaultInfo`), only when a profile is created here | none: `AzCdn` grants no Azure role itself, only vault group membership | `enableResourceIdentity` (and/or `defaultUAssignedId`) |

**PIM and approval.** None: `AzCdn` sets no PIM policy.

## ⚠️ Gotchas & limits

- Deprecated: classic Azure CDN Standard from Microsoft retires 30 Sep 2027. Use [AzFrontDoor](AzFrontDoor.md) for new static origins.
- `existingProfile` skips profile creation entirely, so the identity and its vault readOnly membership are never created — even with `enableResourceIdentity: true`.
- The delivery rule order is fixed (HTTPS redirect, then `index.html` cache, then response headers, then CORS); you cannot reorder it.
- An empty `endpoint.domainNames` adds no custom domain and no certificate.

## 🔗 Reference

- Generated API page: [AzCdn](AzCdn.md).
- Replacement: [AzFrontDoor](AzFrontDoor.md). Related: [StorageAccount](../storage/StorageAccount.md), [KeyVault](../vault/KeyVault.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
