# PrivateEndpoint

Creates a private endpoint for an Azure resource, picks the right private-link sub-resource for the service type, and adds a [PrivateDnsZone](PrivateDnsZone.md) for that one resource, linked to the endpoint's virtual network, so the resource's name resolves to its private IP.

```typescript
import { PrivateEndpoint } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** stable
> **Also created by:** the `network.privateLink` input of [KeyVault](../vault/KeyVault.md), [StorageAccount](../storage/StorageAccount.md), [AzSql](../database/AzSql.md), [MySql](../database/MySql.md), [Postgres](../database/Postgres.md), [Redis](../database/Redis.md), [ManagedRedis](../database/ManagedRedis.md), [AppConfig](../app/AppConfig.md), [SignalR](../app/SignalR.md), [ContainerRegistry](../aks/ContainerRegistry.md), [AzSearch](../services/AzSearch.md), [ServiceBus](../services/ServiceBus.md) and [Apim](../apim/Apim.md)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: a private endpoint for an existing Key Vault in an existing subnet. `resourceInfo` takes the `azure-native` resource itself, not a component's outputs.

```typescript
import * as keyvault from '@pulumi/azure-native/keyvault';
import { PrivateEndpoint } from '@drunk-pulumi/azure-components/vnet';

const rsGroup = { resourceGroupName: 'rg', location: 'eastus' };
const vault = keyvault.Vault.get('vault', '<key vault id>');

const pe = new PrivateEndpoint('vault-pe', {
  rsGroup,
  type: 'keyVault',
  resourceInfo: vault,
  subnetInfo: { subnetId: '<subnet id>' },
});

export const outputs = pe.getOutputs();
```

Most stacks never create a `PrivateEndpoint` directly: set `network.privateLink` on the component instead (see below).

## 🏭 Production example

`PrivateEndpoint` has no prd check. The settings below are the ones you usually want on a shared hub network.

```typescript
const pe = new PrivateEndpoint('stg-blob-pe', {
  rsGroup,
  type: 'storage',
  storageType: 'blob',                       // required for type 'storage'
  resourceInfo: stg,                         // the azure-native StorageAccount resource
  subnetInfo: {
    subnetId: '<subnet id>',
    staticPrivateIp: '10.0.1.10',            // fixed IP instead of DHCP
  },
  vnetLinks: [{ vnetId: '<hub vnet id>' }],  // resolve the name from the hub vnet too
});
```

## 🧩 Through AppResources / ResourceBuilder

Every component in the "Also created by" list takes a `network.privateLink` input of type `PrivateEndpointType` — `subnetInfo` and `vnetLinks` from the table below. The component fills in `rsGroup`, `type` and `resourceInfo` itself. What `privateLink` does to the component's own public network access is on that component's page.

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  storageAccount: {
    network: {
      privateLink: { subnetInfo: { subnetId: '<subnet id>' } },
      storageEndpointTypes: ['blob', 'queue'],  // one PrivateEndpoint per type; default ['blob']
    },
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. `rsGroup` is on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `type` | `PrivateEndpointServices` | required | The kind of resource. Picks the private DNS zone and the private-link group id — see the table below. |
| `resourceInfo` | `pulumi.CustomResource` | required | The resource to connect. Its `id` is the private-link target, and its name is the first label of the DNS zone. |
| `storageType` | `'blob' \| 'dfs' \| 'file' \| 'queue' \| 'table' \| 'web'` | — | Required when `type` is `'storage'`; ignored otherwise. |
| `subnetInfo.subnetId` | `Input<string>` | required | The subnet the endpoint's network interface goes in. Its virtual network is always linked to the DNS zone. |
| `subnetInfo.staticPrivateIp` | `Input<string>` | — | Gives the endpoint this IP instead of one from DHCP. |
| `vnetLinks` | `Input<{ vnetId: string }>[]` | — | More virtual networks to link to the DNS zone, on top of the subnet's own. |

**Service types.** The DNS zone is named `<resource name>.<zone>` and holds one resource's records only.

| `type` | Zone | Group id |
|---|---|---|
| `azApi` | `privatelink.azure-api.net` | `Gateway` |
| `azSearch` | `privatelink.search.windows.net` | `searchService` |
| `azConfig` | `privatelink.azconfig.io` | `configurationStores` |
| `azurecr` | `privatelink.azurecr.io` | `azurecr` |
| `containerapp` | `privatelink.azurecontainerapps.io` | `containerApps` |
| `keyVault` | `privatelink.vaultcore.azure.net` | `vault` |
| `managedRedis` | `privatelink.redis.azure.net` | `redisEnterprise` |
| `mysql` | `mysql.database.azure.com` | `mysql` |
| `postgres` | `privatelink.postgres.database.azure.com` | `postgresqlServer` |
| `redis` | `privatelink.redis.cache.windows.net` | `redisCache` |
| `serviceBus` | `privatelink.servicebus.windows.net` | `namespace` |
| `signalR` | `privatelink.service.signalr.net` | `signalr` |
| `sqlServer` | `privatelink.database.windows.net` | `sqlServer` |
| `storage` | `privatelink.<storageType>.core.windows.net` | `<storageType>` |

For `managedRedis` the zone is not built from the resource id: it is `<cluster>.<region>.privatelink.redis.azure.net`, taken from the first two labels of the resource's `hostName` output.

## 📤 Outputs

What `getOutputs()` returns. Both are also public properties.

| Property | Type | Notes |
|---|---|---|
| `privateEndpoint` | `Output<{ id: string; privateIpAddresses: string[] }>` | The endpoint's id and the private IPs Azure gave it |
| `privateDnsZone` | `ResourceOutputs` | `id`, `resourceName` and `resourceGroupName` of the DNS zone |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `network:PrivateEndpoint` | always — with one connection `<name>-conn` to `resourceInfo` |
| `<name>-ipconfig` IP configuration on the endpoint | part of the endpoint | `subnetInfo.staticPrivateIp` is set |
| `<resource name>.<zone>` | [PrivateDnsZone](PrivateDnsZone.md) | always, after the endpoint |
| Virtual network links on that zone | `privatedns:VirtualNetworkLink` | one for the subnet's vnet, plus one per `vnetLinks` entry |
| A records `@` and `*` in that zone | `privatedns:PrivateRecordSet` | always — both point at the endpoint's private IPs |

## 🌍 dev vs prd

`PrivateEndpoint` behaves the same in every stack: no check throws or warns on prd.

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- `type: 'storage'` without `storageType` throws `Storage type must be specified for storage private endpoints`. A cast that passes any other unknown `type` throws `Unsupported private endpoint type`.
- `type: 'managedRedis'` with a `resourceInfo` that has no `hostName` output throws before any resource is created.
- The zone holds one resource. Two endpoints for two vaults create two zones (`vault-a.privatelink.vaultcore.azure.net`, `vault-b.privatelink.vaultcore.azure.net`), not one shared `privatelink.vaultcore.azure.net` zone. The endpoint gets no private DNS zone group.
- The `mysql` zone is `mysql.database.azure.com`, with no `privatelink.` label, unlike every other type.
- With `staticPrivateIp`, only the first group id gets the fixed IP. Every type in the table has a single group id.
- Changing the connection (`type`, `storageType` or `resourceInfo`) replaces the endpoint, and the old one is deleted first.

## 🔗 Reference

- Source: `src/vnet/PrivateEndpoint.ts`
- Related: [PrivateDnsZone](PrivateDnsZone.md), [VirtualNetwork](VirtualNetwork.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
