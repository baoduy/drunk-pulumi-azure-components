# AppCert

`AppCert` orders an App Service domain-validated SSL certificate (single domain or wildcard) with auto-renew on, and, given a vault, puts the issued certificate into Key Vault and lets Azure's certificate service write to that vault.

```typescript
import { AppCert } from '@drunk-pulumi/azure-components/app';
```

> **Status:** stable
> **Also created by:** `AppResources.appCert`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { AppCert } from '@drunk-pulumi/azure-components/app';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const cert = new AppCert('my-cert', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo, // the issued certificate goes into this vault
  productType: 'Standard',
  domain: 'example.com',
});

export const domainVerificationToken = cert.domainVerificationToken;
```

## 🏭 Production example

`AppCert` has no prd-only checks; the same inputs pass in every stack. A wildcard certificate with a larger key:

```typescript
const cert = new AppCert('my-cert', {
  ...rs.getOutputs(),     // rsGroup, vaultInfo…
  productType: 'WildCard', // CN=*.example.com
  domain: 'example.com',
  keySize: 4096,
});
```

## 🧩 Through AppResources / ResourceBuilder

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  appCert: { name: 'my-cert', productType: 'Standard', domain: 'example.com' },
});
```

`AppResources` passes its own resource group and the vault it uses; `name` defaults to the `AppResources` name.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `productType` | `'Standard' \| 'WildCard'` | required | `'Standard'` orders `CN=<domain>`; `'WildCard'` orders `CN=*.<domain>`. |
| `domain` | `string` | required | The domain the certificate is for, without `*.`. |
| `keySize` | `Input<number>` | `2048` | Certificate key size. |

## 📤 Outputs

What `getOutputs()` returns.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Certificate order resource id; also a public property |
| `resourceName` | `Output<string>` | Certificate order name; also a public property |
| `resourceGroupName` | `Output<string>` | From `rsGroup` |
| `domainVerificationToken` | `Output<string>` | Token for the domain-ownership check; also a public property |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `certificateregistration:AppServiceCertificateOrder`, location `global` | always |
| `<name>` certificate in the vault | `certificateregistration:AppServiceCertificateOrderCertificate`, Key Vault secret name `<name>` | `vaultInfo` is set |
| Vault group membership | Entra ID group member | `vaultInfo` carries its own `groupRoles` (a vault made by [KeyVault](../vault/KeyVault.md)) |

Every order has `autoRenew: true` and `validityInYears: 1`; neither is an input.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none — `AppCert` behaves the same in every stack |

## 🔐 Security and access

- **Identity:** none. `enableResourceIdentity` and `defaultUAssignedId` are accepted but not used.
- **Encryption:** not applicable.
- **Secrets written to the vault:** the issued certificate, named after the component, when `vaultInfo` is set.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | `Microsoft.Azure.CertificateRegistration` service principal (object id `f509b0a6-e3b6-4876-90df-404ea160095a`) | the vault's own contributor group | none of its own: it gets what that vault group has | not configurable — added whenever `vaultInfo` carries `groupRoles` |

## ⚠️ Gotchas and limits

- You still create the DNS record that proves you own the domain; `AppCert` only returns `domainVerificationToken`.
- Without `vaultInfo` only the order is created, and this component gives you no way to get the issued certificate.
- The vault grant uses a fixed object id for the first-party `Microsoft.Azure.CertificateRegistration` service principal (app id `f3c21649-0979-4721-ac85-b0216b2cf413`). In a tenant where that service principal has another object id, the grant points at nobody.
- With a vault that has no `groupRoles` of its own, no grant is made and the certificate service cannot write into the vault.
- The group membership is retained on delete: removing `AppCert` leaves the service principal in the vault group.
- `keySize`, `domain` and `productType` get no checks beyond Azure's own.

## 🔗 Reference

- Source: `src/app/AppCert.ts`
- Related: [KeyVault](../vault/KeyVault.md), [AppService](AppService.md), [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
