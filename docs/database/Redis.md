# Redis

`Redis` creates a classic Azure Cache for Redis instance, and adds TLS-only access, a default maintenance window, direct Redis access policies for identities, firewall or private-link networking and connection strings in the vault.

```typescript
import { Redis } from '@drunk-pulumi/azure-components/database';
```

> **Status:** deprecated — Azure Cache for Redis retires (Basic, Standard and Premium on 30 Sep 2028; Enterprise on 31 Mar 2027). Use [ManagedRedis](ManagedRedis.md) instead.
> **Also created by:** `AppResources.redis`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { Redis } from '@drunk-pulumi/azure-components/database';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const cache = new Redis('app-cache', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  sku: { name: 'Basic', family: 'C', capacity: 0 },
  disableAccessKeyAuthentication: false,
});

export const outputs = cache.getOutputs();
```

## 🏭 Production example

`Redis` has no prd check that throws or warns, so a public cache also deploys in prd. This configuration keeps the cache private and Entra-only.

```typescript
const cache = new Redis('app-cache', {
  ...rs.getOutputs(), // rsGroup, vaultInfo, defaultUAssignedId…
  sku: { name: 'Premium', family: 'P', capacity: 1 }, // prd: Premium spreads over zones 1, 2, 3
  disableAccessKeyAuthentication: true, // prd: no access keys, identities only
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // prd: public access off
});
```

## 🧩 Through AppResources / ResourceBuilder

`AppResources` names the cache after its own name unless the slot gives a `name`, passes its own `vaultInfo`, and shares its `network` with the slot when the slot has none.

```typescript
import { AppResources } from '@drunk-pulumi/azure-components';

new AppResources('my-stack', {
  ...rs.getOutputs(),
  redis: {
    sku: { name: 'Basic', family: 'C', capacity: 0 },
    disableAccessKeyAuthentication: false,
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `{ name: 'Basic' \| 'Standard' \| 'Premium'; family: 'C' \| 'P'; capacity: Input<number> }` | required | Cache size. `C` family for Basic/Standard (0–6), `P` for Premium (1–4). |
| `disableAccessKeyAuthentication` | `boolean` | required | `true` turns access keys off; `credentials.password` is then `undefined`. |
| `additionalUserAssignedIds` | `Array<{ name: string; accessPolicy: 'Data Owner' \| 'Data Contributor' \| 'Data Reader'; principalId: Input<string> }>` | — | One access-policy assignment per entry. `principalId` is the object ID, not the client ID. |
| `redisVersion` | `Input<string>` | `'6.0'` | Redis version. |
| `zones` | `Input<string[]>` | `['1', '2', '3']` in prd, none elsewhere | Used only when `sku.name` is `'Premium'`. |
| `scheduleEntries` | `azure-native` `ScheduleEntry[]` | Sunday 00:00 UTC, 5 hours | Patch schedule. |
| `replicasPerMaster`, `replicasPerPrimary`, `tenantSettings`, `redisConfiguration` | `azure-native` `redis.Redis` inputs | — | Passed to the cache as given. |
| `network.subnetId`, `network.staticIP` | `Input<string>` | — | Deploys the cache into a subnet, optionally on a fixed IP. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public access on even with a private link. |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint and turns public access off, unless `publicNetworkAccess` is `true`. |
| `network.allowAllInbound` | `boolean` | — | Adds a firewall rule for every IPv4 address. `ipRules` is then ignored. |
| `network.ipRules` | `Input<string[]>` | — | One firewall rule per IP address or CIDR range. |

## 📤 Outputs

What `getOutputs()` returns. `id`, `resourceName`, `privateLink` and `credentials` are also public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Cache resource id |
| `resourceName` | `Output<string>` | Cache name |
| `resourceGroupName` | `Output<string>` | |
| `privateLink` | `PrivateEndpoint` outputs \| `undefined` | Set when `network.privateLink` is given |
| `credentials.host` | `Output<string>` | The cache host name |
| `credentials.port` | `string` | `'6380'` (the TLS port) |
| `credentials.password` | `Output<string>` \| `undefined` | The primary access key, as a secret; `undefined` when `disableAccessKeyAuthentication` is `true` |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `redis.Redis` | always |
| `<name>` patch schedule | `redis.PatchSchedule` | always |
| `<name>-default-uid-policy` | `redis.AccessPolicyAssignment` (`Data Contributor`) | `defaultUAssignedId` is set |
| `<name>-<entry name>-<access policy>` | `redis.AccessPolicyAssignment` | one per `additionalUserAssignedIds` entry |
| `<name>-firewall-allow-all` (non-alphanumeric characters of `<name>` become `_`) | `redis.FirewallRule` | `network.allowAllInbound` |
| `<name>-firewall-<i>` | `redis.FirewallRule` | `network.ipRules`, without `allowAllInbound` |
| `<name>` private endpoint | `PrivateEndpoint` (`redis`) | `network.privateLink` |
| Vault secrets (below) | Key Vault secrets | `vaultInfo` is set |

## 🌍 dev vs prd

No prd check throws or warns. These defaults change with the environment:

| Setting | dev / sandbox | prd |
|---|---|---|
| Public network access | `Enabled` unless `network.privateLink` | same — nothing blocks a public cache |
| Zones (Premium only) | none | `1`, `2`, `3` |

## 🔐 Security and access

- **Identity:** the cache gets an identity when `enableResourceIdentity` or `defaultUAssignedId` is set: user-assigned with `defaultUAssignedId` (system and user-assigned when `enableResourceIdentity` is also set), otherwise system-assigned.
- **Access:** TLS 1.2 minimum; the non-TLS port is always off. Access keys stay on unless `disableAccessKeyAuthentication: true`.
- **Encryption:** no customer-managed key option.
- **Secrets written to the vault:**

| Secret | Content | Written when |
|---|---|---|
| `<name>-redis-host`, `<name>-redis-port` | Host name, `6380` | always |
| `<name>-redis-pass` | The primary access key | access keys are on |
| `<name>-redis-conn-nodejs`, `<name>-redis-conn-python` | `rediss://<host>:6380`, with `:<key>@` before the host when keys are on | always |
| `<name>-redis-conn-dotnet`, `<name>-redis-conn` | `<host>:6380,ssl=True,abortConnect=False`, with `password=<key>,` when keys are on | always |

**Role map**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | `defaultUAssignedId`, when given | nothing (no groups exist) | Redis `Data Contributor` access policy (the cache) | n/a (comes from `defaultUAssignedId`) |
| — | each `additionalUserAssignedIds` entry | nothing | the entry's own `accessPolicy`, scoped to the cache | `additionalUserAssignedIds` |

**PIM and approval.** None: access is a direct Redis access-policy assignment, not an Entra group or Azure role.

## ⚠️ Gotchas and limits

- Changing an assignment's object ID replaces the assignment (delete first, then create): Azure rejects an in-place change.
- Changes to the cache's `name` property are ignored after creation.
- Writes the same vault secret names as `ManagedRedis`. While both are in one stack, give them different names, or they overwrite each other's secrets.

## 🔗 Reference

- Source: `src/database/Redis.ts`
- Related: [ManagedRedis](ManagedRedis.md) (replacement), [PrivateEndpoint](../vnet/PrivateEndpoint.md), [KeyVault](../vault/KeyVault.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
