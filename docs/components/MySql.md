# MySql

`MySql` creates an Azure Database for MySQL flexible server and its databases.

```typescript
import { MySql } from '@drunk-pulumi/azure-components/database';
```

## 🚀 Usage

```typescript
import { MySql } from '@drunk-pulumi/azure-components/database';
import { ResourceBuilder } from '@drunk-pulumi/azure-components';

const rs = new ResourceBuilder('app', { vaultCreate: {} });

const mysql = new MySql('app-mysql', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  sku: { name: 'Standard_B1ms', tier: 'Burstable' },
  enableAzureADAdmin: true,
  groupMembers: { admin: ['<dba object id>'] },
  databases: [{ name: 'main' }],
});

export const mysqlCredentials = mysql.getOutputs().credentials;
```

- **Entra admin group.** Only created, and only registered as the server's Azure AD administrator, when `enableAzureADAdmin: true`. Unlike `Postgres`, the AD admin assignment carries `identityResourceId`, so it needs a user-assigned identity regardless of CMK.
- **Password stays exposed.** `credentials.password` is always set, even though connection-string secrets are always written to the vault.
- **High availability.** Zone-redundant by default in a prd stack, unless `sku.tier` is `Burstable` (HA and `maintenanceWindow` are never set for Burstable) or `highAvailability` is given explicitly.
- **Network defaults open.** `network.publicNetworkAccess` not set and no `network.privateLink` leaves `publicNetworkAccess: Enabled`.
- **Storage default.** `storage.storageSizeGB` defaults to `30` when not given.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| The admin group, only when `enableAzureADAdmin` | `ROL <STACK> <NAME>-MYSQL-ADMIN`, or `ROL <STACK> <NAME>-ADMIN` when the name already contains `mysql` | nothing | The server's Azure AD administrator (scope: the server) | `groupMembers.admin` |
| — | A user-assigned identity this component creates whenever `defaultUAssignedId` is not given | the vault's `readOnly` group | none | n/a |

**PIM and approval.** None: the admin `AzRole` is created with no `pim` block and no `enablePIM`.

## ⚠️ Gotchas & limits

- Without `defaultUAssignedId`, `MySql` always creates its own user-assigned identity and joins it to the vault's `readOnly` group, even when both `enableEncryption` and `enableAzureADAdmin` are off — the identity is created unconditionally, before either feature is checked.
- CMK (`enableEncryption`) needs a user-assigned identity: the platform's `ManagedServiceIdentityType` for MySQL has no system-assigned option.
- `backup.geoRedundantBackup` defaults to `Disabled` in every environment; retention defaults to 30 days in prd, 7 elsewhere.

## 🔗 Reference

- Generated API page: [MySql](../database/MySql.md).
- Related: [Postgres](Postgres.md) (same admin-group pattern), [AzSql](AzSql.md), [KeyVault](KeyVault.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
