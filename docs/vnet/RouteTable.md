# RouteTable

Creates a route table and one route resource per route, so routes can be added later without replacing the table.

```typescript
import { RouteTable } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** stable
> **Also created by:** `Vnet` (always, from `routeTableCreate`), so also `ResourceBuilder.vnetCreate`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { RouteTable } from '@drunk-pulumi/azure-components/vnet';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const tb = new RouteTable('spoke-tb', {
  rsGroup: rs.rsGroup.getOutputs(),
});

export const outputs = tb.getOutputs();
```

## 🏭 Production example

No prd check applies to this component. Sending all traffic to a firewall:

```typescript
const tb = new RouteTable('spoke-tb', {
  rsGroup: rs.rsGroup.getOutputs(),
  disableBgpRoutePropagation: true,
  routes: [
    {
      name: 'to-firewall',
      addressPrefix: '0.0.0.0/0',
      nextHopType: 'VirtualAppliance',
      nextHopIpAddress: hub.firewall!.privateIpAddress,
    },
  ],
});

// More routes can be added after construction.
tb.addRoute('on-prem', { addressPrefix: '192.168.0.0/16', nextHopType: 'VirtualNetworkGateway' });
```

## 🧩 Through AppResources / ResourceBuilder

`Vnet` always creates a route table named `<vnet name>-tb` and attaches it to its subnets:

```typescript
new ResourceBuilder('my-stack', {
  vaultCreate: {},
  vnetCreate: {
    routeTableCreate: {
      routes: [{ name: 'on-prem', addressPrefix: '192.168.0.0/16', nextHopType: 'VirtualNetworkGateway' }],
    },
    vnet: { subnets: [{ subnetName: 'app', addressPrefix: '10.10.1.0/24' }] },
  },
});
```

## ⚙️ Inputs

Of the [Common inputs](../types.md), only `rsGroup`.

| Input | Type | Default | What it does |
|---|---|---|---|
| `routes` | `Array<RouteArgs & { name: string }>` | `[]` | The routes to create. `name` is the route name. |
| `routes[].nextHopType` | `RouteNextHopType` | — (required) | `VirtualNetworkGateway`, `VnetLocal`, `Internet`, `VirtualAppliance` or `None`. |
| `routes[].addressPrefix`, `routes[].nextHopIpAddress`, … | as in `azure-native` `RouteArgs` | — | Passed to the route. |
| `disableBgpRoutePropagation` | `boolean` | Azure default | Passed to the route table. |

### addRoute

`addRoute(name, props)` creates one more route named `name` on this table, with the same `RouteArgs` as an entry of `routes`. It returns the `network.Route` resource.

## 📤 Outputs

What `getOutputs()` returns, plus the public properties `id` and `resourceName`.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Route table id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | From `rsGroup` |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `network:RouteTable` | always |
| `<name>-<route name>` | `network:Route` | one per `routes` entry and per `addRoute` call |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| — | same | same |

`RouteTable` behaves the same on every stack.

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- The route table ignores changes to its inline `routes` (`ignoreChanges`): every route is its own resource. Routes added on Azure outside Pulumi are not removed.
- The route resources are not children of the `RouteTable` component: they are created without `parent`, so they sit at the stack root in `pulumi preview` and do not get the component's resource options (provider, `protect`…).

## 🔗 Reference

- Source: `src/vnet/RouteTable.ts`
- Related: [Vnet](VirtualNetwork.md), [Firewall](Firewall.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
