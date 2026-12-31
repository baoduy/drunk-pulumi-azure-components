# Postgres

`Postgres` creates an Azure Database for PostgreSQL flexible server and its databases, and adds a generated admin login, an optional Entra admin group, prd high availability and backup defaults, optional CMK, firewall or private-link networking and connection details in the vault.

```typescript
import { Postgres } from '@drunk-pulumi/azure-components/database';
```

> **Status:** stable
> **Also created by:** `AppResources.postgres`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { Postgres } from '@drunk-pulumi/azure-components/database';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const pg = new Postgres('app-pg', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  version: '16',
  sku: { name: 'Standard_B2ms', tier: 'Burstable' },
  enableAzureADAdmin: true,
  groupMembers: { admin: ['<dba object id>'] },
  databases: [{ name: 'main' }],
});

export const outputs = pg.getOutputs();
```

## 🏭 Production example

`Postgres` has no prd check that throws or warns, so a public server also deploys in prd. This configuration keeps the server private and gets the prd high-availability default.

```typescript
const pg = new Postgres('app-pg', {
  ...rs.getOutputs(), // rsGroup, vaultInfo, defaultUAssignedId…
  version: '16',
  sku: { name: 'Standard_D2ds_v5', tier: 'GeneralPurpose' }, // prd: Burstable gets no high availability
  enableAzureADAdmin: true, // prd: people sign in through the Entra admin group
  groupMembers: { admin: ['<dba group object id>'] },
  enableEncryption: true, // prd: customer-managed key in the vault
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // prd: public access off
  databases: [{ name: 'main' }],
});
```

## 🧩 Through AppResources / ResourceBuilder

`AppResources` names the server after its own name unless the slot gives a `name`, passes its own `vaultInfo`, and shares its `network` with the slot when the slot has none.

```typescript
import { AppResources } from '@drunk-pulumi/azure-components';

new AppResources('my-stack', {
  ...rs.getOutputs(),
  postgres: {
    version: '16',
    sku: { name: 'Standard_B2ms', tier: 'Burstable' },
    enableAzureADAdmin: true,
    databases: [{ name: 'main' }],
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `version` | `Input<string \| PostgresMajorVersion>` | required | PostgreSQL major version. |
| `sku` | `{ name: Input<string>; tier: SkuTier }` | required | Compute size and tier (`Burstable`, `GeneralPurpose`, `MemoryOptimized`). |
| `enableAzureADAdmin` | `boolean` | required | Turns on Entra authentication and creates the admin group registered as the server's Entra administrator. |
| `enablePasswordAuth` | `boolean` | `false` | Turns on password authentication and writes the per-database connection strings to the vault. |
| `groupMembers.admin` | `Input<string>[]` | — | Members of the server's own Entra admin group. The group is never linked to the env `groupRoles`. |
| `administratorLogin` | `Input<string>` | `<name>-admin-<10 random characters>` | The admin login. Its password is always generated: 20 characters, no special characters, rotated yearly. |
| `databases` | `Array<{ name: string }>` | — | One database per entry. |
| `storage` | `azure-native` `Storage` | `{ storageSizeGB: 32 }` | Server storage. |
| `availabilityZone` | `Input<string>` | `'3'` in prd, else `'1'` | Zone of the primary server. |
| `highAvailability` | `azure-native` `HighAvailability` | zone-redundant in prd, none elsewhere | Ignored for the `Burstable` tier. |
| `maintenanceWindow` | `azure-native` `MaintenanceWindow` | Sunday 00:00 | Custom maintenance window. |
| `backup` | `azure-native` `Backup` | geo-redundant backup off; retention 30 days in prd, else 7 | Backup settings; a given value replaces the whole default. |
| `network.publicNetworkAccess` | `boolean` | — | `true` keeps public access on even with a private link. |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint and turns public access off, unless `publicNetworkAccess` is `true`. |
| `network.allowAllInbound` | `boolean` | — | Adds a firewall rule for every IPv4 address. `ipRules` is then ignored. |
| `network.ipRules` | `Input<string[]>` | — | One firewall rule per IP address or CIDR range. |

## 📤 Outputs

What `getOutputs()` returns. `id`, `resourceName` and `credentials` are also public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Server resource id |
| `resourceName` | `Output<string>` | Server name |
| `resourceGroupName` | `Output<string>` | |
| `credentials.host` | `Output<string>` | `<server>.postgres.database.azure.com` |
| `credentials.port` | `string` | `'5432'` |
| `credentials.username` | `Input<string>` | The admin login |
| `credentials.password` | `Output<string>` | The admin password, as a secret. Set even when `enablePasswordAuth` is off. |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `dbforpostgresql.Server` | always |
| Admin login suffix and password | `RandomString`, `RandomPassword` | always (the suffix only without `administratorLogin`) |
| `<name>` identity | `UserAssignedIdentity`, member of the vault's `readOnly` group | `defaultUAssignedId` is not set |
| CMK key | Key Vault key (`EncryptionKey`) | `enableEncryption` |
| Admin group `ROL <STACK> <NAME>-POSTGRES-ADMIN` | Entra group (`AzRole`) | `enableAzureADAdmin` |
| `<name>` Entra administrator | `dbforpostgresql.AdministratorsMicrosoftEntra` | `enableAzureADAdmin` |
| `<name>-<db>` | `dbforpostgresql.Database` | one per `databases` entry |
| `<name>-firewall-allow-all` | `dbforpostgresql.FirewallRule` | `network.allowAllInbound` |
| `<name>-firewall-<i>` | `dbforpostgresql.FirewallRule` | `network.ipRules`, without `allowAllInbound` |
| `<name>` private endpoint | `PrivateEndpoint` (`postgres`) | `network.privateLink` |
| Vault secrets (below) | Key Vault secrets | `vaultInfo` is set |

## 🌍 dev vs prd

No prd check throws or warns. These defaults change with the environment:

| Setting | dev / sandbox | prd |
|---|---|---|
| Public network access | `Enabled` unless `network.privateLink` | same — nothing blocks a public server |
| Availability zone | `'1'` | `'3'` |
| High availability | none | `ZoneRedundant`, standby in zone `'2'` when the primary is in `'1'`, else `'1'` (not for `Burstable`) |
| Backup retention | 7 days | 30 days |

## 🔐 Security and access

- **Authentication:** Entra authentication follows `enableAzureADAdmin`, password authentication follows `enablePasswordAuth`. Both default to off unless set.
- **Identity:** a user-assigned identity is attached when `enableResourceIdentity`, `defaultUAssignedId` or `enableEncryption` is set: `defaultUAssignedId`, or the identity this component creates. PostgreSQL takes no system-assigned identity here.
- **Encryption:** `enableEncryption` needs `vaultInfo` (it throws without it) and the subscription's PostgreSQL "CMK Encryption" feature. It creates a key in the vault and encrypts the server with it through the attached identity.
- **Secrets written to the vault:**

| Secret | Content | Written when |
|---|---|---|
| `<name>-postgres-host`, `-port`, `-login`, `-pass` | Host, port, admin login, admin password | always |
| `<name>-<db>-postgres-conn-dotnet`, `<name>-<db>-postgres-conn` | `Host=…;Database=…;Username=…;Password=…;SslMode=Require…` | `enablePasswordAuth`, per database |
| `<name>-<db>-postgres-conn-nodejs` | `postgresql://<login>:<password>@<host>:5432/<db>?sslmode=require` | `enablePasswordAuth`, per database |

**Role map**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| The admin group, only with `enableAzureADAdmin` | `ROL <STACK> <NAME>-POSTGRES-ADMIN`, or `ROL <STACK> <NAME>-ADMIN` when the name already contains `postgres` | nothing | The server's Entra administrator (scope: the server) | `groupMembers.admin` |
| — | The identity this component creates when `defaultUAssignedId` is not set | the vault's `readOnly` group | none (unwraps the CMK key) | n/a |

**PIM and approval.** None: the admin group is created with no PIM settings.

## ⚠️ Gotchas and limits

- Without `defaultUAssignedId`, the component always creates its own identity and adds it to the vault's `readOnly` group, even when nothing attaches it to the server.
- With both `enableAzureADAdmin` and `enablePasswordAuth` off, both sign-in methods are set to `Disabled`.
- The admin login and password reach the vault (`-postgres-login`, `-postgres-pass`) even when password authentication is off.
- `backup`, `maintenanceWindow` and `highAvailability` replace the whole default when given.

## 🔗 Reference

- Source: `src/database/Postgres.ts`
- Related: [MySql](MySql.md), [AzSql](AzSql.md), [UserAssignedIdentity](../azAd/UserAssignedIdentity.md), [EncryptionKey](../vault/EncryptionKey.md), [PrivateEndpoint](../vnet/PrivateEndpoint.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
