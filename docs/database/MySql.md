# MySql

`MySql` creates an Azure Database for MySQL flexible server and its databases, and adds a generated admin login, an optional Entra admin group, prd high availability and backup defaults, optional CMK, firewall or private-link networking and connection strings in the vault.

```typescript
import { MySql } from '@drunk-pulumi/azure-components/database';
```

> **Status:** stable
> **Also created by:** `AppResources.mySql`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { MySql } from '@drunk-pulumi/azure-components/database';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const mysql = new MySql('app-mysql', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  sku: { name: 'Standard_B1ms', tier: 'Burstable' },
  enableAzureADAdmin: true,
  groupMembers: { admin: ['<dba object id>'] },
  databases: [{ name: 'main' }],
});

export const outputs = mysql.getOutputs();
```

## 🏭 Production example

`MySql` has no prd check that throws or warns, so a public server also deploys in prd. This configuration keeps the server private and gets the prd high-availability default.

```typescript
const mysql = new MySql('app-mysql', {
  ...rs.getOutputs(), // rsGroup, vaultInfo, defaultUAssignedId…
  version: '8.0.21',
  sku: { name: 'Standard_D2ds_v4', tier: 'GeneralPurpose' }, // prd: Burstable gets no high availability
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
  mySql: {
    version: '8.0.21',
    sku: { name: 'Standard_B1ms', tier: 'Burstable' },
    enableAzureADAdmin: true,
    databases: [{ name: 'main' }],
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `{ name: Input<string>; tier: ServerSkuTier }` | required | Compute size and tier (`Burstable`, `GeneralPurpose`, `MemoryOptimized`). |
| `enableAzureADAdmin` | `boolean` | required | Creates the admin group and registers it as the server's Entra administrator. |
| `version` | `Input<string \| ServerVersion>` | Azure's default | MySQL version. |
| `groupMembers.admin` | `Input<string>[]` | — | Members of the server's own Entra admin group. The group is never linked to the env `groupRoles`. |
| `administratorLogin` | `Input<string>` | `<name>-admin-<10 random characters>` | The admin login. Its password is always generated: 20 characters, no special characters, rotated yearly. |
| `databases` | `Array<{ name: string }>` | — | One database per entry. |
| `storage` | `azure-native` `Storage` | `{ storageSizeGB: 30 }` | Server storage. |
| `availabilityZone` | `Input<string>` | `'3'` in prd, else `'1'` | Zone of the primary server. |
| `highAvailability` | `azure-native` `HighAvailability` | zone-redundant in prd, none elsewhere | Ignored for the `Burstable` tier. |
| `maintenanceWindow` | `azure-native` `MaintenanceWindow` | Sunday 00:00 | Ignored for the `Burstable` tier. |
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
| `credentials.host` | `Output<string>` | `<server>.mysql.database.azure.com` |
| `credentials.port` | `string` | `'3306'` |
| `credentials.username` | `Input<string>` | The admin login |
| `credentials.password` | `Output<string>` | The admin password, as a secret |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` identity | `UserAssignedIdentity`, member of the vault's `readOnly` group | `defaultUAssignedId` is not set |
| `<name>` | `dbformysql.Server` | always |
| Admin login suffix and password | `RandomString`, `RandomPassword` | always (the suffix only without `administratorLogin`) |
| CMK key | Key Vault key (`EncryptionKey`) | `enableEncryption` |
| Admin group `ROL <STACK> <NAME>-MYSQL-ADMIN` | Entra group (`AzRole`) | `enableAzureADAdmin` |
| `<name>` Entra administrator | `dbformysql.AzureADAdministrator` | `enableAzureADAdmin` |
| `<name>-<db>` | `dbformysql.Database` | one per `databases` entry |
| `<name>-firewall-allow-all` | `dbformysql.FirewallRule` | `network.allowAllInbound` |
| `<name>-firewall-<i>` | `dbformysql.FirewallRule` | `network.ipRules`, without `allowAllInbound` |
| `<name>` private endpoint | `PrivateEndpoint` (`mysql`) | `network.privateLink` |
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

- **Authentication:** password sign-in is always available. `enableAzureADAdmin` adds Entra sign-in through the admin group.
- **Identity:** a user-assigned identity is attached when `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption` or `enableAzureADAdmin` is set: `defaultUAssignedId`, or the identity this component creates. The Entra administrator uses that identity too. MySQL takes no system-assigned identity here.
- **Encryption:** `enableEncryption` needs `vaultInfo` (it throws without it) and the subscription's MySQL "CMK Encryption" feature. It creates a key in the vault and encrypts the server with it through the attached identity.
- **Secrets written to the vault:**

| Secret | Content | Written when |
|---|---|---|
| `<name>-mysql-host`, `-port`, `-login`, `-pass` | Host, port, admin login, admin password | always |
| `<name>-<db>-mysql-conn-dotnet`, `<name>-<db>-mysql-conn` | `Server=…;Database=…;Uid=…;Pwd=…;SslMode=Require…` | per database |
| `<name>-<db>-mysql-conn-nodejs` | `mysql://<login>:<password>@<host>:3306/<db>?ssl=true&tls=true` | per database |

**Role map**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| The admin group, only with `enableAzureADAdmin` | `ROL <STACK> <NAME>-MYSQL-ADMIN`, or `ROL <STACK> <NAME>-ADMIN` when the name already contains `mysql` | nothing | The server's Entra administrator (scope: the server) | `groupMembers.admin` |
| — | The identity this component creates when `defaultUAssignedId` is not set | the vault's `readOnly` group | none (unwraps the CMK key) | n/a |

**PIM and approval.** None: the admin group is created with no PIM settings.

## ⚠️ Gotchas and limits

- Without `defaultUAssignedId`, the component always creates its own identity and adds it to the vault's `readOnly` group, even when nothing attaches it to the server.
- Of the resource options passed to the component, the server receives only `dependsOn` and `ignoreChanges`.
- `backup`, `maintenanceWindow` and `highAvailability` replace the whole default when given.

## 🔗 Reference

- Source: `src/database/MySql.ts`
- Related: [Postgres](Postgres.md), [AzSql](AzSql.md), [UserAssignedIdentity](../azAd/UserAssignedIdentity.md), [EncryptionKey](../vault/EncryptionKey.md), [PrivateEndpoint](../vnet/PrivateEndpoint.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
