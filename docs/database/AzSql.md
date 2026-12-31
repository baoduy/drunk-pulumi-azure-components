# AzSql

`AzSql` creates an Azure SQL logical server with its databases and an optional elastic pool, and adds an Entra admin group, a generated admin login, TLS 1.2, Defender alerts and auditing, prd backup defaults, optional CMK (TDE) and connection strings in the vault.

```typescript
import { AzSql } from '@drunk-pulumi/azure-components/database';
```

> **Status:** stable
> **Also created by:** `AppResources.azSql`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { AzSql } from '@drunk-pulumi/azure-components/database';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const sql = new AzSql('app-sql', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  administrators: { azureAdOnlyAuthentication: true },
  groupMembers: { admin: ['<dba object id>'] },
  databases: { main: { sku: { name: 'Basic', tier: 'Basic', capacity: 0 } } },
});

export const outputs = sql.getOutputs();
```

## 🏭 Production example

`AzSql` has no prd check that throws or warns, so a public server also deploys in prd. This configuration keeps the server private and sends its audit to a workspace.

```typescript
const sql = new AzSql('app-sql', {
  ...rs.getOutputs(), // rsGroup, vaultInfo, defaultUAssignedId…
  administrators: { azureAdOnlyAuthentication: true }, // prd: no password connection string in the vault
  groupMembers: { admin: ['<dba group object id>'] },
  enableEncryption: true, // prd: TDE with a customer-managed key in the vault
  logWorkspace: { id: '<log analytics workspace id>' }, // prd: server audit and database logs go somewhere
  vulnerabilityAssessment: { alertEmails: ['dba@example.com'] },
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // prd: public access off
  databases: { main: { sku: { name: 'GP_Gen5_2', tier: 'GeneralPurpose' } } },
});
```

## 🧩 Through AppResources / ResourceBuilder

`AppResources` names the server after its own name unless the slot gives a `name`, passes its own `vaultInfo`, and shares its `network` with the slot when the slot has none.

```typescript
import { AppResources } from '@drunk-pulumi/azure-components';

new AppResources('my-stack', {
  ...rs.getOutputs(),
  azSql: {
    administrators: { azureAdOnlyAuthentication: true },
    groupMembers: { admin: ['<dba object id>'] },
    databases: { main: { sku: { name: 'Basic', tier: 'Basic', capacity: 0 } } },
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`, `logWorkspace`, `logStorage`, `logCategories`, `metricCategories`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `administrators.azureAdOnlyAuthentication` | `boolean` | required | `true` turns on Entra-only authentication and writes no password connection string to the vault. `false` keeps SQL authentication beside Entra and writes one. |
| `administrators.useDefaultUAssignedIdForConnection` | `boolean` | `false` | With `defaultUAssignedId`, also writes a connection string for that identity to the vault. |
| `administrators.additionalUAssignedClientIds` | `Record<string, Input<string>>` | — | One extra connection string per entry: the key names the secret, the value is the identity's client ID. |
| `groupMembers.admin` | `Input<string>[]` | — | Members of the server's own Entra admin group. The group is never linked to the env `groupRoles`. |
| `administratorLogin` | `Input<string>` | `<name>-admin-<10 random characters>` | The SQL admin login. Its password is always generated: 20 characters, no special characters, rotated yearly. |
| `version` | `string` | `'12.0'` | Server version. |
| `databases` | `Record<string, AzSqlDbType>` | — | One database per key. The key is the database name unless `databaseName` is set. Each entry takes the `azure-native` `sql.Database` inputs plus `sku` (`{ name, tier?, capacity?, family?, size? }`). |
| `elasticPoolCreate` | `{ sku, maxSizeGB?, autoPauseDelay?, availabilityZone?, highAvailabilityReplicaCount?, licenseType?, perDatabaseSettings?, zoneRedundant? }` | — | Creates an elastic pool and puts every database in it. Pooled databases ignore their own `sku`. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public access on even with a private link. |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint and turns public access off, unless `publicNetworkAccess` is `true`. |
| `network.allowAllInbound` | `boolean` | — | Adds a firewall rule for every IPv4 address. `ipRules` is then ignored. |
| `network.ipRules` | `Input<string[]>` | — | One firewall rule per IP address or CIDR range. |
| `network.subnets` | `Input<{ id: string }[]>` | — | One virtual network rule per subnet. The subnet needs the `Microsoft.Sql` service endpoint. |
| `vulnerabilityAssessment.enabled` | `boolean` | `true` in prd, or when the block is given | Turns on the server security alert policy (Microsoft Defender for Azure SQL). `false` also drops the storage copy of the audit. |
| `vulnerabilityAssessment.logStorage` | `ResourceWithGroupInputs` | — | Storage account for alert logs and a storage copy of the server audit. Its access key is read from the vault secret `<storage name>-key1` when `vaultInfo` is set, otherwise from Azure. |
| `vulnerabilityAssessment.alertEmails` | `Input<string[]>` | — | Extra alert recipients. Subscription admins are always emailed. |
| `vulnerabilityAssessment.retentionDays` | `number` | `30` in prd, else `7` | Retention of alert and audit logs, used as given, `0` included. |
| `federatedClientId`, `isIPv6Enabled`, `restrictOutboundNetworkAccess` | `azure-native` `sql.Server` inputs | — | Passed to the server as given. |

## 📤 Outputs

What `getOutputs()` returns. `id`, `resourceName` and `credentials` are also public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Server resource id |
| `resourceName` | `Output<string>` | Server name |
| `resourceGroupName` | `Output<string>` | |
| `credentials.host` | `Output<string>` | `<server>.database.windows.net` |
| `credentials.port` | `string` | `'1433'` |
| `credentials.username` | `Input<string>` | The SQL admin login |
| `credentials.password` | `Output<string>` | The SQL admin password, as a secret. Set even with `azureAdOnlyAuthentication: true`: it is the break-glass login. |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| Admin group `ROL <STACK> <NAME>-SQL-ADMIN` | Entra group (`AzRole`) | always |
| `<name>` | `sql.Server` | always |
| Admin login suffix and password | `RandomString`, `RandomPassword` | always (the suffix only without `administratorLogin`) |
| `<name>-elasticPool` | `sql.ElasticPool` | `elasticPoolCreate` is set |
| `<name>-<db>` | `sql.Database` | one per `databases` entry |
| `<name>-<db>-backup` | `sql.BackupShortTermRetentionPolicy` | prd, per database that is not Hyperscale: differential backup every 12 hours, 7 days of point-in-time restore |
| `<name>-<db>-diag` | `monitor.DiagnosticSetting` | `logWorkspace` or `logStorage` is set: `Errors`, `Timeouts`, `Deadlocks` unless `logCategories` replaces them |
| `<name>-diag` on the `master` database | `monitor.DiagnosticSetting` | `logWorkspace` or `logStorage` is set: `SQLSecurityAuditEvents`, `DevOpsOperationsAudit` |
| `<name>-audit` | `sql.ExtendedServerBlobAuditingPolicy` | `logWorkspace`/`logStorage` is set, or the vulnerability assessment is on with `logStorage` |
| `<name>-alert` | `sql.ServerSecurityAlertPolicy` | the vulnerability assessment is on |
| CMK key | Key Vault key (3072-bit `EncryptionKey`) | `enableEncryption` |
| `<name>-encryptionProtector` | `sql.EncryptionProtector` (auto rotation on) | `enableEncryption` |
| Vault `readOnly` group membership for the server identity | Entra group member | `enableEncryption` without `defaultUAssignedId` |
| `<name>-allows-all` | `sql.FirewallRule` | `network.allowAllInbound` |
| `<name>-fwRule-<i>` | `sql.FirewallRule` | `network.ipRules`, without `allowAllInbound` |
| `<name>-sub-<subnet>` | `sql.VirtualNetworkRule` | `network.subnets` |
| `<name>` private endpoint | `PrivateEndpoint` (`sqlServer`) | `network.privateLink` |
| Vault secrets (below) | Key Vault secrets | `vaultInfo` is set and `databases` has entries |

## 🌍 dev vs prd

No prd check throws or warns. These defaults change with the environment:

| Setting | dev / sandbox | prd |
|---|---|---|
| Public network access | `Enabled` unless `network.privateLink` | same — nothing blocks a public server |
| Defender alert policy | only when `vulnerabilityAssessment` is given | on unless `vulnerabilityAssessment.enabled: false` |
| Alert and audit retention | 7 days | 30 days |
| Zone redundancy (standalone databases and the pool) | off | on for zone-capable SKUs: tiers `GeneralPurpose`, `BusinessCritical`, `Premium`, or names starting `GP_`, `BC_`, `P<n>` |
| Backup storage redundancy | `Local` | `Zone` (Hyperscale: no default) |
| Short-term backup policy | none | 12-hour differential, 7 days (not Hyperscale) |
| Serverless auto-pause (SKU name contains `_S_`) | 60 minutes | never (`-1`) |

## 🔐 Security and access

- **Authentication:** the Entra admin group is registered as the server's Entra administrator. Entra-only authentication follows `administrators.azureAdOnlyAuthentication` once the group's object ID has resolved. A SQL admin login and password always exist.
- **Identity:** the server gets an identity when `enableResourceIdentity`, `enableEncryption` or `defaultUAssignedId` is set: user-assigned with `defaultUAssignedId` (system and user-assigned when `enableResourceIdentity` is also set), otherwise system-assigned.
- **Encryption:** `enableEncryption` needs `vaultInfo` (it throws without it). It creates a 3072-bit key in the vault and makes it the TDE protector with auto rotation. Without `defaultUAssignedId` the server's own identity unwraps the key and joins the vault's `readOnly` group; with one, that identity is used and nothing joins.
- **Network:** TLS 1.2 minimum. Public access stays on unless `network.privateLink` is set.
- **Secrets written to the vault** (one set per database, `<db>` is the database name):

| Secret | Content | Written when |
|---|---|---|
| `<db>-sql-default-sysid-conn` | Connection string with `Authentication="Active Directory Default"` | always |
| `<db>-sql-default-uid-conn` | Same, with `User Id` set to the default identity's principal ID | `defaultUAssignedId` and `administrators.useDefaultUAssignedIdForConnection` |
| `<db>-sql-password-conn` | Connection string with the admin login and password | `administrators.azureAdOnlyAuthentication: false` |
| `<db>-sql-<key>-conn` | `Active Directory Default` string with `User Id` set to the client ID | one per `administrators.additionalUAssignedClientIds` entry |

**Role map**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| The admin group | `ROL <STACK> <NAME>-SQL-ADMIN`, or `ROL <STACK> <NAME>-ADMIN` when the name already contains `sql` | nothing | The server's Entra administrator (scope: the server) | `groupMembers.admin` |
| — | The server's own identity, only with `enableEncryption` and no `defaultUAssignedId` | the vault's `readOnly` group | none (reads the vault to unwrap the TDE key) | n/a |

**PIM and approval.** None: the admin group is created with no PIM settings.

## ⚠️ Gotchas and limits

- The admin group is created even when `groupMembers` is not set; it is then an empty group.
- Vault secret names start with the database name, not the server name: two `AzSql` servers that write to the same vault and both have a database called `main` write the same `main-sql-…` secrets.
- Zone redundancy and auto-pause defaults only apply to SKU names and tiers given as plain strings. An unresolved `Input` or an unrecognised name gets no default.
- A pooled database inherits zone redundancy from its pool; only its own `zoneRedundant` is passed.
- `logCategories` and `metricCategories` change the database diagnostic settings only. The `master` setting always sends the two audit categories.
- No `SqlVulnerabilityAssessmentsSetting` is created: Defender for Azure SQL creates that sub-resource itself once its plan is on, and a second create fails the deploy. The subscription needs the Defender for Azure SQL plan.

## 🔗 Reference

- Source: `src/database/AzSql.ts`
- Related: [Postgres](Postgres.md), [MySql](MySql.md), [AzRole](../azAd/AzRole.md), [EncryptionKey](../vault/EncryptionKey.md), [PrivateEndpoint](../vnet/PrivateEndpoint.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
