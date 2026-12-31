# Postgres

`Postgres` creates an Azure Database for PostgreSQL flexible server and its databases.

```typescript
import { Postgres } from '@drunk-pulumi/azure-components/database';
```

## 🚀 Usage

```typescript
import { Postgres } from '@drunk-pulumi/azure-components/database';
import { ResourceBuilder } from '@drunk-pulumi/azure-components';

const rs = new ResourceBuilder('app', { vaultCreate: {} });

const pg = new Postgres('app-postgres', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  version: '16',
  sku: { name: 'Standard_B2ms', tier: 'Burstable' },
  enableAzureADAdmin: true,
  groupMembers: { admin: ['<dba object id>'] },
  databases: [{ name: 'main' }],
});

export const pgCredentials = pg.getOutputs().credentials;
```

- **Entra admin group.** Only created, and only registered as the server's Microsoft Entra administrator, when `enableAzureADAdmin: true`.
- **Password stays exposed.** `credentials.password` is always set, even when `enablePasswordAuth` is off — it is the break-glass path.
- **High availability.** Zone-redundant by default in a prd stack, unless `sku.tier` is `Burstable` (HA is never set for Burstable) or `highAvailability` is given explicitly.
- **Network defaults open.** `network.publicNetworkAccess` not set and no `network.privateLink` leaves `publicNetworkAccess: Enabled`.
- **Database connection secrets** (`.NET` and Node.js formats) are only written to the vault when `enablePasswordAuth` is on; with it off, none of the password-based strings are usable, so none reach the vault.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| The admin group, only when `enableAzureADAdmin` | `ROL <STACK> <NAME>-POSTGRES-ADMIN`, or `ROL <STACK> <NAME>-ADMIN` when the name already contains `postgres` | nothing | The server's Microsoft Entra administrator (scope: the server) | `groupMembers.admin` |
| — | A user-assigned identity this component creates whenever `defaultUAssignedId` is not given | the vault's `readOnly` group | none | n/a |

**PIM and approval.** None: the admin `AzRole` is created with no `pim` block and no `enablePIM`.

## ⚠️ Gotchas & limits

- Without `defaultUAssignedId`, `Postgres` always creates its own user-assigned identity and joins it to the vault's `readOnly` group — even when `enableEncryption` is off. The identity is only attached to the server when `enableResourceIdentity`, `enableEncryption`, or a default identity is in play; otherwise it exists only to sit in the vault group, unused by the server.
- CMK (`enableEncryption`) needs the subscription's Postgres "CMK Encryption" preview feature registered, independent of this package.
- `maintenanceWindow`, when not overridden, is fixed to Sunday 00:00.
- `backup.geoRedundantBackup` defaults to `Disabled` in every environment; retention defaults to 30 days in prd, 7 elsewhere.

## 🔗 Reference

- Generated API page: [Postgres](../database/Postgres.md).
- Related: [MySql](MySql.md) (same admin-group pattern), [AzSql](AzSql.md), [KeyVault](KeyVault.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
