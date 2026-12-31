# Apim

`Apim` creates an Azure API Management service, on any tier (default `Consumption`), with an optional Entra ID sign-in identity provider, private networking, diagnostic logging, products, and arbitrary Azure role grants to its own managed identity.

```typescript
import { Apim } from '@drunk-pulumi/azure-components/apim';
```

## 🚀 Usage

```typescript
import { Apim } from '@drunk-pulumi/azure-components/apim';

new Apim('apim', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  disableSignIn: true,
  enableResourceIdentity: true,
  permissions: [
    {
      roleNames: ['Storage Blob Data Reader'],
      resource: { id: '<storage account id>', resourceName: 'stg', resourceGroupName: 'rg' },
    },
  ],
});
```

- **Sign-in.** `disableSignIn` is required. With `false`, `Apim` creates an [AppRegistration](../azAd/AppRegistration.md) child named `<name>-apim` (`servicePrincipal.useExisting: true`, since Entra ID may already have created it on first sign-in) and wires it as the service's `aad` identity provider. With `true`, neither is created.
- **SKU.** Defaults to `{ name: 'Consumption', capacity: 0 }` when `sku` is omitted. `zones` only apply on `Premium`, `StandardV2` and `PremiumV2` (defaulting to 3 zones on a prd stack, same helper as `IpAddresses`); `additionalLocations` only take effect on `Premium`.
- **Networking.** `network.privateLink` creates a `PrivateEndpoint` and sets `publicNetworkAccess` to `Disabled`; `network.vnetRules` turns on VNet integration (`External`, or `Internal` with `network.internal: true`). With neither, `publicNetworkAccess` defaults to `Enabled`.
- **Role grants.** `permissions` (an array of `{ roleNames, resource }`) grants each role name to the APIM service's own managed identity (`enableResourceIdentity` and/or `defaultUAssignedId`) on the given resource — see Role map below.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | Apim's own managed identity (`enableResourceIdentity` and/or `defaultUAssignedId`) | nothing | Each `permissions[].roleNames` entry, at the scope of `permissions[].resource` — none by default | `permissions` |

**PIM and approval.** None: `Apim` sets no PIM policy.

## ⚠️ Gotchas & limits

- `permissions` grants nothing when the service has no identity at all (no `enableResourceIdentity`, no `defaultUAssignedId`): the grant silently resolves to nothing instead of failing.
- The Entra sign-in `AppRegistration` (and its vault secrets `<name>-apim-client-id` / `-client-secret`) is created with no `deletedWith` on the APIM service, so deleting the APIM service does not delete it.
- Turning off the developer-portal sign-up (`buildDisableSigIn`) is a no-op in the current source — the method body is commented out, so `disableSignIn: true` only skips the Entra identity provider; it does not disable self-service sign-up on the developer portal.
- A hostname certificate from `vaultInfo` (`hostnameConfigurations[].cert` with `vaultCertName`) authenticates with `defaultUAssignedId`'s client id, not with the service's system-assigned identity.

## 🔗 Reference

- Generated API page: none yet (the docs generator has not written one).
- Related: [AppRegistration](../azAd/AppRegistration.md) (Entra sign-in identity), [RoleAssignment](../azAd/RoleAssignment.md) (`permissions`).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
