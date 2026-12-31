# KeyVault

Creates an Azure Key Vault with RBAC authorization, purge protection and 90-day soft delete on by default, and adds its own Entra contributor/readOnly group pair, a get-only custom role for readers, a key role for the identity running the deploy, and a prd guard that refuses a vault open to the internet.

```typescript
import { KeyVault } from '@drunk-pulumi/azure-components/vault';
```

> **Status:** stable
> **Also created by:** `ResourceBuilder.vaultCreate` | `AppResources.vaultCreate`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack. Put the identity running `pulumi up` in `contributor` if the stack writes secrets into this vault.

```typescript
import { RsGroup } from '@drunk-pulumi/azure-components/common';
import { KeyVault } from '@drunk-pulumi/azure-components/vault';

const rsGroup = new RsGroup('demo').getOutputs();

const vault = new KeyVault('demo', {
  rsGroup,
  groupMembers: { contributor: ['<deployer object id>'] },
});

export const outputs = vault.getOutputs();
```

## 🏭 Production example

A configuration that passes the prd check.

```typescript
const vault = new KeyVault('demo', {
  rsGroup,
  defaultUAssignedId: identity,                // joins the readOnly group
  groupMembers: { contributor: ['<deployer object id>'] },
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // prd: no public access, or the constructor throws
  logWorkspace: { id: '<log analytics workspace id>' },                  // AuditEvent logs
});
```

## 🧩 Through AppResources / ResourceBuilder

Both build the vault from `vaultCreate` when no `vaultInfo` is given, name it `vaultCreate.name` or the builder's own name, and hand its outputs on as `vaultInfo` to everything else they create.

```typescript
const rs = new ResourceBuilder('my-stack', {
  vaultCreate: { groupMembers: { contributor: ['<deployer object id>'] } },
});

export const vaultInfo = rs.vaultInfo;
```

`AppResources` also passes its shared `network` and `defaultUAssignedId` to the vault unless `vaultCreate` sets its own. `ResourceBuilder` passes neither: its default identity, when it creates one, joins the vault's readOnly group itself (see [ResourceBuilder](../ResourceBuilder.md)).

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `defaultUAssignedId`) are on the [Common inputs](../types.md) page; `groupRoles` and `vaultInfo` are accepted but not used.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `'standard' \| 'premium'` | `'standard'` | |
| `properties` | object | `enableRbacAuthorization`, `enablePurgeProtection`, `enableSoftDelete`: `true`; `softDeleteRetentionInDays`: `90` | Each field you set wins over its default. Also takes `enabledForDeployment`, `enabledForDiskEncryption`, `enabledForTemplateDeployment`. |
| `groupMembers.contributor` | `Input<string>[]` | — | Object ids added to the contributor group. |
| `groupMembers.readOnly` | `Input<string>[]` | — | Object ids added to the readOnly group, after `defaultUAssignedId`. |
| `defaultUAssignedId` | `UserAssignedIdentityInputs` | — | Its principal joins the readOnly group. Nothing else. |
| `additionalSecrets` | `{ [key]: SecretItemArgs }` | — | Written to the vault through [VaultSecrets](VaultSecrets.md) after the role assignments exist. |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint and turns public network access off. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public network access on, even with `privateLink`. |
| `network.ipRules` / `network.vnetRules` | `string[]` / `{ subnetId }[]` | — | Firewall rules. Setting either one forces the default action to `Deny`. |
| `network.defaultAction` | `'Allow' \| 'Deny'` | `'Allow'` | Used only when no `ipRules` or `vnetRules` are given. |
| `network.bypass` | `string` | — | Passed to the firewall as is. |
| `logWorkspace` / `logStorage` | `{ id }` | — | Sends the `AuditEvent` log to a Log Analytics workspace and/or storage account. `logCategories` / `metricCategories` replace the defaults. |
| `tags` | `{ [key]: string }` | — | |

`SecretItemArgs` is `{ value?, contentType?, tags? }`; see [VaultSecret](VaultSecret.md).

## 📤 Outputs

What `getOutputs()` returns. `resourceName`, `id` and `groupRoles` are also public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id |
| `resourceName` | `Output<string>` | Vault name |
| `resourceGroupName` | `Output<string>` | |
| `groupRoles` | `{ contributor, readOnly }` | Each `{ objectId, displayName }`. Pass the whole output as `vaultInfo` and components join these groups on their own. |
| `secrets` | `Output<string>[] \| undefined` | Always `undefined`: `additionalSecrets` do not fill it. |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `keyvault:Vault` | always |
| `<name>-KV` [GroupRole](../azAd/GroupRole.md) | two Entra ID groups, contributor nested in readOnly | always |
| `<name>-read-by-url` | `authorization:RoleDefinition` at subscription scope | always |
| role assignments for the two groups and the deployer | `authorization:RoleAssignment` at vault scope | always |
| `<name>-private-endpoint` [PrivateEndpoint](../vnet/PrivateEndpoint.md) | `PrivateEndpoint` (`keyVault`) | `network.privateLink` is set |
| `<name>-diag` | `monitor:DiagnosticSetting` | `logWorkspace.id` or `logStorage.id` is set |
| `<name>-secrets` [VaultSecrets](VaultSecrets.md) | Key Vault secrets | `additionalSecrets` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Public network access | allowed | **throws** unless `network.privateLink` is set without `publicNetworkAccess: true`, or a non-empty `network.ipRules` / `network.vnetRules` is given |

An `ipRules` or `vnetRules` value that is a Pulumi `Output` cannot be read at construction, so it counts as a restriction. An empty plain array does not.

## 🔐 Security and access

- **Identity:** the vault has no managed identity of its own.
- **Encryption:** no customer-managed key. Other components create their CMK keys in this vault with [EncryptionKey](EncryptionKey.md).
- **Secrets written to the vault:** only `additionalSecrets`. The secret name comes from the key; see [VaultSecrets](VaultSecrets.md).
- **Who can write secrets:** the identity running `pulumi up` gets `Key Vault Crypto Officer` on the vault, which covers keys only. To write `additionalSecrets`, or any component's secrets, it must be in `groupMembers.contributor`.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| contributor | `ROL <STACK> <NAME>-KV CONTRIBUTOR` | readOnly | `Key Vault Secrets Officer`, `Key Vault Certificates Officer` (vault) | `groupMembers.contributor` |
| readOnly | `ROL <STACK> <NAME>-KV READONLY` | nothing | `Key Vault Crypto Service Encryption User`, custom `Key Vault Read By Url (<vault>)` (vault) | `defaultUAssignedId`, `groupMembers.readOnly`, and component identities that join on their own |
| — | the identity running `pulumi up` | n/a | `Key Vault Crypto Officer` (vault) | automatic |

`Key Vault Read By Url (<vault>)` allows only `Microsoft.KeyVault/vaults/secrets/getSecret/action`: a reader gets a secret, or a certificate through its `/secrets/<name>` URL, and can never list them. `contributor` lists and manages secrets and certificates, never keys. Neither group is under PIM; put the contributor group under PIM yourself if people need eligible rather than standing membership.

Other components reach the vault by adding their identity to one of these groups (`addMemberToVaultRole`); the list is in [Who joins a Key Vault's groups](../access-and-permissions.md#who-joins-a-key-vaults-groups).

## ⚠️ Gotchas and limits

- The groups are never linked to the env `groupRoles` in either direction. Name every person yourself in `groupMembers`.
- The custom role definition lives at subscription scope and is not deleted with the vault.
- Changes to `properties.accessPolicies` are ignored (`ignoreChanges`): RBAC is the only access path this component manages.
- Without `network.privateLink` and without firewall rules, public network access is on and the default action is `Allow`.
- `additionalSecrets` are kept in the vault when you remove them from the stack (`retainOnDelete`).

## 🔗 Reference

- Source: `src/vault/KeyVault.ts`
- Related: [VaultSecrets](VaultSecrets.md), [EncryptionKey](EncryptionKey.md), [GroupRole](../azAd/GroupRole.md), [ResourceBuilder](../ResourceBuilder.md), [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
