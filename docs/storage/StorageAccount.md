# StorageAccount

Creates an Azure Storage account (StorageV2) with HTTPS only, TLS 1.2, infrastructure encryption and shared keys off by default, and adds optional containers, queues and file shares, a customer-managed key, private endpoints, a static website behind Azure Front Door, Defender for Storage, lifecycle rules, diagnostic logs, and the account keys in Key Vault when shared keys are on.

```typescript
import { StorageAccount } from '@drunk-pulumi/azure-components/storage';
```

> **Status:** stable
> **Also created by:** `AppResources.storageAccount` | [Logs](../logs/Logs.md) `storage` (the log archive)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { StorageAccount } from '@drunk-pulumi/azure-components/storage';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const stg = new StorageAccount('app-stg', {
  rsGroup: rs.rsGroup.getOutputs(),
  containers: { containers: [{ name: 'uploads' }] },
});

export const outputs = stg.getOutputs();
```

## 🏭 Production example

No prd check throws. A prd stack warns when Defender or malware scanning is off; this example turns both on and closes the network.

```typescript
const stg = new StorageAccount('app-stg', {
  ...rs.getOutputs(),        // rsGroup, vaultInfo, defaultUAssignedId…
  sku: 'Standard_ZRS',
  enableEncryption: true,    // CMK key in the vault
  network: {
    privateLink: { subnetInfo: { subnetId: '<subnet id>' } }, // public network access Disabled
    storageEndpointTypes: ['blob', 'queue'],
  },
  defender: { enabled: true, malwareScanning: { enabled: true } }, // prd: warns without these
  logWorkspace: { id: '<log analytics workspace id>' },
  containers: { containers: [{ name: 'uploads' }], queues: ['jobs'] },
});
```

## 🧩 Through AppResources / ResourceBuilder

`AppResources` creates the account when you set `storageAccount`. Its own inputs (`rsGroup`, `groupRoles`, `defaultUAssignedId`, `enableEncryption`, the shared `network`…) flow in, and its vault is passed as `vaultInfo`. The account is named `storageAccount.name`, or the `AppResources` name when it is omitted.

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  storageAccount: { containers: { containers: [{ name: 'uploads' }] } },
});
```

## ⚙️ Inputs

Only the inputs this component adds or changes. Shared inputs (`rsGroup`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`) are on the [Common inputs](../types.md) page. `accessTier`, `allowBlobPublicAccess`, `isHnsEnabled`, `isSftpEnabled`, `largeFileSharesState` and `routingPreference` are passed to the account as is.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `SkuName \| string` | `'Standard_LRS'` | |
| `allowSharedKeyAccess` | `Input<boolean>` | `false` | `false` also sets `defaultToOAuthAuthentication`. `true` writes the account keys to the vault (see Security and access). |
| `network.privateLink` | `PrivateEndpointType` | — | Creates one private endpoint per `storageEndpointTypes` entry, turns public network access off and sets `allowedCopyScope` to `PrivateLink`. |
| `network.storageEndpointTypes` | `('blob' \| 'dfs' \| 'file' \| 'queue' \| 'table' \| 'web')[]` | `['blob']` | Which services get a private endpoint. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public network access on, even with `privateLink`. |
| `network.ipRules` / `network.vnetRules` | `string[]` / `{ subnetId }[]` | — | Firewall allow rules. Setting either one forces the default action to `Deny`. |
| `network.defaultAction` | `'Allow' \| 'Deny'` | `'Allow'` | Used only when no `ipRules` or `vnetRules` are given. |
| `network.bypass` | `string` | `'None'` | Trusted Azure services are blocked by the firewall unless you set `'AzureServices'`. |
| `containers.containers` | `{ name; isPublic? }[]` | — | Blob containers, name lower-cased. `isPublic` sets public access `Blob`, else `None`. |
| `containers.queues` / `containers.fileShares` | `string[]` | — | Queues and file shares, names lower-cased. |
| `policies.blob` | `BlobServicePropertiesArgs` | see dev vs prd | Merged over the default blob service properties. |
| `policies.defaultManagementPolicyRules` | `ManagementPolicyRuleArgs[]` | — | Creates the lifecycle management policy `default` with these rules. |
| `policies.keyExpirationPeriodInDays` | `Input<number>` | `365` | Account key expiration policy. |
| `policies.sasExpirationPeriod` | `string` (`DD.HH:MM:SS`) | — | Sets a SAS expiration policy. |
| `policies.sasExpirationAction` | `'Log' \| 'Block'` | `'Block'` | Used only with `sasExpirationPeriod`. |
| `policies.staticWebsite.enabled` | `boolean` | — | Turns on the static website, with `index.html` as both the index and the 404 page. |
| `policies.staticWebsite.endpoint` | `AzFrontDoorArgs['endpoint']` | — | Also creates an [AzFrontDoor](../vnet/AzFrontDoor.md) in front of the website. |
| `policies.staticWebsite.existingProfile` | `ResourceWithGroupType` | — | Adds the Front Door endpoint to this Standard/Premium profile, in its resource group, instead of a new profile. |
| `defender.enabled` | `boolean` | `false` | Turns Defender for Storage on for this account. |
| `defender.malwareScanning` | `{ enabled; capGBPerMonth? }` | off | On-upload malware scanning, billed per GB. Used only with `defender.enabled`. |
| `logWorkspace` / `logStorage` | `{ id }` | — | Sends `StorageWrite` and `StorageDelete` of the blob, file, queue and table services to a Log Analytics workspace and/or storage account. `logCategories` / `metricCategories` replace the defaults. |

## 📤 Outputs

What `getOutputs()` returns. `id`, `resourceName` and `rsGroup` are also public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id |
| `resourceName` | `Output<string>` | Account name |
| `resourceGroupName` | `Output<string>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `storage:StorageAccount` | always |
| `<name>-blob-properties` | `storage:BlobServiceProperties` | always |
| `<name>` [EncryptionKey](../vault/EncryptionKey.md) | Key Vault key `<name>-encryptKey` | `enableEncryption` |
| `<name>-<type>` [PrivateEndpoint](../vnet/PrivateEndpoint.md) | `PrivateEndpoint` (`storage`) | `network.privateLink` is set, one per `storageEndpointTypes` entry |
| `<name>-lifecycle` | `storage:ManagementPolicy` | `policies.defaultManagementPolicyRules` is set |
| `<name>-static-website` | `storage:StorageAccountStaticWebsite` | `policies.staticWebsite.enabled` |
| `<name>-afd` [AzFrontDoor](../vnet/AzFrontDoor.md) | Front Door endpoint (and a profile, unless `existingProfile`) | `policies.staticWebsite.endpoint` is set |
| one per entry | `storage:BlobContainer`, `storage:Queue`, `storage:FileShare` | `containers` is set |
| `<name>-defender` | `security:DefenderForStorage` | `defender.enabled` |
| `<name>-diag-blob`, `-file`, `-queue`, `-table` | `monitor:DiagnosticSetting` | `logWorkspace.id` or `logStorage.id` is set |
| `<name>` [VaultSecrets](../vault/VaultSecrets.md) | Key Vault secrets | `vaultInfo` is set and `allowSharedKeyAccess` is `true` |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Blob soft delete, container soft delete (7 days) and versioning | off | **on** — `policies.blob` overrides |
| Defender for Storage | silent | **warns** — set `defender.enabled` |
| Malware scanning (with Defender on) | silent | **warns** — set `defender.malwareScanning.enabled` |
| Public network access | allowed | allowed — no network check throws |

## 🔐 Security and access

- **Always on:** HTTPS only, TLS 1.2 minimum, no cross-tenant replication, infrastructure (double) encryption, and `allowedCopyScope` `AAD` (`PrivateLink` with a private link).
- **Identity:**

  | Inputs | Identity |
  |---|---|
  | `defaultUAssignedId` and `enableResourceIdentity` | `SystemAssigned, UserAssigned` |
  | `defaultUAssignedId` only | `UserAssigned` |
  | `enableResourceIdentity` or `enableEncryption`, no `defaultUAssignedId` | `SystemAssigned` |
  | none of these | none |

- **Encryption:** with `enableEncryption`, the account is encrypted with an [EncryptionKey](../vault/EncryptionKey.md) in `vaultInfo` (required; without it the constructor throws), for blob, file, queue and table. The key is unwrapped by `defaultUAssignedId` when given, else by the account's own identity, which then joins the vault's readOnly group. Without `enableEncryption`, Microsoft-managed keys are used.
- **Secrets written to the vault:** only while `allowSharedKeyAccess` is `true` and `vaultInfo` is given: the two account keys, from children named `<account name>-key1` and `<account name>-key2` (prefixed with `<name>-` when the account name does not contain `<name>`), content type `StorageAccount key1` / `key2`. Secret names follow the rules on the [VaultSecret](../vault/VaultSecret.md) page. Turning shared keys off again removes them from the stack and deletes them from the vault.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | the account's own identity, only with `enableEncryption` and no `defaultUAssignedId` | the vault's readOnly group | none directly (unwraps the CMK key) | automatic |

`StorageAccount` creates no Entra group and grants no role. The env group pair can get the `storage` data roles at resource-group scope through [RsGroup](../common/RsGroup.md); see the [Env role map](../access-and-permissions.md#env-role-map-rsroledefinitions).

## ⚠️ Gotchas and limits

- With no `network` at all, public network access is on and the firewall default action is `Allow`.
- `network.bypass` defaults to `'None'`: once the firewall denies, trusted Azure services (diagnostic settings, flow logs…) cannot write unless you set `bypass: 'AzureServices'`.
- The account keys are read and written in a Pulumi `apply`, so `pulumi preview` does not show the key secrets.
- Container, queue and file share resources are named after the container name only, not the account name. Two `StorageAccount` components in one stack with the same container name clash.
- `isPublic` on a container needs `allowBlobPublicAccess: true` on the account; nothing sets it for you.
- Defender for Storage always turns on sensitive data discovery and overrides the subscription-level setting.

## 🔗 Reference

- Source: `src/storage/StorageAccount.ts`
- Related: [EncryptionKey](../vault/EncryptionKey.md), [KeyVault](../vault/KeyVault.md), [AzFrontDoor](../vnet/AzFrontDoor.md), [PrivateEndpoint](../vnet/PrivateEndpoint.md), [Logs](../logs/Logs.md), [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
