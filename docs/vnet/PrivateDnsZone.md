# PrivateDnsZone

Creates an Azure private DNS zone, links it to one or more virtual networks (no auto-registration), and adds A records with a fixed one-hour TTL.

```typescript
import { PrivateDnsZone } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** stable
> **Also created by:** [PrivateEndpoint](PrivateEndpoint.md) (one zone per endpoint) and [Logs](../logs/Logs.md) (the Azure Monitor private link zones)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack. The component name is the zone name.

```typescript
import { PrivateDnsZone } from '@drunk-pulumi/azure-components/vnet';

const zone = new PrivateDnsZone('internal.example.com', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  vnetLinks: [{ vnetId: '<vnet id>' }],
});

export const outputs = zone.getOutputs();
```

## 🏭 Production example

`PrivateDnsZone` has no prd check. A zone shared by a hub and a spoke network, with records:

```typescript
const zone = new PrivateDnsZone('internal.example.com', {
  rsGroup: { resourceGroupName: 'rg-dns', location: 'eastus' },
  vnetLinks: [{ vnetId: '<hub vnet id>' }, { vnetId: '<spoke vnet id>' }], // one link per vnet
  aRecords: [
    { name: '@', ipv4Address: ['10.0.1.4'] },          // the zone apex
    { name: 'api', ipv4Address: ['10.0.1.5', '10.0.1.6'] },
  ],
});
```

## ⚙️ Inputs

Only the inputs this component adds. `rsGroup` is on the [Common inputs](../types.md) page; only its `resourceGroupName` is used.

| Input | Type | Default | What it does |
|---|---|---|---|
| `vnetLinks` | `Input<{ vnetId: Input<string> }>[]` | required | Links the zone to each virtual network, with auto-registration off. An empty array creates no link. |
| `aRecords` | `{ name: string; ipv4Address: Input<Input<string>[]> }[]` | — | One A record set per entry, holding every address in `ipv4Address`. Use `@` for the apex and `*` for a wildcard. |

## 📤 Outputs

What `getOutputs()` returns. `id` and `resourceName` are also public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id of the zone |
| `resourceName` | `Output<string>` | The zone name |
| `resourceGroupName` | `Output<string>` | `rsGroup.resourceGroupName` |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` zone (Pulumi name: dots replaced by `-`) | `privatedns:PrivateZone` | always, in location `global` |
| `<zone>-<vnet name>` link | `privatedns:VirtualNetworkLink` | one per `vnetLinks` entry |
| `<zone>-<record>-A` record set | `privatedns:PrivateRecordSet` | one per `aRecords` entry, TTL 3600 |

A link whose Pulumi name would be longer than 55 characters is named by a hash of that name instead.

## 🌍 dev vs prd

`PrivateDnsZone` behaves the same in every stack: no check throws or warns on prd.

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- The zone and its records are always in location `global`; `rsGroup.location` is ignored.
- The TTL is fixed at 3600 seconds and cannot be set.
- Records are deleted with the zone (`deletedWith`).
- Only A records can be passed in. The public `addARecords` and `addRecordSet` methods take the underlying `PrivateZone` resource, which the component does not expose, so add other record types with `azure-native`'s `PrivateRecordSet` and the `resourceName` output.
- The links are created inside an `apply` on `vnetLinks`. When a vnet id is not known at preview time (a vnet created in the same deployment), the links do not show in `pulumi preview`.
- Changing a link replaces it, and the old link is deleted first.

## 🔗 Reference

- Source: `src/vnet/PrivateDnsZone.ts`
- Related: [PrivateEndpoint](PrivateEndpoint.md), [DnsZone](DnsZone.md) (public zones), [VirtualNetwork](VirtualNetwork.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
