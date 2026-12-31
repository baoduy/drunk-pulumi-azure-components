# SignalR

`SignalR` creates an Azure SignalR Service instance and grants `SignalR App Server` to the shared default identity, on this SignalR instance only.

```typescript
import { SignalR } from '@drunk-pulumi/azure-components/app';
```

## 🚀 Usage

```typescript
import { SignalR } from '@drunk-pulumi/azure-components/app';

new SignalR('chat', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  sku: { name: 'Standard_S1' },
  defaultUAssignedId: {
    id: '<identity id>',
    resourceName: 'uid',
    resourceGroupName: 'rg',
    clientId: '<client id>',
    principalId: '<principal id>',
  },
});
```

- **Auth.** At most one of `disableAadAuth` / `disableLocalAuth` can be `true`; setting both throws at construction (the service would have no way to authenticate).
- **Identity.** A caller's own `identity` wins outright over everything else. Otherwise, `defaultUAssignedId` gives a user-assigned identity; with neither `identity` nor `defaultUAssignedId`, `enableResourceIdentity` gives a system-assigned one. With both `enableResourceIdentity` and `defaultUAssignedId` set, only the user-assigned identity is applied — the platform's identity type has no combined system+user-assigned option here.
- **Network.** On every tier but `Free_F1`: with `network.privateLink`, client connections are allowed publicly, client+server are allowed over the private endpoint, and REST API is denied both ways; without it, client and server connections are allowed publicly and REST API is denied. `Free_F1` gets no network ACLs at all.
- **Vault secrets.** With `vaultInfo`, `SignalR` always writes `<name>-signalR-default-system-id` (an AAD managed-identity connection string); it adds `<name>-signalR-default-user-assigned-id` only when `defaultUAssignedId` is given, and the access-key-based `<name>-signalR-primary-conn` / `-secondary-conn` only while `disableLocalAuth` is not set.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | The shared default identity (`defaultUAssignedId`) | nothing | `SignalR App Server`, on this SignalR instance only — granted only when `defaultUAssignedId` is given | `defaultUAssignedId` |

**PIM and approval.** None: `SignalR` sets no PIM policy. A caller's own `identity` gets nothing from this component — grant it `SignalR App Server` yourself.

## ⚠️ Gotchas & limits

- `SignalR App Server` is granted only to `defaultUAssignedId`; a caller-supplied `identity` (which overrides `defaultUAssignedId`/`enableResourceIdentity` entirely) never gets it from this component.
- The access-key vault secrets (`-primary-conn` / `-secondary-conn`) are deleted from the vault the moment `disableLocalAuth` is turned on in a later deploy (`retainOnDelete: false` on that `VaultSecrets` child).
- `cors`, `features` and `tls` pass straight through to the underlying SignalR resource with no defaults or validation added by this component.

## 🔗 Reference

- Generated API page: [SignalR](SignalR.md).
- Related: [RoleAssignment](../azAd/RoleAssignment.md) (grants `SignalR App Server`).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
