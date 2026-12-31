# ManagedRedis

`ManagedRedis` creates an Azure Managed Redis cluster (`Microsoft.Cache/redisEnterprise`) with one TLS-only database. It replaces the deprecated [Redis](Redis.md) (Azure Cache for Redis).

```typescript
import { ManagedRedis } from '@drunk-pulumi/azure-components/database';
```

## 🚀 Usage

```typescript
import { ManagedRedis } from '@drunk-pulumi/azure-components/database';
import { ResourceBuilder } from '@drunk-pulumi/azure-components';

const rs = new ResourceBuilder('app', { vaultCreate: {} });

const cache = new ManagedRedis('app-cache', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  groupMembers: { admin: ['<redis user object id>'] },
});

export const cacheCredentials = cache.getOutputs().credentials;
```

- **No Entra group, ever.** Redis Enterprise does not support Entra groups, so `groupMembers.admin` object IDs are added directly as Redis users; a group object ID there grants nobody.
- **Entra ID only by default.** `enableAccessKeyAuthentication` is off unless set `true`; with it off, `credentials.password` is `undefined` and the database is reached only through an Entra-authenticated identity holding an access policy.
- **Must be private in prd.** Unlike `Redis`/`AzSql`/`Postgres`/`MySql`, this component throws at construction in a prd stack unless `network.privateLink` is set (and `publicNetworkAccess` is not `true`).
- **Defaults.** `sku` defaults to `Balanced_B0`; `highAvailability` defaults to prd-only; `clusteringPolicy` defaults to `EnterpriseCluster` and cannot change once the database exists.
- **Stable names.** Pass plain-string object IDs in `groupMembers.admin` to keep each admin's Redis access-policy assignment name stable across deploys; an ID only known at deploy time (an `Output`) is named by its position in the list instead (`admin0`, `admin1`, …).

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | `defaultUAssignedId`, each entry in `additionalUserAssignedIds`, and each `groupMembers.admin` entry | nothing (no groups exist) | Redis `default` access policy (full data access) on the cluster's one database | `groupMembers.admin`; `additionalUserAssignedIds` for app identities |

**PIM and approval.** None — access is a direct Redis access-policy assignment, not an Entra group or Azure role; there is no PIM path here.

## ⚠️ Gotchas & limits

- An admin object ID listed twice (case-insensitive) throws before any resource is created, naming the object ID. An app identity may share an object ID with another app identity; only an admin repeating an already-seen ID throws.
- Every identity's access-policy assignment name must contain at least one letter or digit after stripping non-alphanumerics, and no two identities may collapse to the same assignment name (case-insensitive) — either failure throws before any resource is created.
- `clusteringPolicy` cannot be changed once the database exists (platform limit, not enforced by this code).
- Writes the same vault secret names as `Redis` (`<name>-redis-host`, `-conn-nodejs`, `-conn-dotnet`, `-conn-python`, `-conn`), so replacing one with the other keeps secret consumers working.

## 🔗 Reference

- Generated API page: none yet (the docs generator has not written one).
- Related: [Redis](Redis.md) (deprecated predecessor), [KeyVault](../vault/KeyVault.md). Also reachable through `AppResources.managedRedis`.
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
