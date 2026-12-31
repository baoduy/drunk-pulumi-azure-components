# Vnet

Creates a virtual network with its subnets, a route table, and optionally a network security group, NAT gateway, public IPs, Azure Firewall, Bastion host, VPN gateway, peering, private DNS zone links and flow logs — with VM protection and VNet encryption on, and subnets that have no default outbound access.

```typescript
import { Vnet } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** stable
> **Also created by:** `ResourceBuilder.vnetCreate`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { Vnet } from '@drunk-pulumi/azure-components/vnet';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const vnet = new Vnet('hub', {
  rsGroup: rs.rsGroup.getOutputs(),
  vnet: {
    subnets: [{ subnetName: 'app', addressPrefix: '10.10.1.0/24' }],
  },
});

export const outputs = vnet.getOutputs();
```

With no `addressPrefixes`, the address space is the list of subnet prefixes (here `10.10.1.0/24`).

## 🏭 Production example

A configuration with an outbound path, a firewall, Bastion and flow logs.

```typescript
import { SecurityRuleBuilder, Vnet } from '@drunk-pulumi/azure-components/vnet';

const hub = new Vnet('hub', {
  rsGroup: rs.rsGroup.getOutputs(),
  securityGroupCreate: {
    securityRules: new SecurityRuleBuilder()
      .allowInbound('AllowHttpsFromVnet', {
        sourceAddressPrefix: 'VirtualNetwork',
        destinationPortRange: '443',
        protocol: 'Tcp',
      })
      .build(100), // priorities 100, 101…; the Bastion rules start at 300
  },
  natGatewayCreate: { sku: 'Standard' },
  firewallCreate: {
    sku: { name: 'AZFW_VNet', tier: 'Standard' },
    subnetPrefix: '10.10.0.0/26',
    policy: {},
  },
  basion: { sku: 'Standard', subnetPrefix: '10.10.0.64/26' },
  vnet: {
    addressPrefixes: ['10.10.0.0/16'],
    subnets: [{ subnetName: 'app', addressPrefix: '10.10.1.0/24' }],
  },
  flowLog: { storageAccountId: '<storage account id in the same region>' }, // prd: warns without it
});
```

## 🧩 Through AppResources / ResourceBuilder

```typescript
new ResourceBuilder('my-stack', {
  vaultCreate: {},
  vnetCreate: {
    name: 'hub', // optional; defaults to the ResourceBuilder name
    vnet: { subnets: [{ subnetName: 'app', addressPrefix: '10.10.1.0/24' }] },
  },
});
```

`ResourceBuilder` passes its own `rsGroup`, `groupRoles` and `vaultInfo`, and exposes the result as `rs.vnet` and in `rs.getOutputs().vnet`.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`) are on the [Common inputs](../types.md) page; `Vnet` accepts them but uses only `rsGroup`.

| Input | Type | Default | What it does |
|---|---|---|---|
| `vnet.subnets` | `SubnetArgs[]` | — (required) | The subnets to create. See [Subnets](#subnets). |
| `vnet.addressPrefixes` | `Input<string>[]` | every subnet's `addressPrefix` | Address space of the virtual network. |
| `vnet.peeringCreate` | `NetworkPeeringArgs` without `firstVnet`/`secondVnet`, plus `vnet` | — | Peers this network with `peeringCreate.vnet`. See [NetworkPeering](NetworkPeering.md). |
| `vnet.privateZonesLinks` | `ResourceInputs[]` | — | Private DNS zones to link to this network (registration off). |
| `vnet.*` | other `VirtualNetworkArgs` | — | Passed to the virtual network (`dhcpOptions`, `ddosProtectionPlan`, `tags`…). |
| `securityGroupCreate` | `{ securityRules?, flushConnection? }` | — | Creates one network security group and attaches it to every subnet that does not set `disableSecurityGroup`. |
| `routeTableCreate` | [`RouteTableArgs`](RouteTable.md) without `rsGroup` | `{}` | Routes and options for the route table. The route table is always created. |
| `natGatewayCreate` | `{ sku, idleTimeoutInMinutes?, zones? }` | — | Creates a NAT gateway with the public IPs and attaches it to the subnets. |
| `publicIpAddresses` | `ResourceInputs[]` | — | Existing public IPs to use instead of creating any. |
| `publicIpCreate` | [`IpAddressesArgs`](IpAddresses.md) without `rsGroup`/`vaultInfo`/`groupRoles` | one Standard IP `default-ip` when `natGatewayCreate` or `firewallCreate` is set | Public IPs to create. Ignored when `publicIpAddresses` is set. |
| `firewallCreate` | [`FirewallArgs`](Firewall.md) plus `subnetPrefix`, `managementSubnetPrefix?`, `managementPublicIpAddress?` | — | Creates `AzureFirewallSubnet` (and `AzureFirewallManagementSubnet` when `managementSubnetPrefix` is set) and an Azure Firewall in it. |
| `basion` | [`BasionArgs`](Basion.md) without `rsGroup`/`subnetId`, plus `subnetPrefix` | — | Creates `AzureBastionSubnet` and a Bastion host in it. |
| `vpnGatewayCreate` | [`VpnGatewayArgs`](VpnGateway.md) without `rsGroup`/`subnetId`, plus `subnetPrefix` | — | Creates `GatewaySubnet` and a VPN gateway in it. |
| `flowLog.storageAccountId` | `Input<string>` | — | Turns on VNet flow logs into this storage account. It must be in the network's region. |
| `flowLog.retentionDays` | `number` | `90` | Days the flow logs are kept. |
| `flowLog.networkWatcher` | `{ name, resourceGroupName }` | `NetworkWatcher_<region>` in `NetworkWatcherRG` | The Network Watcher that owns the flow log. |
| `flowLog.trafficAnalytics.workspace` | `ResourceInputs & { customerId?, location? }` | — | Turns on traffic analytics into this Log Analytics workspace. `location` defaults to the network's region. |
| `flowLog.trafficAnalytics.intervalInMinutes` | `10 \| 60` | `60` | Traffic analytics processing interval. |

### Subnets

Each entry of `vnet.subnets` takes:

| Field | Type | Default | What it does |
|---|---|---|---|
| `subnetName` | `string` | — (required) | Subnet name; also the key in the `subnets` output. |
| `addressPrefix` | `Input<string>` | — (required) | Subnet prefix. |
| `serviceEndpoints` | service names, e.g. `'Microsoft.Storage'` | — | Service endpoints on the subnet. |
| `defaultOutboundAccess` | `boolean` | `false` | Azure default outbound internet access. Off, so outbound goes through the NAT gateway or firewall. |
| `disableSecurityGroup` | `boolean` | `false` | Do not attach the network security group. |
| `disableRouteTable` | `boolean` | `false` | Do not attach the route table. |
| `disableNatGateway` | `boolean` | `false` | Do not attach the NAT gateway. |
| `delegations`, `privateEndpointNetworkPolicies`, `privateLinkServiceNetworkPolicies`, `serviceEndpointPolicies`, `applicationGatewayIPConfigurations`, `ipamPoolPrefixAllocations`, `sharingScope` | as in `azure-native` `SubnetArgs` | — | Passed to the subnet. |

### Security rules helpers

`SecurityRuleBuilder` (exported from `@drunk-pulumi/azure-components/vnet`) builds the `securityGroupCreate.securityRules` array: `allowInbound`, `denyInbound`, `allowOutbound` and `denyOutbound` each add a rule whose unset fields default to `*` (protocol, source and destination prefixes and ports), and `build(startPriority = 300)` numbers the rules `startPriority`, `startPriority + 1`, … in the order they were added.

`getBasionSecurityRules({ bastionAddressPrefix, startPriority = 300 })` returns the rules a Bastion subnet needs (HTTPS from the Internet and `GatewayManager`, `AzureLoadBalancer` on 443, host communication on 8080/5710, SSH/RDP to the network, and 443 out to `AzureCloud`). `Vnet` appends them itself when both `basion` and `securityGroupCreate` are set. `getAppGatewaySecurityRules` is exported for Application Gateway subnets.

## 📤 Outputs

What `getOutputs()` returns; each is also a public property.

| Property | Type | Notes |
|---|---|---|
| `vnet` | `ResourceOutputs` | `id`, `resourceName`, `resourceGroupName` of the virtual network |
| `subnets` | `Record<string, ResourceOutputs>` | Keyed by `subnetName`, including the built-in subnets (`AzureFirewallSubnet`, `AzureBastionSubnet`, `GatewaySubnet`…) |
| `routeTable` | `ResourceOutputs` | Always set |
| `securityGroup` | `ResourceOutputs \| undefined` | Set when `securityGroupCreate` is set |
| `natGateway` | `ResourceOutputs \| undefined` | Set when `natGatewayCreate` is set |
| `ipAddresses` | `ResourceType[]` | `publicIpAddresses` as given, or the IPs this component created; empty when none |
| `firewall` | `FirewallOutputs \| undefined` | See [Firewall outputs](Firewall.md#-outputs) |
| `basion` | `ResourceOutputs \| undefined` | Set when `basion` is set |
| `vpnGateway` | `ResourceOutputs \| undefined` | Set when `vpnGatewayCreate` is set |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>-vnet` | `network:VirtualNetwork` | always |
| `<name>-<subnetName>` | `network:Subnet` | one per subnet, plus the built-in subnets below |
| `<name>-tb` | [`RouteTable`](RouteTable.md) | always |
| route `Internet` (`0.0.0.0/0` → `Internet`) | `network:Route` | `firewallCreate` is set |
| `<name>-nsg` | `network:NetworkSecurityGroup` | `securityGroupCreate` is set |
| `<name>-ip` | [`IpAddresses`](IpAddresses.md) | `publicIpCreate` is set, or `natGatewayCreate`/`firewallCreate` is set without `publicIpAddresses` |
| `<name>-ngw` | `network:NatGateway` | `natGatewayCreate` is set |
| `AzureFirewallSubnet` + `<name>-fw` | `network:Subnet` + [`Firewall`](Firewall.md) | `firewallCreate` is set |
| `AzureFirewallManagementSubnet` | `network:Subnet` | `firewallCreate.managementSubnetPrefix` is set |
| `<name>-mag-ip` | [`IpAddresses`](IpAddresses.md) (`mag-ip`) | `firewallCreate.sku.tier` is `Basic` and no `managementPublicIpAddress` is given |
| `AzureBastionSubnet` + `<name>-bastion` | `network:Subnet` + [`Basion`](Basion.md) | `basion` is set |
| `GatewaySubnet` + `<name>-vpn` | `network:Subnet` + [`VpnGateway`](VpnGateway.md) | `vpnGatewayCreate` is set |
| `<name>-peering` | [`NetworkPeering`](NetworkPeering.md) | `vnet.peeringCreate` is set |
| `<name>-<zone name>` (cut to 55 characters) | `privatedns:VirtualNetworkLink` | one per `vnet.privateZonesLinks` entry |
| `<name>-flowlog` | `network:FlowLog` | `flowLog` is set |

How the built-in subnets are wired:

| Subnet | Security group | Route table | NAT gateway |
|---|---|---|---|
| `AzureFirewallSubnet` | no | yes | yes |
| `AzureFirewallManagementSubnet` | no | no | no |
| `AzureBastionSubnet` | yes | no | no |
| `GatewaySubnet` | no | no | no |

When both `natGatewayCreate` and `firewallCreate` are set, the NAT gateway is attached to `AzureFirewallSubnet` only: every subnet of `vnet.subnets` gets `disableNatGateway: true`.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| VNet flow logs (`flowLog`) | silent | **warns** — set `flowLog` |
| NAT gateway zones, SKU other than `Standard` | no zones unless `natGatewayCreate.zones` is set | `['1', '2', '3']` unless `natGatewayCreate.zones` is set |
| NAT gateway zones, SKU `Standard` | `natGatewayCreate.zones` | `natGatewayCreate.zones` |

The child components apply their own prd rules — see [IpAddresses](IpAddresses.md#-dev-vs-prd), [Firewall](Firewall.md#-dev-vs-prd) and [Basion](Basion.md#-dev-vs-prd).

## 🔐 Security and access

- **Identity:** none. `Vnet` creates no managed identity.
- **Encryption:** VNet encryption is on with enforcement `AllowUnencrypted`, and `enableVmProtection` is on. Neither can be changed through the inputs.
- **Secrets written to the vault:** none.
- **Outbound:** subnets have `defaultOutboundAccess: false` unless a subnet sets it, so a subnet with no NAT gateway, firewall route or public IP has no outbound internet access.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- The public IPs this component creates (`<name>-ip`) are kept in Azure when the stack deletes them (`retainOnDelete`). Delete them by hand.
- The firewall gets a public IP on its IP configuration only when you pass `publicIpAddresses` and no `natGatewayCreate`. The IP that `Vnet` creates by itself (`default-ip` or `publicIpCreate`) goes to the NAT gateway only; without `publicIpAddresses` the firewall's IP configuration has a subnet and no public IP.
- With `firewallCreate`, the route table gets a `0.0.0.0/0` → `Internet` route and is attached to `AzureFirewallSubnet` and to every subnet that does not set `disableRouteTable`. Nothing sends subnet traffic to the firewall; add your own routes if you want that.
- The virtual network ignores changes to `subnets` and `virtualNetworkPeerings` (`ignoreChanges`): subnets and peerings are separate resources managed by this component.
- Subnets are replaced with `deleteBeforeReplace`, so a change that replaces a subnet deletes it first.
- `getBasionSecurityRules` starts at priority 300, the same default as `SecurityRuleBuilder.build()`. Build your own rules from another start priority, or the two sets collide.
- `Vnet` appends the built-in subnets to the `vnet.subnets` array, the Bastion rules to `securityGroupCreate.securityRules` and the firewall route to `routeTableCreate.routes`. Do not reuse those arrays for a second `Vnet`.
- A Basic firewall gets a management IP (`mag-ip`), but the firewall's management IP configuration is set only when `managementSubnetPrefix` is also set.
- `natGatewayCreate` throws `PublicIpAddresses is required when NatGateway is created` when `publicIpAddresses` is an empty array.
- `protect: true` creates no `CanNotDelete` lock on this component: the lock needs an `id` at the top of `getOutputs()`, and `Vnet`'s outputs have none. The option still reaches the virtual network and the child components, but not the subnets.

## 🔗 Reference

- Source: `src/vnet/VirtualNetwork.ts`
- Related: [RouteTable](RouteTable.md), [IpAddresses](IpAddresses.md), [Firewall](Firewall.md), [Basion](Basion.md), [VpnGateway](VpnGateway.md), [NetworkPeering](NetworkPeering.md), [PrivateDnsZone](PrivateDnsZone.md), [ResourceBuilder](../ResourceBuilder.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
