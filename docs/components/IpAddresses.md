# IpAddresses

`IpAddresses` creates one or more Azure public IP addresses, with an optional shared public IP prefix, Standard SKU only.

```typescript
import { IpAddresses } from '@drunk-pulumi/azure-components/vnet';
```

## 🚀 Usage

```typescript
import { IpAddresses } from '@drunk-pulumi/azure-components/vnet';

const ips = new IpAddresses('ips', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  sku: { name: 'Standard' },
  ipAddresses: [{ name: 'gw' }, { name: 'nat' }],
});

export const gwIp = ips.getOutputs().gw;
```

- **SKU.** `sku.name` (and each `ipAddresses[].sku?.name` override) accepts only `'Standard'`; any other value throws at construction, before any IP or prefix is created, naming the offending value.
- **Allocation.** Every IP is created `Static` (`publicIPAllocationMethod`); `zones` default to `['1', '2', '3']` on a prd stack and to no explicit zones elsewhere, unless `ip.zones` or `defaultConfig.zones` is set.
- **Prefix.** `prefix` (length 28–31) creates one shared `PublicIPPrefix` that every IP in `ipAddresses` draws from; omit it and each IP gets its own address with no prefix.
- **Outputs.** Keyed by each entry's `name` in `ipAddresses`, each with `id`, `resourceName`, `resourceGroupName` and `ipAddress`.
- `IpAddresses` creates no Entra ID group and grants no Azure role — it has no role map.

## ⚠️ Gotchas & limits

- Changes to `natGateway` are ignored on every IP (`ignoreChanges`), so attaching or detaching a NAT gateway outside this component's own inputs produces no diff.
- Basic public IPs retired on Azure 30 Sep 2025; an existing Basic IP must be upgraded to Standard on Azure first, since this component only ever creates `Standard`.
- `defaultConfig` cannot set `zones`, `natGateway`, `publicIPAllocationMethod`, `sku`, `location`, `resourceGroupName`, `ipAddress` or `publicIPPrefix` — those are always the component's own.

## 🔗 Reference

- Generated API page: [IpAddresses](../vnet/IpAddresses.md).
- Related: [VpnGateway](VpnGateway.md) (`publicIPAddress`).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
