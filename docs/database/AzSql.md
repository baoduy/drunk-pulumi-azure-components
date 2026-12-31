# AzSql

`AzSql` creates an Azure SQL logical server, its databases and an optional elastic pool.

```typescript
import { AzSql } from '@drunk-pulumi/azure-components/database';
```

## 🚀 Usage

```typescript
import { AzSql } from '@drunk-pulumi/azure-components/database';
import { ResourceBuilder } from '@drunk-pulumi/azure-components';

const rs = new ResourceBuilder('app', { vaultCreate: {} });

const sql = new AzSql('app-sql', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  administrators: { azureAdOnlyAuthentication: true },
  groupMembers: { admin: ['<dba object id>'] },
  databases: { main: { sku: { name: 'Basic', tier: 'Basic', capacity: 0 } } },
  network: { publicNetworkAccess: true },
});

export const sqlCredentials = sql.getOutputs().credentials;
```

- **Admin login stays live.** Even with `administrators.azureAdOnlyAuthentication: true`, a random SQL admin login and password are still generated as a break-glass path and exposed on `credentials`.
- **Network defaults open.** `network.publicNetworkAccess` not set and no `network.privateLink` leaves the server reachable from the internet (`publicNetworkAccess: Enabled`); `network.allowAllInbound` additionally opens every IP (`0.0.0.0`–`255.255.255.255`). Nothing here blocks this in a prd stack.
- **Vulnerability Assessment / Defender.** On by default in a prd stack, or whenever `vulnerabilityAssessment` is supplied; `enabled: false` also drops the storage copy of the audit even with `logStorage` set. Retention defaults to 30 days in prd, 7 elsewhere.
- **Server audit.** The `ExtendedServerBlobAuditingPolicy` is created only when `logWorkspace`/`logStorage` is given or the vulnerability assessment has its own storage — otherwise no audit resource exists at all.
- **CMK.** `enableEncryption: true` creates a 3072-bit Key Vault key and an `EncryptionProtector` with auto key rotation. Without `defaultUAssignedId`, the server's own identity unwraps the key and joins the vault's `readOnly` group; with one, the server uses it instead and joins nothing.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| The admin group | `ROL <STACK> <NAME>-SQL-ADMIN`, or `ROL <STACK> <NAME>-ADMIN` when the SQL name already contains `sql` | nothing | The server's Microsoft Entra administrator (`administrators`, scope: the server). Entra-only auth (`azureADOnlyAuthentication: true`) only while the group's object ID has resolved; `administrators.azureAdOnlyAuthentication: false` keeps SQL auth alongside it. | `groupMembers.admin` |
| — | The server's own system/user-assigned identity, only when `enableEncryption` is on and `defaultUAssignedId` is not given | the vault's `readOnly` group | none (reads the vault to unwrap the TDE key) | n/a |

**PIM and approval.** None: `AzSql` passes no `pim` block to its admin `AzRole`, and sets no `enablePIM`.

## ⚠️ Gotchas & limits

- A PIM setting outside its limits is not a concern here — this component never turns PIM on for its admin group; configure it yourself by wrapping the group's object ID if needed.
- `elasticPoolCreate.zoneRedundant` and `autoPauseDelay` only get their automatic defaults for recognizable SKU names/tiers (`GeneralPurpose`/`BusinessCritical`/`Premium` tiers or `GP_`/`BC_`/`P<n>` names for zone redundancy; `_S_` in the name for serverless auto-pause); an unresolved SKU `Input` or an unrecognized name gets no default.
- Hyperscale databases (`tier: Hyperscale` or a `HS_` SKU name) get no default `requestedBackupStorageRedundancy` and are excluded from the prd differential-backup policy.
- The vulnerability assessment never creates a `SqlVulnerabilityAssessmentsSetting`: Defender for Azure SQL already owns that sub-resource once the Defender plan is on, and creating it again fails the deploy.

## 🔗 Reference

- Generated API page: [AzSql](AzSql.md).
- Related: [Postgres](Postgres.md), [MySql](MySql.md) (same admin-group pattern), [DiskEncryptionSet](../vm/DiskEncryptionSet.md), [KeyVault](../vault/KeyVault.md).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
