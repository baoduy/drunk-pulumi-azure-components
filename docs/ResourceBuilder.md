# ResourceBuilder

`ResourceBuilder` creates a stack's resource group and, on request, the foundation around it: a Key Vault, a Log Analytics setup, a default user-assigned identity, a disk encryption set and a VNet, each wired to the same env group roles and vault.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
```

> **Status:** stable. `groupRolesCreate` and `defaultAppIdentityCreate` are deprecated — use [EntraIDResources](EntraIDResources.md) instead.
> **Also created by:** entry point; nothing else creates it.

## 🧭 Where it sits

The package root has three entry points, used in this order in one stack:

1. [EntraIDResources](EntraIDResources.md) creates the env group pair (`groupRoles.<key>`) and any extra groups. No vault exists yet.
2. **`ResourceBuilder`** takes that pair as `groupRoles` and creates the resource group, the vault and the rest of the foundation.
3. A second `EntraIDResources` takes `rs.vaultInfo` for app registrations that keep their secrets in the vault.
4. [AppResources](AppResources.md) takes `...rs.getOutputs()` and creates every other Azure resource in the same resource group and vault.

| Output of `ResourceBuilder` | Feeds |
|---|---|
| `getOutputs()` (`rsGroup`, `groupRoles`, `vaultInfo`, `defaultUAssignedId`, …) | `AppResources` — spread it in: `new AppResources(name, { ...rs.getOutputs(), … })` |
| `vaultInfo` | `EntraIDResources.vaultInfo` for app registrations and deployers |
| `rsGroup.getOutputs()`, `vaultInfo` | any standalone component, through its [Common inputs](types.md) |

The full one-stack example is in the [README](../README.md#example-one-stack-with-all-three).

## 🚀 Quick start

```typescript
import { EntraIDResources, ResourceBuilder, rsRoleDefinitions } from '@drunk-pulumi/azure-components';

const entra = new EntraIDResources('my-stack', {
  groupRoles: { env: { contributor: { members: ['<deployer object id>'] } } },
});

const rs = new ResourceBuilder('my-stack', {
  groupRoles: entra.groupRoles.env,
  roleAssignments: [rsRoleDefinitions.storage],
  vaultCreate: { groupMembers: { contributor: ['<deployer object id>'] } },
  logsCreate: {},
  defaultUAssignedIdCreate: {},
});

export const outputs = rs.getOutputs();
```

**Output** (stack `dev`):

```json
{
  "groupRoles": {
    "contributor": {
      "objectId": "<group object id>",
      "displayName": "ROL DEV ENV CONTRIBUTOR"
    },
    "readOnly": {
      "objectId": "<group object id>",
      "displayName": "ROL DEV ENV READONLY"
    }
  },
  "rsGroup": {
    "location": "<location>",
    "resourceGroupName": "<resource group name>"
  },
  "vaultInfo": {
    "resourceGroupName": "<resource group name>",
    "resourceName": "<vault name>",
    "id": "<vault id>",
    "groupRoles": {
      "contributor": {
        "objectId": "<group object id>",
        "displayName": "ROL DEV MY-STACK-KV CONTRIBUTOR"
      },
      "readOnly": {
        "objectId": "<group object id>",
        "displayName": "ROL DEV MY-STACK-KV READONLY"
      }
    }
  },
  "defaultUAssignedId": {
    "id": "<identity id>",
    "resourceName": "<identity name>",
    "resourceGroupName": "<resource group name>",
    "clientId": "<client id>",
    "principalId": "<principal id>"
  },
  "logs": {}
}
```

## 🏭 Production example

`ResourceBuilder` has no prd check of its own; the components it creates do. The Key Vault throws in a prd stack unless it is private-link-only or restricted by IP or VNet rules, and `ResourceBuilder` passes it no network of its own.

```typescript
const rs = new ResourceBuilder('my-stack', {
  groupRoles: entra.groupRoles.env,
  vaultCreate: {
    groupMembers: { contributor: ['<deployer object id>'] },
    network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // prd: KeyVault refuses public access
  },
  logsCreate: {},
  defaultUAssignedIdCreate: {},
  diskEncryptionCreate: { encryptionType: 'EncryptionAtRestWithPlatformAndCustomerKeys' },
});
```

**Output** of `rs.getOutputs()` (stack `prd`):

```json
{
  "groupRoles": {
    "contributor": {
      "objectId": "<group object id>",
      "displayName": "ROL PRD ENV CONTRIBUTOR"
    },
    "readOnly": {
      "objectId": "<group object id>",
      "displayName": "ROL PRD ENV READONLY"
    }
  },
  "rsGroup": {
    "location": "<location>",
    "resourceGroupName": "<resource group name>"
  },
  "vaultInfo": {
    "resourceGroupName": "<resource group name>",
    "resourceName": "<vault name>",
    "id": "<vault id>",
    "groupRoles": {
      "contributor": {
        "objectId": "<group object id>",
        "displayName": "ROL PRD MY-STACK-KV CONTRIBUTOR"
      },
      "readOnly": {
        "objectId": "<group object id>",
        "displayName": "ROL PRD MY-STACK-KV READONLY"
      }
    }
  },
  "defaultUAssignedId": {
    "id": "<identity id>",
    "resourceName": "<identity name>",
    "resourceGroupName": "<resource group name>",
    "clientId": "<client id>",
    "principalId": "<principal id>"
  },
  "logs": {},
  "diskEncryptionSet": {
    "id": "<disk encryption set id>",
    "resourceName": "<disk encryption set name>",
    "resourceGroupName": "<resource group name>"
  }
}
```

## ⚙️ Inputs

`ResourceBuilderArgs` is `RsGroupArgs` without the common props, so the resource group's name, location and tags cannot be set here. Every `*Create` block is optional and creates its resource only when given. The shared types (`groupRoles`, `vaultInfo`) are on the [Common inputs](types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `roleAssignments` | `RsRoleDefinitionType[]` | — | Role lists that [RsGroup](common/RsGroup.md) grants to `groupRoles` on the resource group. Granted only when `groupRoles` resolves too. |
| `groupRoles` | `GroupRoleInputTypes \| GroupRole` | — | An existing env group pair, or a `GroupRole` component. Wins over `groupRolesCreate`. |
| `groupRolesCreate` | `{ name? } & GroupRoleArgs` | — | **Deprecated.** Creates the env pair through [GroupRole](azAd/GroupRole.md), named `groupRolesCreate.name` or the builder's name, with a default description per group. |
| `vaultInfo` | `VaultInfoInputs` | — | An existing vault. Wins over `vaultCreate`. |
| `vaultCreate` | `{ name? } & KeyVaultArgs` | — | Creates a [KeyVault](vault/KeyVault.md) in the resource group with the builder's `groupRoles`. |
| `logsCreate` | `{ name? } & LogsArgs` | — | Creates [Logs](logs/Logs.md) with the builder's `rsGroup`, `vaultInfo` and `groupRoles`. |
| `defaultUAssignedIdCreate` | `{ name?, memberof?, joinVaultReadOnly? } & UserAssignedIdentityArgs` | — | Creates a [UserAssignedIdentity](azAd/UserAssignedIdentity.md). |
| `defaultUAssignedIdCreate.memberof` | `'contributor' \| 'readOnly'` | `'readOnly'` | The env group the identity joins. Ignored when there is no `groupRoles`. It picks no vault group. |
| `defaultUAssignedIdCreate.joinVaultReadOnly` | `boolean` | `true` | Joins the identity to the vault's own `readOnly` group. `false` keeps it out of every vault group. |
| `defaultAppIdentityCreate` | `{ name?, memberof? } & AppRegistrationArgs` | — | **Deprecated.** Creates an [AppRegistration](azAd/AppRegistration.md) with the builder's `vaultInfo`. `memberof` (default `'readOnly'`) picks both its env group and its vault group. |
| `diskEncryptionCreate` | `{ name? } & DiskEncryptionSetArgs` | — | Creates a [DiskEncryptionSet](vm/DiskEncryptionSet.md) with the default identity and vault. The type requires `encryptionType`; the code falls back to `'EncryptionAtRestWithPlatformAndCustomerKeys'`. |
| `vnetCreate` | `{ name? } & VnetArgs` | — | Creates a [Vnet](vnet/VirtualNetwork.md) with the builder's `groupRoles` and `vaultInfo`. |

Each child is named by its block's `name`, else by the builder's name.

### Helper methods

- `addIdentityToRole(type, identity)` adds a principal (`{ principalId }`) to the env `contributor` or `readOnly` group. It does nothing without `groupRoles` or without a `principalId`.
- `roleAssignment({ roleName, principalType, principalId })` grants a role at the resource group's scope.

## 📤 Outputs

`getOutputs()` returns:

| Property | Type | Notes |
|---|---|---|
| `rsGroup` | `ResourceGroupOutputs` | `resourceGroupName`, `location` |
| `groupRoles` | `GroupRoleOutputTypes \| undefined` | the env pair, given or created |
| `vaultInfo` | `VaultInfoOutputs \| undefined` | the vault, given or created; carries the vault's own groups when `KeyVault` created it |
| `defaultUAssignedId` | `UserAssignedIdentityOutputs \| undefined` | |
| `defaultAppIdentity` | `AppRegistration` outputs \| `undefined` | |
| `logs` | `Logs` outputs \| `undefined` | |
| `diskEncryptionSet` | `DiskEncryptionSet` outputs \| `undefined` | |
| `vnet` | `Vnet` outputs \| `undefined` | |

The same pieces are public properties. `rsGroup`, `defaultUAssignedId`, `defaultAppIdentity`, `logs`, `diskEncryptionSet` and `vnet` hold the component instances; `vaultInfo` and `groupRoles` hold outputs.

## 🧱 What it creates

| Resource | Type | Created when |
|---|---|---|
| `<name>` resource group, plus its role grants | [RsGroup](common/RsGroup.md) | always |
| env group pair | [GroupRole](azAd/GroupRole.md) | `groupRolesCreate` is set and `groupRoles` is not |
| Key Vault | [KeyVault](vault/KeyVault.md) | `vaultCreate` is set and `vaultInfo` is not |
| default identity | [UserAssignedIdentity](azAd/UserAssignedIdentity.md) | `defaultUAssignedIdCreate` is set |
| identity in the vault's `readOnly` group | `azuread:GroupMember` | the identity exists, `joinVaultReadOnly` is not `false`, and the vault carries its own groups |
| app registration and service principal | [AppRegistration](azAd/AppRegistration.md) | `defaultAppIdentityCreate` is set |
| service principal in a vault group | `azuread:GroupMember` | the app exists and the vault carries its own groups |
| Log Analytics setup | [Logs](logs/Logs.md) | `logsCreate` is set |
| disk encryption set | [DiskEncryptionSet](vm/DiskEncryptionSet.md) | `diskEncryptionCreate` is set |
| virtual network | [Vnet](vnet/VirtualNetwork.md) | `vnetCreate` is set |
| env group membership | `azuread:GroupMember` | you call `addIdentityToRole` |
| role assignment at the resource group | [RoleAssignment](azAd/RoleAssignment.md) | you call `roleAssignment` |

The vault is created before the identity and the app, so both can join its groups; the identity is created before the disk encryption set, which uses it.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| `ResourceBuilder` itself | no check | no check |
| `vaultCreate` without `network.privateLink`, `ipRules` or `vnetRules` | allowed | **throws** (from `KeyVault`) |

Every other prd default or check belongs to the child component; see its page.

## 🔐 Security and access

- **Identity:** `defaultUAssignedIdCreate` creates one user-assigned identity, meant to be shared by the resources `AppResources` creates (through `defaultUAssignedId`). It joins the env group named by `memberof` and, by default, the vault's `readOnly` group — never the vault's `contributor` group.
- **Encryption:** the disk encryption set uses a key in the builder's vault and the default identity. `ResourceBuilder` itself sets no `enableEncryption`.
- **Secrets written to the vault:** none by `ResourceBuilder` itself. The children write their own (for example the app registration's ids and secrets).

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| Env contributor (deprecated `groupRolesCreate`) | `ROL <STACK> <NAME> CONTRIBUTOR` | env readOnly | the `contributor` lists in `roleAssignments` (resource group), granted by `RsGroup` | `groupRolesCreate.contributor.members` |
| Env readOnly (deprecated `groupRolesCreate`) | `ROL <STACK> <NAME> READONLY` | nothing | the `readOnly` lists in `roleAssignments` (resource group), granted by `RsGroup` | `groupRolesCreate.readOnly.members` |
| — | `defaultUAssignedIdCreate`'s identity | the vault's `readOnly` group (unless `joinVaultReadOnly: false`); its env group per `memberof` | none granted by `ResourceBuilder` | automatic |
| — | `defaultAppIdentityCreate`'s service principal | the vault group at its `memberof` tier; its env group per `memberof` | none granted by `ResourceBuilder` | automatic |

`<NAME>` is `groupRolesCreate.name`, else the builder's name. `groupRolesCreate` cannot turn on PIM: build the env pair with `EntraIDResources` when people need eligible membership.

## ⚠️ Gotchas and limits

- An existing instance wins over its `*Create` block: with both `vaultInfo` and `vaultCreate`, or both `groupRoles` and `groupRolesCreate`, the `*Create` block is ignored without a warning.
- A vault passed as `vaultInfo` without its own `groupRoles` (a vault this package did not create) gets no group joins: the default identity and app silently stay out of it, and you grant their access by hand.
- `defaultUAssignedIdCreate.memberof` and `joinVaultReadOnly` are independent: `memberof: 'contributor'` still joins only the vault's `readOnly` group.
- `defaultAppIdentityCreate.memberof` works differently: `'contributor'` joins the vault's `contributor` group too.
- `roleAssignments` grants nothing without `groupRoles`.
- `diskEncryptionCreate` needs a vault (`vaultInfo` or `vaultCreate`): the disk encryption set creates its key there and throws when there is none.
- Group joins from `addIdentityToRole` and the vault-group joins are kept in Entra ID (`retainOnDelete`) when the stack removes them.
- `vnetCreate`, `diskEncryptionCreate` and `logsCreate` all get the same `groupRoles` and `vaultInfo`. To give one of them a different vault or group pair, create it outside `ResourceBuilder`.
- Moving an existing stack from `groupRolesCreate` or `defaultAppIdentityCreate` to `EntraIDResources` recreates those groups or the app unless the resources are aliased.

## 🔗 Reference

- Source: `src/ResourceBuilder.ts`
- Related: [EntraIDResources](EntraIDResources.md), [AppResources](AppResources.md), [RsGroup](common/RsGroup.md), [KeyVault](vault/KeyVault.md), [Common inputs](types.md)
- All groups and roles: [Access and permissions reference](access-and-permissions.md)
