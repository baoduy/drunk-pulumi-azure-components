# AppCert

`AppCert` orders an App Service domain-validated SSL certificate (standard or wildcard) through Azure's `Microsoft.Azure.CertificateRegistration` service, and gives that service's own Entra ID service principal contributor access to the vault so it can write the certificate in.

```typescript
import { AppCert } from '@drunk-pulumi/azure-components/app';
```

## 🚀 Usage

```typescript
import { AppCert } from '@drunk-pulumi/azure-components/app';

const cert = new AppCert('cert', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  productType: 'Standard',
  domain: 'example.com',
  vaultInfo: { id: '<vault id>', resourceName: 'kv', resourceGroupName: 'rg' },
});

export const domainVerificationToken = cert.getOutputs().domainVerificationToken;
```

- **Product.** `productType: 'Standard'` orders a single-domain certificate (`CN=<domain>`); `'WildCard'` orders `CN=*.<domain>`.
- **Fixed settings.** `autoRenew` is always `true` and `validityInYears` is always `1`; `keySize` defaults to `2048`.
- **Vault.** With `vaultInfo`, the certificate order is also deployed into the vault as a certificate named after the component (`keyVaultSecretName: name`). Without `vaultInfo`, only the order is created — the certificate never reaches the vault.
- `domainVerificationToken` is always exposed as an output; you still need to create the DNS validation record for it yourself.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | `Microsoft.Azure.CertificateRegistration`'s service principal (Entra object ID `f509b0a6-e3b6-4876-90df-404ea160095a`) | Vault contributor group | none: membership only, not an Azure RBAC role | not configurable — granted automatically whenever `vaultInfo` is set |

**PIM and approval.** None: `AppCert` sets no PIM policy.

## ⚠️ Gotchas & limits

- The vault grant uses a hardcoded Entra object ID for the first-party `Microsoft.Azure.CertificateRegistration` service principal (appId `f3c21649-0979-4721-ac85-b0216b2cf413`); it only resolves correctly in a tenant where that service principal exists under that object ID.
- Without `vaultInfo`, the certificate order is created but there is no way to retrieve the issued certificate from this component — only `domainVerificationToken` comes back as an output.
- No validation beyond Azure's own: `keySize`, `domain` and `productType` are passed through as given.

## 🔗 Reference

- Generated API page: [AppCert](AppCert.md).
- Related: [KeyVault](../vault/KeyVault.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
