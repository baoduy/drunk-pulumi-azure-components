# IoTHub

`IoTHub` creates an Azure IoT Hub with TLS 1.2 as the minimum, file-upload notifications off, a managed identity from the shared inputs, and a single `disableLocalAuth` switch to leave Entra ID as the only way in.

```typescript
import { IoTHub } from '@drunk-pulumi/azure-components/app';
```

> **Status:** stable
> **Also created by:** `AppResources.iotHub`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { IoTHub } from '@drunk-pulumi/azure-components/app';

const rs = new ResourceBuilder('my-stack', {});

const hub = new IoTHub('my-hub', {
  rsGroup: rs.rsGroup.getOutputs(),
  sku: { name: 'S1', capacity: 1 },
});

export const outputs = hub.getOutputs();
```

## 🏭 Production example

`IoTHub` has no prd-only checks. A hardened configuration:

```typescript
const hub = new IoTHub('my-hub', {
  ...rs.getOutputs(),            // rsGroup, defaultUAssignedId…
  sku: { name: 'S1', capacity: 2 },
  disableLocalAuth: true,        // Entra ID only: no shared access policy keys
  properties: { publicNetworkAccess: 'Disabled' }, // not set by the component
});
```

## 🧩 Through AppResources / ResourceBuilder

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  iotHub: { name: 'my-hub', sku: { name: 'S1', capacity: 1 }, disableLocalAuth: true },
});
```

`AppResources` passes its own resource group and identities; `name` defaults to the `AppResources` name.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`) are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku` | `IotHubSkuInfoArgs` from `azure-native` | required | SKU name (`F1`, `S1`, …) and unit `capacity`. |
| `disableLocalAuth` | `Input<boolean>` | — | `true` turns off shared-access-policy (key) auth. Wins over `properties.disableLocalAuth`. |
| `properties` | `IotHubPropertiesArgs` from `azure-native` | see below | Merged over the component's defaults, key by key at the top level. |

Defaults inside `properties`: `minTlsVersion: '1.2'`, `enableFileUploadNotifications: false`, `features: 'None'`, and a `messagingEndpoints.fileNotifications` endpoint with a 1-minute lock, 10 deliveries and a 1-hour TTL.

## 📤 Outputs

What `getOutputs()` returns.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | IoT Hub resource id; also a public property |
| `resourceName` | `Output<string>` | IoT Hub name; also a public property |
| `resourceGroupName` | `Output<string>` | From `rsGroup` |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `iothub:IotHubResource` | always |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none — `IoTHub` behaves the same in every stack |

## 🔐 Security and access

- **Identity:** system-assigned with `enableResourceIdentity`, user-assigned with `defaultUAssignedId`, both when both are set.
- **Encryption:** no customer-managed key support.
- **Secrets written to the vault:** none. `vaultInfo` is accepted but no secret is written.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- `properties` replaces each default key it names: giving `messagingEndpoints` drops the default file-notification endpoint unless you repeat it.
- The component sets no public network access or IP filter rules (set them through `properties`) and creates no private endpoint.
- The identity gets no role on anything; grant it what the hub needs yourself.

## 🔗 Reference

- Source: `src/app/IoTHub.ts`
- Related: [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
