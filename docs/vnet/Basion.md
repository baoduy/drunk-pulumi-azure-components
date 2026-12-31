# Basion

Creates an Azure Bastion host in an existing `AzureBastionSubnet`, with its own Standard public IP unless you pass one, and zone redundancy on a prd stack.

```typescript
import { Basion } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** stable
> **Also created by:** `Vnet` (`basion`), so also `ResourceBuilder.vnetCreate.basion`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { Basion } from '@drunk-pulumi/azure-components/vnet';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const bastion = new Basion('jump', {
  rsGroup: rs.rsGroup.getOutputs(),
  sku: 'Developer', // no public IP, no dedicated scale
  subnetId: '<AzureBastionSubnet id>',
});

export const outputs = bastion.getOutputs();
```

## 🏭 Production example

No prd check throws or warns for this component; on a prd stack it is zone-redundant by default.

```typescript
const bastion = new Basion('jump', {
  rsGroup: rs.rsGroup.getOutputs(),
  sku: 'Standard',              // zones default to ['1', '2', '3'] on prd
  subnetId: '<AzureBastionSubnet id>',
  enableTunneling: true,
  disableCopyPaste: true,
  network: { ipRules: ['203.0.113.0/24'] }, // only these source ranges
});
```

## 🧩 Through AppResources / ResourceBuilder

`Vnet` creates the `AzureBastionSubnet` from `basion.subnetPrefix`, adds the Bastion security rules to its security group when `securityGroupCreate` is set, and creates the host in that subnet:

```typescript
new ResourceBuilder('my-stack', {
  vaultCreate: {},
  vnetCreate: {
    securityGroupCreate: {},
    basion: { sku: 'Standard', subnetPrefix: '10.10.0.64/26' },
    vnet: { subnets: [{ subnetName: 'app', addressPrefix: '10.10.1.0/24' }] },
  },
});
```

## ⚙️ Inputs

Of the [Common inputs](../types.md), only `rsGroup`.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `BastionHostSkuName` | — (required) | `Developer`, `Basic`, `Standard` or `Premium`. |
| `subnetId` | `Input<string>` | — (required) | The `AzureBastionSubnet` the host runs in. |
| `publicIPAddress` | `SubResourceInputs` | a new Standard IP | Use this public IP instead of creating one. Ignored for `Developer`. |
| `network.ipRules` | `Input<string>[]` | — | Source address prefixes allowed to connect (`networkAcls`). |
| `zones` | `Input<string>[]` | see [dev vs prd](#-dev-vs-prd) | Ignored for `Basic` and `Developer`. |
| `scaleUnits`, `enableTunneling`, `enableIpConnect`, `enableFileCopy`, `enableShareableLink`, `enableKerberos`, `enableSessionRecording`, `enablePrivateOnlyBastion`, `disableCopyPaste`, `dnsName`, `tags` | as in `azure-native` `BastionHostArgs` | Azure defaults | Passed to the Bastion host. |

## 📤 Outputs

What `getOutputs()` returns, plus the public properties `id` and `resourceName`.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Bastion host id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | From `rsGroup` |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `network:BastionHost` | always; one IP configuration `IpConfig` with a dynamic private IP |
| `<name>-ip` | [`IpAddresses`](IpAddresses.md) with one IP `<name>-bastion-ip` (Standard) | `sku` is not `Developer` and no `publicIPAddress` is given |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Zones, `Standard`/`Premium` | none unless `zones` is set | `['1', '2', '3']` unless `zones` is set |
| Zones, `Basic`/`Developer` | none | none |
| Zones of the created public IP | none | `['1', '2', '3']` (see [IpAddresses](IpAddresses.md#-dev-vs-prd)) |

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.
- **Network rules:** the subnet's security group is not created here. Through `Vnet`, `getBasionSecurityRules` adds the rules Bastion needs — see [Vnet security rules helpers](VirtualNetwork.md#security-rules-helpers).

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- The class is spelled `Basion`, as is the `Vnet` input `basion`.
- A `Developer` host gets no public IP, even when `publicIPAddress` is given.
- The public IP is a child of this component and is deleted with it, unlike the IPs `Vnet` creates for its NAT gateway.

## 🔗 Reference

- Source: `src/vnet/Basion.ts`
- Related: [Vnet](VirtualNetwork.md), [IpAddresses](IpAddresses.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
