# <ComponentName>

<One sentence: the Azure resource(s) it creates, and what it adds on top of raw `azure-native` (secure defaults, vault secrets, private link, prd guards…).>

```typescript
import { <ComponentName> } from '@drunk-pulumi/azure-components/<module>';
```

> **Status:** stable | deprecated — use [<Replacement>](../<module>/<Replacement>.md) instead
> **Also created by:** `AppResources.<key>` | `ResourceBuilder.<key>Create` | standalone only

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { <ComponentName> } from '@drunk-pulumi/azure-components/<module>';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const x = new <ComponentName>('<name>', {
  rsGroup: rs.rsGroup.getOutputs(),
  // only the inputs that are required
});

export const outputs = x.getOutputs();
```

## 🏭 Production example

A configuration that passes every prd check. Add a comment on each line that exists because of prd.

```typescript
const x = new <ComponentName>('<name>', {
  ...rs.getOutputs(),        // rsGroup, vaultInfo, defaultUAssignedId, logs…
  enableEncryption: true,    // CMK key in the vault
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // prd: no public access
});
```

## 🧩 Through AppResources / ResourceBuilder

_Omit this section when the component is standalone only._

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  <key>: { /* same inputs as above, minus rsGroup/vaultInfo */ },
});
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `string` | `'Standard'` | … |
| `network.privateLink` | `PrivateEndpointType` | — | Creates a private endpoint and turns public access off. |

## 📤 Outputs

What `getOutputs()` returns, plus any other public properties.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `<provider>:<Type>` | always |
| `<name>` private endpoint | `PrivateEndpoint` | `network.privateLink` is set |
| Vault secret `<name>-…` | Key Vault secret | `vaultInfo` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Public network access | allowed | **throws** unless … |
| <optional protection> | silent | **warns** — set `<input>` |

## 🔐 Security and access

- **Identity:** which managed identity it gets and when.
- **Encryption:** when CMK applies, and what is needed for it.
- **Secrets written to the vault:** names and content.

**Role map** (only when the component creates groups or grants roles; otherwise write "None — this component grants no roles"):

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|

## ⚠️ Gotchas and limits

- Behaviour that surprises a reader: silent no-ops, ignored inputs, things not deleted with the parent, Azure limits.

## 🔗 Reference

- Source: `src/<module>/<ComponentName>.ts`
- Related: [<Other>](../<module>/<Other>.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
