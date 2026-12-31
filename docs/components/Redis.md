# Redis

Deprecated: Azure Cache for Redis retires (Basic, Standard and Premium on 30 Sep 2028; Enterprise on 31 Mar 2027). Use [ManagedRedis](ManagedRedis.md) instead.

`Redis` creates a classic Azure Cache for Redis instance.

```typescript
import { Redis } from '@drunk-pulumi/azure-components/database';
```

## 🚀 Usage

```typescript
import { Redis } from '@drunk-pulumi/azure-components/database';
import { ResourceBuilder } from '@drunk-pulumi/azure-components';

const rs = new ResourceBuilder('app', { vaultCreate: {} });

const cache = new Redis('app-cache', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  sku: { name: 'Basic', family: 'C', capacity: 0 },
  disableAccessKeyAuthentication: false,
});

export const cacheCredentials = cache.getOutputs().credentials;
```

- **No Entra group, ever.** Access is granted directly as a per-identity Redis access policy, never through an Entra group.
- **Access keys on by default.** Unlike `ManagedRedis`, `disableAccessKeyAuthentication` must be set `true` to turn off `credentials.password`.
- **Defaults.** `sku` falls back to `{ name: 'Basic', family: 'C', capacity: 0 }`; `redisVersion` defaults to `6.0`; non-SSL port is always off; `zones` only applies to the `Premium` family.
- **Maintenance window.** Falls back to Sunday 00:00 UTC, 5-hour window, when `scheduleEntries` is not given.
- **Network.** `publicNetworkAccess` defaults to `Enabled` unless `network.privateLink` is set; there is no prd guard forcing a private deployment.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| — | `defaultUAssignedId`, when given | nothing (no groups exist) | Redis `Data Contributor` access policy (cache) | n/a (comes from `defaultUAssignedId`) |
| — | each entry in `additionalUserAssignedIds` | nothing | the entry's own `accessPolicy` (`Data Owner` / `Data Contributor` / `Data Reader`), scoped to the cache | `additionalUserAssignedIds` |

**PIM and approval.** None — access is a direct Redis access-policy assignment, not an Entra group or Azure role.

## ⚠️ Gotchas & limits

- An access-policy assignment's object ID is treated as immutable by Azure: changing it replaces the assignment (`replaceOnChanges: ['objectId']`, `deleteBeforeReplace: true`) rather than updating it in place.
- No prd network guard runs for this component: `network.publicNetworkAccess` left unset defaults the cache open to the internet even in prd.
- Writes the same vault secret names as `ManagedRedis`.

## 🔗 Reference

- Generated API page: [Redis](../database/Redis.md).
- Related: [ManagedRedis](ManagedRedis.md) (replacement), [KeyVault](KeyVault.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
