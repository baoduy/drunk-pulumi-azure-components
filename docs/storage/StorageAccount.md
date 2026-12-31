# StorageAccount

`StorageAccount` creates an Azure Storage account (StorageV2), with optional containers/queues/file shares, static website hosting, Defender for Storage and lifecycle management.

```typescript
import { StorageAccount } from '@drunk-pulumi/azure-components/storage';
```

## 🚀 Usage

```typescript
import { StorageAccount } from '@drunk-pulumi/azure-components/storage';
import { ResourceBuilder } from '@drunk-pulumi/azure-components';

const rs = new ResourceBuilder('app', { vaultCreate: {} });

const stg = new StorageAccount('app-stg', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  network: { publicNetworkAccess: true },
  containers: { containers: [{ name: 'uploads' }] },
  defender: { enabled: true, malwareScanning: { enabled: true } },
});

export const storageId = stg.getOutputs().id;
```

- **Shared keys off by default.** `allowSharedKeyAccess` defaults to `false` (OAuth-only); account keys are only read and written to the vault while it is `true`.
- **Network defaults open.** `network.publicNetworkAccess` not set and no `network.privateLink` leaves `publicNetworkAccess: Enabled`; giving `network.ipRules`/`network.vnetRules` forces `defaultAction: Deny` regardless of `network.defaultAction`.
- **Static website through Front Door.** `policies.staticWebsite.enabled` turns on the account's static website; adding `policies.staticWebsite.endpoint` also creates an `AzFrontDoor` in front of it (`existingProfile` adds to an existing Standard/Premium profile instead of creating one).
- **Defender is opt-in and only warns.** `defender.enabled` is `false` by default; in a prd stack, missing Defender (or missing malware scanning under it) only logs a warning — nothing throws or blocks the deploy.
- **Lifecycle defaults.** Blob delete retention, container delete retention and versioning are only on by default in a prd stack (7-day retention); `policies.blob` overrides any of them.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | The storage account's own identity, only when `enableEncryption` is on and `defaultUAssignedId` is not given | the vault's `readOnly` group | none (reads the vault to unwrap the CMK key) | n/a |

**PIM and approval.** None — this component creates no Entra group.

## ⚠️ Gotchas & limits

- `requireInfrastructureEncryption: true` is set for every account, with or without CMK — double encryption at rest is always on.
- `keyPolicy.keyExpirationPeriodInDays` defaults to `365` when `policies.keyExpirationPeriodInDays` is not given.
- `allowedCopyScope` is `PrivateLink` only when `network.privateLink` is set, else `AAD` — cross-account copy is otherwise restricted to Azure AD-authorized callers.
- Account keys reach the vault only on a deploy where `allowSharedKeyAccess` resolves to `true` at apply time; flipping it back off later does not retroactively delete already-written key secrets through this code path (the keys secret resource is `deletedWith: stg`, tied to the storage account's own lifetime, not to the flag).

## 🔗 Reference

- Generated API page: [StorageAccount](StorageAccount.md).
- Related: [AzFrontDoor](../vnet/AzFrontDoor.md), [KeyVault](../vault/KeyVault.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
