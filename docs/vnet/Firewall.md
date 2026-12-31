# Firewall

Creates an Azure Firewall and its firewall policy with rule collection groups, with threat intelligence set to `Deny`, DNS proxy on, SNAT private ranges learned automatically, and zone redundancy on a prd stack.

```typescript
import { Firewall } from '@drunk-pulumi/azure-components/vnet';
```

> **Status:** stable
> **Also created by:** `Vnet` (`firewallCreate`), so also `ResourceBuilder.vnetCreate.firewallCreate`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack. The firewall needs an `AzureFirewallSubnet` and a public IP.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { Firewall } from '@drunk-pulumi/azure-components/vnet';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const fw = new Firewall('hub-fw', {
  rsGroup: rs.rsGroup.getOutputs(),
  sku: { name: 'AZFW_VNet', tier: 'Standard' },
  policy: {},
  ipConfigurations: [
    {
      name: 'ip-config',
      subnet: { id: '<AzureFirewallSubnet id>' },
      publicIPAddress: { id: '<public IP id>' },
    },
  ],
});

export const outputs = fw.getOutputs();
```

## 🏭 Production example

No prd check throws or warns for this component; on a prd stack it is zone-redundant by default (except `Basic`).

```typescript
import { Firewall } from '@drunk-pulumi/azure-components/vnet';
import { defaultDeniedPolicies, newFirewallPolicy } from '@drunk-pulumi/azure-components/vnet/FirewallPolicies';

const fw = new Firewall('hub-fw', {
  rsGroup: rs.rsGroup.getOutputs(),
  sku: { name: 'AZFW_VNet', tier: 'Premium' }, // zones ['1','2','3'] on prd
  ipConfigurations: [
    { name: 'ip-config', subnet: { id: '<AzureFirewallSubnet id>' }, publicIPAddress: { id: '<public IP id>' } },
  ],
  policy: {
    intrusionDetection: { mode: 'Deny' },
    rules: [
      newFirewallPolicy('app-egress', { priority: 200, action: 'Allow' })
        .addAppRule('github', {
          sourceAddresses: ['10.10.1.0/24'],
          targetFqdns: ['github.com'],
          protocols: [{ protocolType: 'Https', port: 443 }],
        })
        .build(),
      defaultDeniedPolicies(), // priority 6001
    ],
  },
  logs: { defaultWorkspace: { id: workspaceId, resourceName: 'logs', resourceGroupName: 'logs-rg' } }, // policy insights
  logWorkspace: { id: workspaceId }, // diagnostic setting
});
```

## 🧩 Through AppResources / ResourceBuilder

`Vnet` creates `AzureFirewallSubnet` from `firewallCreate.subnetPrefix` (and `AzureFirewallManagementSubnet` from `managementSubnetPrefix`) and fills `ipConfigurations` and `managementIpConfiguration` itself:

```typescript
new ResourceBuilder('my-stack', {
  vaultCreate: {},
  vnetCreate: {
    publicIpAddresses: [{ id: '<public IP id>', resourceName: 'fw-ip', resourceGroupName: 'hub-rg' }],
    firewallCreate: {
      sku: { name: 'AZFW_VNet', tier: 'Standard' },
      subnetPrefix: '10.10.0.0/26',
      policy: {},
    },
    vnet: { subnets: [{ subnetName: 'app', addressPrefix: '10.10.1.0/24' }] },
  },
});
```

See [Vnet](VirtualNetwork.md#-gotchas-and-limits) for how it wires the public IPs.

## ⚙️ Inputs

Only the inputs this component adds. Of the [Common inputs](../types.md), it uses `rsGroup`; it accepts `vaultInfo`, `groupRoles`, `enableEncryption`, `enableResourceIdentity` and `defaultUAssignedId` but does nothing with them.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `{ name: AzureFirewallSkuName; tier: AzureFirewallSkuTier }` | — (required) | Used for both the firewall and the policy. |
| `policy` | object | — (required) | The firewall policy. `{}` is valid. |
| `policy.rules` | `RulePolicyArgs[]` | — | One rule collection group per entry: `{ name, priority, ruleCollections }`. Build them with [`FirewallPolicyBuilder`](#firewall-policy-helpers). |
| `policy.basePolicy` | `ResourceInputs` | — | Parent policy whose rules this policy inherits. |
| `policy.dnsSettings` | `DnsSettingsArgs` | `{ enableProxy: true }` (not on `Basic`) | |
| `policy.threatIntelMode` | `AzureFirewallThreatIntelMode` | `Deny` (not on `Basic`) | Policy threat intelligence mode. |
| `policy.threatIntelWhitelist` | `{ fqdns?, ipAddresses? }` | `{ fqdns: ['*.microsoft.com'], ipAddresses: ['20.3.4.5'] }` | Addresses threat intelligence does not block. |
| `policy.transportSecurityCA` | `FirewallPolicyCertificateAuthorityArgs` | — | TLS inspection CA. Ignored on `Basic`. |
| `policy.insights` | `FirewallPolicyInsightsArgs` | from `logs`, when set | |
| `policy.intrusionDetection`, `policy.explicitProxy`, `policy.sql` | as in `azure-native` `FirewallPolicyArgs` | — | Passed to the policy. |
| `logs.defaultWorkspace` | `ResourceInputs` | — | Turns on policy insights into this Log Analytics workspace. |
| `logs.regionalWorkspaces` | `Array<{ id, region }>` | — | Per-region insights workspaces. |
| `logWorkspace`, `logStorage` | `{ id }` | — | Send the firewall's resource logs to a workspace and/or storage account. |
| `logCategories`, `metricCategories` | `string[]` | the five `AZFW*` categories; no metrics | Replace the diagnostic categories. |
| `ipConfigurations` | `AzureFirewallIPConfigurationArgs[]` | — | Subnet and public IP of the firewall. Filled by `Vnet` when created through it. |
| `managementIpConfiguration` | `AzureFirewallIPConfigurationArgs` | — | Management subnet and IP (forced tunnelling, `Basic`). |
| `zones` | `Input<string>[]` | see [dev vs prd](#-dev-vs-prd) | Ignored on `Basic`. |
| `threatIntelMode` | `AzureFirewallThreatIntelMode` | `Deny` (not on `Basic` or `AZFW_Hub`) | Firewall threat intelligence mode. |
| `snat.routeServerId` | `Input<string>` | — | Sets `Network.RouteServerInfo.RouteServerID` in `additionalProperties`. |
| `additionalProperties` | `Record<string, Input<string>>` | — | Extra firewall properties. |
| `autoscaleConfiguration`, `virtualHub`, `hubIPAddresses`, `tags` | as in `azure-native` `AzureFirewallArgs` | — | Passed to the firewall. |

### Firewall policy helpers

Import them from `@drunk-pulumi/azure-components/vnet/FirewallPolicies`; they are not re-exported from `/vnet`.

- `FirewallPolicyBuilder(name, { priority, action })` — `action` is `Allow` or `Deny`. `addNatRule`, `addNetRule` and `addAppRule` add rules named `<name>-<rule>-nat|net|app`; `build()` returns a `RulePolicyArgs` with up to three collections, each only when it has rules: DNAT rules at priority 300, network rules at 400 and application rules at 500, the last two with the builder's `action`.
- `newFirewallPolicy(name, { priority, action })` — returns a new `FirewallPolicyBuilder`.
- `defaultAllowedPolicies({ priority, sourceAddresses, allowsAzurePortal?, allowsOffice365?, allowsAzureDevOps?, allowsWindowsUpdate?, allowsGitHubRunner?, allowsAllApps?, name? })` — returns a builder with application rules for the services you switch on. `allowsAllApps` allows every FQDN on 80/443 and skips the other flags.
- `defaultDeniedPolicies(priority = 6001)` — returns a built group that denies every FQDN on HTTP 80, HTTPS 443 and MSSQL 1433.
- `allowsCloudflareTunnels({ priority, sourceAddresses, internalDestinationAddresses?, internalDestinationPorts?, name? })` — returns a built group for Cloudflare tunnel traffic.
- `allowsAksPolicies({ priority, subnetAddressSpaces, privateCluster?, allowsAcrs?, name? })` — returns a builder with the rules AKS nodes need.
- `allAzurePorts` — a list of common Azure service ports.

A builder returned by a helper still needs `.build()` before it goes into `policy.rules`.

## 📤 Outputs

What `getOutputs()` returns; each is also a public property.

| Property | Type | Notes |
|---|---|---|
| `firewall` | `ResourceOutputs` | `id`, `resourceName`, `resourceGroupName` of the firewall |
| `policy` | `ResourceOutputs` | Same for the firewall policy |
| `privateIpAddress` | `Output<string>` | Private IP of the first IP configuration — the next hop for routes through the firewall |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `network:FirewallPolicy` | always |
| `<name>` | `network:AzureFirewall` | always, linked to the policy |
| `<name>-<rule name>` | `network:FirewallPolicyRuleCollectionGroup` | one per `policy.rules` entry, in priority order |
| `<name>-diag` (setting `drunk-diag`) | `monitor:DiagnosticSetting` | `logWorkspace` or `logStorage` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Zones, `Standard`/`Premium` | none unless `zones` is set | `['1', '2', '3']` unless `zones` is set |
| Zones, `Basic` | `['1']` | `['1']` |

## 🔐 Security and access

- **Identity:** none. `defaultUAssignedId` and `enableResourceIdentity` are not applied.
- **Encryption:** `enableEncryption` has no effect. TLS inspection needs `policy.transportSecurityCA` and a non-`Basic` tier.
- **Secrets written to the vault:** none.
- **Threat intelligence:** `Deny` on both policy and firewall by default, except on `Basic` (and `AZFW_Hub` for the firewall setting).
- **SNAT:** the policy always sets `autoLearnPrivateRanges: 'Enabled'` and `privateRanges: ['IANAPrivateRanges']`. Auto-learning needs an Azure Route Server (`snat.routeServerId`).

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- The default `threatIntelWhitelist` allows `*.microsoft.com` and the IP `20.3.4.5`. Pass your own `threatIntelWhitelist` to replace it.
- The policy's SNAT settings cannot be changed through the inputs.
- `privateIpAddress` reads the first entry of `ipConfigurations`; without one it is undefined.
- Rule collection groups are deleted with the policy (`deletedWith`).
- `protect: true` creates no `CanNotDelete` lock on this component: the lock needs an `id` at the top of `getOutputs()`, and the outputs nest it under `firewall`. The option still reaches the firewall and the policy.

## 🔗 Reference

- Source: `src/vnet/Firewall.ts`, `src/vnet/FirewallPolicies/`
- Related: [Vnet](VirtualNetwork.md), [RouteTable](RouteTable.md), [IpAddresses](IpAddresses.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
