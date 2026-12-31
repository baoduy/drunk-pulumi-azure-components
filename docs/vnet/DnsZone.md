# DnsZone

Creates a public Azure DNS zone with its record sets, plus child zones that it delegates to with NS records in the parent zone.

```typescript
import { DnsZone } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** stable
> **Also created by:** standalone only

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack. The component name is the zone name.

```typescript
import { DnsZone } from '@drunk-pulumi/azure-components/vnet';

const zone = new DnsZone('example.com', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  name: 'example.com',
});

export const outputs = zone.getOutputs();
```

The Azure zone is always named after the component. `name` is only the Pulumi resource name of the root zone; pass the same value.

## 🏭 Production example

`DnsZone` has no prd check. A zone with records and a delegated child zone:

```typescript
const zone = new DnsZone('example.com', {
  rsGroup: { resourceGroupName: 'rg-dns', location: 'eastus' },
  name: 'example.com',
  records: [
    { name: '@', recordType: 'A', aRecords: [{ ipv4Address: '20.1.2.3' }] },
    { name: 'www', recordType: 'CNAME', cnameRecord: { cname: 'site.azurefd.net' } },
    { name: '@', recordType: 'TXT', txtRecords: [{ value: ['v=spf1 -all'] }] },
  ],
  children: [
    // creates the zone api.example.com and an NS record `api` in example.com
    { name: 'api', records: [{ name: '@', recordType: 'A', aRecords: [{ ipv4Address: '20.1.2.4' }] }] },
  ],
});
```

## ⚙️ Inputs

Only the inputs this component adds. `rsGroup` is on the [Common inputs](../types.md) page; only its `resourceGroupName` is used.

| Input | Type | Default | What it does |
|---|---|---|---|
| `name` | `string` | required | The Pulumi resource name of the root zone. The Azure zone name is the component's name, not this. |
| `records` | `DnsZoneRecordArgs[]` | — | One record set per entry in the root zone. Each entry is `name` (`@`, `*`, `www`…), `recordType` (`A`, `AAAA`, `CNAME`, `MX`, `NS`, `PTR`, `SOA`, `SRV`, `TXT`, `CAA`) and the matching record field of `azure-native`'s `dns.RecordSetArgs` (`aRecords`, `cnameRecord`, `txtRecords`…). |
| `children` | `{ name: string; records?: DnsZoneRecordArgs[] }[]` | — | Child zones. Each `name` is a label under the root: `{ name: 'sub' }` under `example.com` creates the zone `sub.example.com`, its `records`, and an NS record `sub` in the root zone that lists the child's name servers. |

## 📤 Outputs

What `getOutputs()` returns. `id` and `resourceName` are also public properties. Child zones have no output.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id of the root zone |
| `resourceName` | `Output<string>` | The root zone name |
| `resourceGroupName` | `Output<string>` | `rsGroup.resourceGroupName` |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` root zone | `dns:Zone` | always, in location `global` |
| one record set per `records` entry | `dns:RecordSet` | `records` is set, TTL 3600 |
| `<child>.<name>` child zone | `dns:Zone` | one per `children` entry |
| one record set per child `records` entry | `dns:RecordSet` | the child has `records` |
| NS record `<child>` in the root zone | `dns:RecordSet` | one per `children` entry, once the child's name servers are known |

## 🌍 dev vs prd

`DnsZone` behaves the same in every stack: no check throws or warns on prd.

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- Each child zone's Pulumi resource name is its bare label (`api`). Two `DnsZone` components in one stack with a child of the same label get the same URN and the deployment fails.
- The TTL of every record set is fixed at 3600 seconds and cannot be set.
- The root zone gets every resource option you pass to the component (`protect`, `import`, `aliases`…); child zones get only the options that are safe to repeat (`dependsOn`, `protect`, `retainOnDelete`, `ignoreChanges`…).
- The public `addARecords` and `addRecordSet` methods take the underlying `dns.Zone` resource, which the component does not expose, so add records through `records` or with `azure-native`'s `dns.RecordSet` and the `resourceName` output.
- The NS records for child zones are created inside an `apply` on the child's name servers, so they do not show in `pulumi preview` for a new child zone.
- **Upgrading a stack that has `children`:** older versions pointed a child zone resource at the root Azure zone, so replacing it deleted the root zone. Before you upgrade, remove each old child zone from the state with `pulumi state delete <child-zone-urn>`.
- **Upgrading any stack with records:** a record's relative name is now its `name` as given (`www`, `*`). Older versions prefixed it with the zone name (`example.com-www`, `sub-*`), so records created by an older version are replaced on upgrade.

## 🔗 Reference

- Source: `src/vnet/DnsZone.ts`
- Related: [PrivateDnsZone](PrivateDnsZone.md) (private zones), [AzFrontDoor](AzFrontDoor.md) (custom domain records)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
