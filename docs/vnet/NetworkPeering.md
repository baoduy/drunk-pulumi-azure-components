# NetworkPeering

Peers two virtual networks, in one direction or both, with forwarded traffic, gateway transit and full address-space sync on by default.

```typescript
import { NetworkPeering } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** stable
> **Also created by:** `Vnet` (`vnet.peeringCreate`), so also `ResourceBuilder.vnetCreate.vnet.peeringCreate`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { NetworkPeering } from '@drunk-pulumi/azure-components/vnet';

const peering = new NetworkPeering('hub-spoke', {
  firstVnet: { id: hubVnetId, resourceName: 'hub-vnet', resourceGroupName: 'hub-rg' },
  secondVnet: { id: spokeVnetId, resourceName: 'spoke-vnet', resourceGroupName: 'spoke-rg' },
  direction: 'Bidirectional',
});
```

`firstVnet` and `secondVnet` take `{ id, resourceName, resourceGroupName }` — the `vnet` output of a [Vnet](VirtualNetwork.md) fits as is.

## 🏭 Production example

No prd check applies to this component. A hub-and-spoke peering where the spoke must not use the hub's gateway:

```typescript
new NetworkPeering('hub-spoke', {
  firstVnet: hub.vnet,
  secondVnet: spoke.vnet,
  direction: 'Bidirectional',
  options: {
    syncRemoteAddressSpace: 'true',
    allowGatewayTransit: false, // replaces the default `true` on both peerings
  },
});
```

## 🧩 Through AppResources / ResourceBuilder

`Vnet` creates the peering from `vnet.peeringCreate`, with its own network as `firstVnet` and `peeringCreate.vnet` as `secondVnet`:

```typescript
new ResourceBuilder('my-stack', {
  vaultCreate: {},
  vnetCreate: {
    vnet: {
      subnets: [{ subnetName: 'app', addressPrefix: '10.20.1.0/24' }],
      peeringCreate: { vnet: hubVnet, direction: 'Bidirectional' },
    },
  },
});
```

## ⚙️ Inputs

`NetworkPeering` takes none of the [Common inputs](../types.md).

| Input | Type | Default | What it does |
|---|---|---|---|
| `firstVnet` | `ResourceInputs` | — (required) | The network the first peering is created on. Its resource group and name are read from `id`. |
| `secondVnet` | `ResourceInputs` | — (required) | The remote network. |
| `direction` | `'Unidirectional' \| 'Bidirectional'` | — (required) | `Unidirectional` peers `firstVnet` → `secondVnet`; `Bidirectional` also peers `secondVnet` → `firstVnet`. |
| `options.allowForwardedTraffic` | `boolean` | `true` | |
| `options.allowVirtualNetworkAccess` | `boolean` | `true` | |
| `options.allowGatewayTransit` | `boolean` | `true` | |
| `options.doNotVerifyRemoteGateways` | `boolean` | `true` | |
| `options.syncRemoteAddressSpace` | `'true' \| 'false'` | `'true'` | Required when `options` is given. |
| `options.*` | other `VirtualNetworkPeeringArgs` | — | Passed to every peering (`useRemoteGateways`, `remoteAddressSpace`…). |

The same `options` apply to both peerings of a `Bidirectional` pair.

## 📤 Outputs

None. `NetworkPeering` has no `getOutputs()` and no public properties.

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>-<first short name>-to-<second short name>` | `network:VirtualNetworkPeering` | always |
| `<name>-<second short name>-to-<first short name>` | `network:VirtualNetworkPeering` | `direction` is `Bidirectional` |

The short name is the network's `resourceName` with the organization, project and stack names and the dashes removed. The Pulumi name is also the Azure peering name.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| — | same | same |

`NetworkPeering` behaves the same on every stack.

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.
- The deploying identity needs rights on both networks' resource groups for a `Bidirectional` peering, since the second peering is created on `secondVnet`.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- `peeringSyncLevel` is always `FullyInSync`; `options` cannot change it.
- The peerings are created once `firstVnet` and `secondVnet` resolve (inside an `apply`), so a preview where either network is not yet created does not list them.
- `allowGatewayTransit` defaults to `true` on both sides of a `Bidirectional` pair. Set it in `options` when that is not what you want.

## 🔗 Reference

- Source: `src/vnet/NetworkPeering.ts`
- Related: [Vnet](VirtualNetwork.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
