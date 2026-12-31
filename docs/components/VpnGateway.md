# VpnGateway

`VpnGateway` creates an Azure VPN gateway (`Microsoft.Network/virtualNetworkGateways`), restricted to the zone-redundant AZ SKUs, with an Azure AD point-to-site VPN client configuration defaulted in.

```typescript
import { VpnGateway } from '@drunk-pulumi/azure-components/vnet';
```

## 🚀 Usage

```typescript
import { VpnGateway } from '@drunk-pulumi/azure-components/vnet';

new VpnGateway('vpn', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  sku: 'VpnGw1AZ',
  publicIPAddress: { id: '<public ip id>' },
  subnetId: '<gateway subnet id>',
});
```

- **SKU.** `sku` accepts only the zone-redundant SKUs `VpnGw1AZ`–`VpnGw5AZ`; any other value (a non-AZ `VpnGwN`, a legacy SKU, or a cast that bypasses the TS type) throws at construction before any resource is created, naming the offending value and the allowed list. `sku.tier` is always set to the same value as `sku.name`.
- **Defaults.** `gatewayType` defaults to `Vpn`, `vpnType` to `RouteBased`.
- **VPN client.** With no `vpnClientConfiguration`, point-to-site defaults to OpenVPN with Azure AD authentication (tenant-scoped authority/audience/issuer) and address pool `172.16.100.0/24`. Passing your own `vpnClientConfiguration` replaces the whole default, not just part of it.
- `VpnGateway` creates no Entra ID group and grants no Azure role — it has no role map.

## ⚠️ Gotchas & limits

- An existing non-AZ gateway cannot be migrated by this component: migrate it on Azure first, then point this component at the upgraded SKU.
- `sku.tier` cannot be set independently of `sku.name` — the component always sets both to the same SKU value.
- `ipConfigurations`, `location`, `resourceGroupName`, `sku` and `virtualNetworkGatewayName` are not caller-settable (they come from `rsGroup`, `sku`, `publicIPAddress` and `subnetId` instead); every other `VirtualNetworkGatewayArgs` property passes straight through.

## 🔗 Reference

- Generated API page: [VpnGateway](../vnet/VpnGateway.md).
- Related: [IpAddresses](IpAddresses.md) (`publicIPAddress`).
- All groups and roles in one place: [Access and permissions reference](../access-and-permissions.md).
