# SignalR

`SignalR` creates an Azure SignalR Service instance with the REST API closed to the network, an optional private endpoint, its connection strings in Key Vault, and `SignalR App Server` granted to the shared default identity on this instance only.

```typescript
import { SignalR } from '@drunk-pulumi/azure-components/app';
```

> **Status:** stable
> **Also created by:** `AppResources.signalR`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { SignalR } from '@drunk-pulumi/azure-components/app';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const signalR = new SignalR('my-signalr', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo, // optional: saves the connection strings to the vault
  sku: { name: 'Free_F1' },
});

export const outputs = signalR.getOutputs();
```

## 🏭 Production example

`SignalR` has no prd-only checks. A hardened configuration:

```typescript
const signalR = new SignalR('my-signalr', {
  ...rs.getOutputs(),       // rsGroup, vaultInfo, defaultUAssignedId…
  sku: { name: 'Standard_S1', capacity: 1 },
  disableLocalAuth: true,   // Entra ID only: no access keys, so no key-based vault secrets
  network: {
    privateLink: { subnetInfo: { subnetId: '<private-endpoint subnet id>' } }, // public network access off
  },
});
```

## 🧩 Through AppResources / ResourceBuilder

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  signalR: { name: 'my-signalr', sku: { name: 'Standard_S1' }, disableLocalAuth: true },
});
```

`AppResources` passes its own resource group, identities, shared `network` and the vault it uses; `name` defaults to the `AppResources` name.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku.name` | `'Free_F1' \| 'Standard_S1' \| 'Premium_P1' \| 'Premium_P2'` | required | SignalR tier. |
| `sku.capacity` | `Input<number>` | set by Azure | Unit count. |
| `sku.tier` | `SignalRSkuTier` | — | Optional tier name. |
| `disableAadAuth` | `boolean` | — | Turns off Entra ID auth. Cannot be `true` together with `disableLocalAuth`. |
| `disableLocalAuth` | `boolean` | — | Turns off access-key auth. No key-based connection strings go to the vault. |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint and turns public network access off. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public network access on, even with a private link. |
| `identity` | `ManagedIdentityArgs` from `azure-native` | — | Your own identity block; replaces the one built from the shared inputs. |
| `kind`, `cors`, `features`, `tls` | from `azure-native` | — | Passed to the service unchanged. |

## 📤 Outputs

What `getOutputs()` returns.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | SignalR resource id; also a public property |
| `resourceName` | `Output<string>` | SignalR name; also a public property |
| `resourceGroupName` | `Output<string>` | From `rsGroup` |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `signalrservice:SignalR` | always |
| `<name>` private endpoint | [PrivateEndpoint](../vnet/PrivateEndpoint.md), group `signalr`, DNS zone `privatelink.service.signalr.net` | `network.privateLink` is set |
| `<name>-app-server` | [RoleAssignment](../azAd/RoleAssignment.md) `SignalR App Server` on this instance | `defaultUAssignedId` is set |
| Vault secrets `<name>-signalR-…` | Key Vault secrets ([VaultSecrets](../vault/VaultSecrets.md)) | `vaultInfo` is set — see below |

Network rules on every tier but `Free_F1` (which gets none):

| | Public network | Private endpoint |
|---|---|---|
| without `network.privateLink` | client and server connections allowed, REST API denied | — |
| with `network.privateLink` | client connections allowed, server connections and REST API denied | client and server connections allowed, REST API denied |

With `network.privateLink` and no `publicNetworkAccess: true`, public network access is off, so the public rules apply to nothing.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| `disableAadAuth` and `disableLocalAuth` both `true` | **throws** | **throws** — the same in every stack; there is no prd-only check |

## 🔐 Security and access

- **Identity:** your own `identity` wins over everything. Otherwise user-assigned with `defaultUAssignedId`, or system-assigned with `enableResourceIdentity` and no `defaultUAssignedId`. With both set only the user-assigned identity is applied: SignalR has no combined identity type.
- **Encryption:** no customer-managed key support.
- **Secrets written to the vault** (all with `vaultInfo`; names normalised by [VaultSecret](../vault/VaultSecret.md)):
  - `<name>-signalR-default-system-id` — always: `Endpoint=https://<service>.service.signalr.net;AuthType=azure.msi;Version=1.0;`
  - `<name>-signalR-default-user-assigned-id` — with `defaultUAssignedId`: the same, plus `ClientId=<identity client id>`.
  - `<name>-signalR-primary-conn`, `<name>-signalR-secondary-conn` — the access-key connection strings, unless `disableLocalAuth` is `true`.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | The shared default identity (`defaultUAssignedId`) | nothing | `SignalR App Server` (this SignalR instance) | `defaultUAssignedId` |

## ⚠️ Gotchas and limits

- Only `defaultUAssignedId` gets `SignalR App Server`. Your own `identity`, or a system-assigned identity, gets nothing from this component: grant it yourself.
- The vault secrets are not retained: turning `disableLocalAuth` on in a later deploy deletes the two key-based secrets from the vault.
- `network.defaultAction` and `network.ipRules` are accepted by the input type but not used.
- `cors`, `features` and `tls` get no defaults or checks from this component.

## 🔗 Reference

- Source: `src/app/SignalR.ts`
- Related: [RoleAssignment](../azAd/RoleAssignment.md), [PrivateEndpoint](../vnet/PrivateEndpoint.md), [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
