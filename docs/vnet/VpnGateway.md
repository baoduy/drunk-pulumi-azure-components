# VpnGateway

`VpnGateway` creates an Azure VPN gateway (`Microsoft.Network/virtualNetworkGateways`), restricted to the zone-redundant AZ SKUs, with an Azure AD point-to-site VPN client configuration defaulted in.

```typescript
import { VpnGateway } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** stable
> **Also created by:** [VirtualNetwork](VirtualNetwork.md) `vpnGatewayCreate` (and so `ResourceBuilder.vnetCreate.vpnGatewayCreate`)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: an existing public IP and an existing `GatewaySubnet`.

```typescript
import { VpnGateway } from '@drunk-pulumi/azure-components/vnet';

const vpn = new VpnGateway('vpn', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  sku: 'VpnGw1AZ',
  publicIPAddress: { id: '<public ip id>' },
  subnetId: '<gateway subnet id>',
});

export const outputs = vpn.getOutputs();
```

## 🏭 Production example

`VpnGateway` has no prd check; the SKU check applies to every stack. A point-to-site gateway with your own client address pool:

```typescript
import * as nw from '@pulumi/azure-native/network';

const vpn = new VpnGateway('vpn', {
  rsGroup: { resourceGroupName: 'rg-hub', location: 'eastus' },
  sku: 'VpnGw2AZ',                                   // AZ SKUs only
  publicIPAddress: { id: '<zone-redundant public ip id>' },
  subnetId: '<gateway subnet id>',
  vpnClientConfiguration: {                          // replaces the whole default
    vpnClientProtocols: ['OpenVPN'],
    vpnClientAddressPool: { addressPrefixes: ['172.20.0.0/24'] },
    vpnAuthenticationTypes: [nw.VpnAuthenticationType.AAD],
    aadTenant: 'https://login.microsoftonline.com/<tenant id>',
    aadAudience: '<VPN app id>',
    aadIssuer: 'https://sts.windows.net/<tenant id>/',
  },
});
```

## 🧩 Through AppResources / ResourceBuilder

[VirtualNetwork](VirtualNetwork.md) creates the gateway when you set `vpnGatewayCreate`: it adds a `GatewaySubnet` with `subnetPrefix` (no security group, route table or NAT gateway) and passes that subnet's id as `subnetId`. The gateway is named `<VirtualNetwork component name>-vpn`.

```typescript
new ResourceBuilder('my-stack', {
  vnetCreate: {
    vnet: { subnets: [{ subnetName: 'app', addressPrefix: '10.0.1.0/24' }] },
    vpnGatewayCreate: {
      sku: 'VpnGw1AZ',
      publicIPAddress: { id: '<public ip id>' },
      subnetPrefix: '10.0.255.0/27',
    },
  },
});
```

## ⚙️ Inputs

Only the inputs this component adds. `rsGroup` is on the [Common inputs](../types.md) page. Every other `VirtualNetworkGatewayArgs` input of `@pulumi/azure-native` (`enableBgp`, `activeActive`, `bgpSettings`…) is passed to the gateway as is.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `'VpnGw1AZ' \| 'VpnGw2AZ' \| 'VpnGw3AZ' \| 'VpnGw4AZ' \| 'VpnGw5AZ'` | required | Sets both `sku.name` and `sku.tier`. Any other value throws (see Gotchas). |
| `publicIPAddress` | `{ id }` | required | The public IP of the gateway's single IP configuration `vnetGatewayConfig`. |
| `subnetId` | `Input<string>` | required | The `GatewaySubnet` the gateway goes in. |
| `gatewayType` | `VirtualNetworkGatewayType` | `'Vpn'` | |
| `vpnType` | `VpnType` | `'RouteBased'` | |
| `vpnClientConfiguration` | `VpnClientConfigurationArgs` | OpenVPN, Azure AD auth, pool `172.16.100.0/24` | The point-to-site configuration. The default uses the current tenant for `aadTenant` and `aadIssuer`, and audience `41b23e61-6c1e-4545-b367-cd054e0ed4b4`. |

## 📤 Outputs

What `getOutputs()` returns. `id` and `resourceName` are also public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | `rsGroup.resourceGroupName` |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `network:VirtualNetworkGateway` | always |

## 🌍 dev vs prd

`VpnGateway` behaves the same in every stack: no check throws or warns on prd. The SKU check below applies everywhere.

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Authentication:** with the default client configuration, point-to-site users sign in with Azure AD in the current tenant over OpenVPN.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- A `sku` outside `VpnGw1AZ`–`VpnGw5AZ` (a non-AZ `VpnGwN`, a legacy SKU, or a cast that bypasses the type) throws before any resource is created, naming the value and the allowed list.
- An existing non-AZ gateway cannot be migrated by this component: migrate it on Azure first, then point this component at the matching `VpnGwNAZ` SKU.
- `sku.tier` cannot be set apart from `sku.name`.
- Passing `vpnClientConfiguration` replaces the whole default, not just the fields you set.
- `location`, `resourceGroupName`, `ipConfigurations`, `sku` and `virtualNetworkGatewayName` cannot be passed; they come from `rsGroup`, `sku`, `publicIPAddress`, `subnetId` and the component name.

## 🔗 Reference

- Source: `src/vnet/VpnGateway.ts`
- Related: [VirtualNetwork](VirtualNetwork.md), [IpAddresses](IpAddresses.md) (`publicIPAddress`)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
