# KeyVault

`KeyVault` creates an RBAC-authorized Azure Key Vault plus its own Entra contributor/readOnly group pair, grants each group the vault's own roles, and grants the identity running the deploy `Key Vault Crypto Officer` on a vault its own stack created.

```typescript
import { KeyVault } from '@drunk-pulumi/azure-components/vault';
```

## 🚀 Usage

```typescript
import { KeyVault } from '@drunk-pulumi/azure-components/vault';
import { RsGroup } from '@drunk-pulumi/azure-components/common';

const rsGroup = new RsGroup('demo').getOutputs();

const vault = new KeyVault('demo', {
  rsGroup,
  groupMembers: { contributor: ['<deployer object id>'], readOnly: ['<reader object id>'] },
});

export const vaultId = vault.id;
```

- The vault's groups (`<name>-KV` contributor/readOnly) are never linked to the env `groupRoles` in either direction — name every member yourself in `groupMembers`.
- The shared default identity (`defaultUAssignedId`), if given, joins `readOnly` automatically; every other reader joins through `groupMembers.readOnly`, or later through `addMemberToVaultRole` / `addVaultGroupMember` (both inherited from `BaseResourceComponent`).
- `readOnly` reads a secret or certificate by URL only, through a custom role; it can never list them. `contributor` can list and manage both, but never manages keys.
- `network.privateLink` turns public access off; left out, public access defaults to enabled. In a `prd` stack, construction throws unless the vault is private-link-only or restricted by `network.ipRules` / `network.vnetRules`.
- `properties` defaults `enableRbacAuthorization`, `enablePurgeProtection` and `enableSoftDelete` to `true` and `softDeleteRetentionInDays` to `90`; any field you set in `properties` overrides its default.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| contributor | `ROL <STACK> <NAME>-KV CONTRIBUTOR` | readOnly | `Key Vault Secrets Officer`, `Key Vault Certificates Officer` (vault) | `groupMembers.contributor` |
| readOnly | `ROL <STACK> <NAME>-KV READONLY` | nothing | `Key Vault Crypto Service Encryption User`, plus the custom `Key Vault Read By Url (<vault>)` role (`secrets/getSecret/action` only — get, never list) (vault) | `groupMembers.readOnly`, plus the shared default identity automatically |
| — | the identity running `pulumi up` | n/a | `Key Vault Crypto Officer` (vault), only on a vault this stack creates | automatic |

**PIM and approval.** None: `KeyVault` sets no PIM on its own groups. Put the contributor group under PIM yourself (e.g. through `EntraIDResources`) if people need eligible rather than standing membership.

## ⚠️ Gotchas & limits

- In a `prd` stack, construction throws unless `network.privateLink` is set without `publicNetworkAccess: true`, or `network.ipRules` / `network.vnetRules` restrict access.
- The read-by-URL custom role definition lives at subscription scope and is named after the vault for tenant-wide uniqueness; it is not `deletedWith` the vault, only its assignment to `readOnly` depends on the vault.
- Writing `additionalSecrets`, or any other component's secrets into this vault, needs the deployer in `groupMembers.contributor` — secret writes go through the vault contributor group like any other write.
- A vault group is never linked to the env `groupRoles` in either direction: don't add an env group to `groupMembers`, and don't add one of these groups to an env group.
- Changes to `properties.accessPolicies` are ignored (`ignoreChanges`): RBAC authorization is the only access path this component reconciles.

## 🔗 Reference

- Generated API page: [KeyVault](KeyVault.md).
- Related: [GroupRole](../azAd/GroupRole.md) (the contributor/readOnly pair under the hood), [ResourceBuilder](../ResourceBuilder.md) and [AppResources](../AppResources.md) (both can build this vault via `vaultCreate` and share the resulting `vaultInfo`), [AzKubernetes](../aks/AzKubernetes.md), [ServiceBus](../services/ServiceBus.md), [Logs](../logs/Logs.md) (components whose identities or secrets reach this vault's `readOnly` group).
- [Access and permissions reference](../access-and-permissions.md).
