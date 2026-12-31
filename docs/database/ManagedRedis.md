# ManagedRedis

`ManagedRedis` creates an Azure Managed Redis cluster (`Microsoft.Cache/redisEnterprise`) with one TLS-only database, and adds Entra-only access by default, direct Redis access for admins and app identities, a prd private-link guard and connection strings in the vault. It replaces the deprecated [Redis](Redis.md).

```typescript
import { ManagedRedis } from '@drunk-pulumi/azure-components/database';
```

> **Status:** stable
> **Also created by:** `AppResources.managedRedis`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { ManagedRedis } from '@drunk-pulumi/azure-components/database';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const cache = new ManagedRedis('app-cache', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  groupMembers: { admin: ['<redis user object id>'] },
});

export const outputs = cache.getOutputs();
```

## 🏭 Production example

A configuration that passes the prd check.

```typescript
const cache = new ManagedRedis('app-cache', {
  ...rs.getOutputs(), // rsGroup, vaultInfo, defaultUAssignedId…
  sku: { name: 'Balanced_B1' },
  groupMembers: { admin: ['<redis user object id>'] },
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // prd: required, else the constructor throws
});
```

## 🧩 Through AppResources / ResourceBuilder

`AppResources` names the cluster after its own name unless the slot gives a `name`, passes its own `vaultInfo`, and shares its `network` with the slot when the slot has none. Give the slot its own `name` while a `redis` slot is still in the same stack, or both write the same vault secrets.

```typescript
import { AppResources } from '@drunk-pulumi/azure-components';

new AppResources('my-stack', {
  ...rs.getOutputs(),
  managedRedis: {
    name: 'my-stack-mredis',
    groupMembers: { admin: ['<redis user object id>'] },
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `{ name: Input<string> }` | `{ name: 'Balanced_B0' }` | Cluster SKU. |
| `highAvailability` | `boolean` | `true` in prd, else `false` | Cluster high availability. |
| `clusteringPolicy` | `'EnterpriseCluster' \| 'OSSCluster'` | `'EnterpriseCluster'` | Database clustering policy. Azure does not let it change once the database exists. |
| `enableAccessKeyAuthentication` | `boolean` | `false` | `true` turns on access keys and puts the primary key in `credentials.password` and the vault. Off, access is Entra-only. |
| `groupMembers.admin` | `Input<string>[]` | — | Object IDs of Entra users or service principals; each becomes a Redis user with the `default` access policy. A group object ID grants nobody. |
| `additionalUserAssignedIds` | `Array<{ name: string; principalId: Input<string> }>` | — | App identities that get the `default` access policy. `principalId` is the object ID, not the client ID. |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint and turns public access off, unless `publicNetworkAccess` is `true`. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public access on even with a private link. Not allowed in prd. |

## 📤 Outputs

What `getOutputs()` returns. `id`, `resourceName`, `privateLink` and `credentials` are also public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Cluster resource id |
| `resourceName` | `Output<string>` | Cluster name |
| `resourceGroupName` | `Output<string>` | |
| `privateLink` | `PrivateEndpoint` outputs \| `undefined` | Set when `network.privateLink` is given |
| `credentials.host` | `Output<string>` | The cluster host name |
| `credentials.port` | `string` | `'10000'` |
| `credentials.password` | `Output<string>` \| `undefined` | The database primary key, as a secret; `undefined` unless `enableAccessKeyAuthentication` |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `redisenterprise.RedisEnterprise` | always |
| `<name>` database `default` | `redisenterprise.Database` (TLS only, port 10000) | always |
| `<name>-<identity>-policy` | `redisenterprise.AccessPolicyAssignment` (`default` policy) | one per `defaultUAssignedId`, `additionalUserAssignedIds` entry and `groupMembers.admin` entry |
| `<name>` private endpoint | `PrivateEndpoint` (`managedRedis`) | `network.privateLink` |
| Vault secrets (below) | Key Vault secrets | `vaultInfo` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Public network access | allowed; `Enabled` unless `network.privateLink` | **throws** unless `network.privateLink` is set without `publicNetworkAccess: true` |
| High availability | off | on |

## 🔐 Security and access

- **Identity:** the cluster gets an identity when `enableResourceIdentity` or `defaultUAssignedId` is set: user-assigned with `defaultUAssignedId` (system and user-assigned when `enableResourceIdentity` is also set), otherwise system-assigned.
- **Access:** TLS 1.2 minimum, encrypted client protocol only. Access keys are off unless `enableAccessKeyAuthentication: true`. Every identity in the role map gets the Redis `default` access policy (full data access) directly; no Entra group is created.
- **Encryption:** no customer-managed key option.
- **Secrets written to the vault:**

| Secret | Content | Written when |
|---|---|---|
| `<name>-redis-host`, `<name>-redis-port` | Host name, `10000` | always |
| `<name>-redis-pass` | The database primary key | `enableAccessKeyAuthentication` |
| `<name>-redis-conn-nodejs`, `<name>-redis-conn-python` | `rediss://<host>:10000`, with `:<key>@` before the host when keys are on | always |
| `<name>-redis-conn-dotnet`, `<name>-redis-conn` | `<host>:10000,ssl=True,abortConnect=False`, with `password=<key>,` when keys are on | always |

**Role map**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | `defaultUAssignedId`, each `additionalUserAssignedIds` entry and each `groupMembers.admin` entry | nothing (no groups exist) | Redis `default` access policy (full data access) on the cluster's database | `groupMembers.admin`; `additionalUserAssignedIds` for app identities |

**PIM and approval.** None: access is a direct Redis access-policy assignment, not an Entra group or Azure role.

## ⚠️ Gotchas and limits

- An admin object ID that repeats one already listed (an earlier admin or an app identity, compared without case) throws, naming the object ID. Plain-string IDs are checked before any resource is created; IDs known only at deploy time are checked once they resolve. App identities may share an object ID among themselves.
- Each assignment name is the identity's name with every character other than a letter or digit removed, cut to 60 characters: `name` for an app identity, the object ID for an admin. An empty name, or two identities with the same name (compared without case), throws before any resource is created.
- An admin ID given as an `Output` is named by its list position (`admin0`, `admin1`, …), so reordering the list renames its assignment. Plain strings keep the name stable.
- Changing an assignment's object ID replaces the assignment (delete first, then create).
- Writes the same vault secret names as `Redis`, so moving from one to the other keeps secret consumers working — and two of them with the same name in one vault overwrite each other.

## 🔗 Reference

- Source: `src/database/ManagedRedis.ts`
- Related: [Redis](Redis.md) (deprecated predecessor), [PrivateEndpoint](../vnet/PrivateEndpoint.md), [KeyVault](../vault/KeyVault.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
