# IpAddresses

Creates one or more static Standard public IP addresses, with an optional shared public IP prefix, and zone redundancy on a prd stack.

```typescript
import { IpAddresses } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** stable
> **Also created by:** `Vnet` (`publicIpCreate`, or by default with `natGatewayCreate`/`firewallCreate`), `Basion` (its public IP)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { IpAddresses } from '@drunk-pulumi/azure-components/vnet';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const ips = new IpAddresses('ips', {
  rsGroup: rs.rsGroup.getOutputs(),
  sku: { name: 'Standard' },
  ipAddresses: [{ name: 'gw' }, { name: 'nat' }],
});

export const gwIp = ips.getOutputs().gw.ipAddress;
```

## 🏭 Production example

No prd check throws or warns for this component; on a prd stack every IP is zone-redundant by default.

```typescript
const ips = new IpAddresses('egress', {
  rsGroup: rs.rsGroup.getOutputs(),
  sku: { name: 'Standard', tier: 'Regional' },
  prefix: { length: 30 },                         // 4 addresses all IPs draw from
  defaultConfig: { idleTimeoutInMinutes: 10, tags: { purpose: 'egress' } },
  ipAddresses: [{ name: 'egress-1' }, { name: 'egress-2' }], // zones ['1','2','3'] on prd
});
```

## 🧩 Through AppResources / ResourceBuilder

`Vnet` creates `<vnet name>-ip` from `publicIpCreate`; when `natGatewayCreate` or `firewallCreate` is set without `publicIpCreate` or `publicIpAddresses`, it creates one Standard Regional IP named `default-ip`:

```typescript
new ResourceBuilder('my-stack', {
  vaultCreate: {},
  vnetCreate: {
    natGatewayCreate: { sku: 'Standard' },
    publicIpCreate: { sku: { name: 'Standard' }, ipAddresses: [{ name: 'nat-1' }] },
    vnet: { subnets: [{ subnetName: 'app', addressPrefix: '10.10.1.0/24' }] },
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Of the [Common inputs](../types.md), it uses `rsGroup`.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku.name` | `'Standard'` | — (required) | Any other value throws at construction, naming the value. |
| `sku.tier` | `PublicIPAddressSkuTier` | Azure default | `Regional` or `Global`. |
| `ipAddresses` | `Array<{ name, zones?, sku? }>` | — (required) | One public IP per entry. `name` is also the output key; `sku` overrides `sku` for that IP and is checked the same way. |
| `prefix.length` | `number` (typed `28 \| 29 \| 30 \| 31 \| number`) | — | Creates one `PublicIPPrefix` that every IP draws its address from. |
| `defaultConfig` | `PublicIPAddressArgs` without `ipAddress`, `publicIPPrefix`, `resourceGroupName`, `location`, `sku`, `publicIPAllocationMethod`, `natGateway`, `id` | — | Settings applied to every IP (`idleTimeoutInMinutes`, `dnsSettings`, `ddosSettings`, `tags`, `zones`…). |

## 📤 Outputs

`getOutputs()` returns the public property `ipAddresses`: a record keyed by each entry's `name`.

| Property | Type | Notes |
|---|---|---|
| `<name>.id` | `Output<string>` | Public IP id |
| `<name>.resourceName` | `Output<string>` | |
| `<name>.resourceGroupName` | `Output<string>` | From `rsGroup` |
| `<name>.ipAddress` | `Output<string \| undefined>` | The allocated address |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>-<ip name>` | `network:PublicIPAddress` (`Static`) | one per `ipAddresses` entry |
| `<name>` | `network:PublicIPPrefix` | `prefix` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Zones of each IP | none unless `ipAddresses[].zones` or `defaultConfig.zones` is set | `['1', '2', '3']` unless one of them is set |
| SKU other than `Standard` | **throws** | **throws** |

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- Changes to `natGateway` are ignored on every IP (`ignoreChanges`), so a NAT gateway attached or detached outside this component produces no diff.
- Basic public IPs were retired on Azure on 30 Sep 2025. An existing Basic IP must be upgraded to Standard on Azure first, since this component only creates Standard IPs.
- An IP's `zones` take precedence over `defaultConfig.zones`.
- `protect: true` creates no `CanNotDelete` lock on this component: the lock needs an `id` at the top of `getOutputs()`, and the outputs are keyed by IP name. The option still reaches the IPs.

## 🔗 Reference

- Source: `src/vnet/IpAddresses.ts`
- Related: [Vnet](VirtualNetwork.md), [Basion](Basion.md), [VpnGateway](VpnGateway.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
