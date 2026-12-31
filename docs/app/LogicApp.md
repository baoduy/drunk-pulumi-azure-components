# LogicApp

Creates an Azure Logic App workflow and the integration account it is linked to, with an optional managed identity on the workflow.

```typescript
import { LogicApp } from '@drunk-pulumi/azure-components/app';
```

> **Status:** stable
> **Also created by:** `AppResources.logicApp`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import * as logic from '@pulumi/azure-native/logic';
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { LogicApp } from '@drunk-pulumi/azure-components/app';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const flow = new LogicApp('orders', {
  rsGroup: rs.rsGroup.getOutputs(),
  integrationAccount: { sku: logic.IntegrationAccountSkuName.Free },
  workflow: {
    definition: {
      $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
      contentVersion: '1.0.0.0',
      triggers: {},
      actions: {},
    },
  },
});

export const outputs = flow.getOutputs();
```

## 🏭 Production example

```typescript
const flow = new LogicApp('orders', {
  ...rs.getOutputs(),                // rsGroup, vaultInfo, defaultUAssignedId…
  enableResourceIdentity: true,      // ignored when defaultUAssignedId is set (see Security)
  integrationAccount: { sku: logic.IntegrationAccountSkuName.Standard },
  workflow: {
    definition: { contentVersion: '1.0.0.0', triggers: {}, actions: {} },
    accessControl: { triggers: { allowedCallerIpAddresses: [{ addressRange: '10.0.0.0/16' }] } }, // limit who can call the triggers
  },
});
```

## 🧩 Through AppResources / ResourceBuilder

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  logicApp: {
    integrationAccount: { sku: logic.IntegrationAccountSkuName.Free },
    workflow: { definition: {} },
  },
});
```

`AppResources` names the component `logicApp.name`, else the `AppResources` name, and always passes its own `vaultInfo`.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `integrationAccount.sku` | `IntegrationAccountSkuName` | — (required) | `Free`, `Basic`, `Standard`… |
| `integrationAccount.integrationServiceEnvironment` | `ResourceReferenceArgs` | — | Passed through. |
| `workflow.definition` | `any` | — | The workflow definition JSON. |
| `workflow.parameters` | `Record<string, WorkflowParameterArgs>` | — | Passed through. |
| `workflow.accessControl` | `FlowAccessControlConfigurationArgs` | — | Passed through. |
| `workflow.endpointsConfiguration` | `FlowEndpointsConfigurationArgs` | — | Passed through. |
| `workflow.integrationServiceEnvironment` | `ResourceReferenceArgs` | — | Passed through. |

`workflow` is required, but each field in it is optional.

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Id of the **workflow** |
| `resourceName` | `Output<string>` | Name of the workflow |
| `resourceGroupName` | `Output<string>` | |

The integration account is not exposed as an output.

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `azure-native:logic:IntegrationAccount` | always |
| `<name>` | `azure-native:logic:Workflow` | always, linked to the integration account |

## 🌍 dev vs prd

No difference: `LogicApp` has no prd-specific defaults, checks or warnings.

## 🔐 Security and access

- **Identity:** on the workflow only. `defaultUAssignedId` gives a user-assigned identity; `enableResourceIdentity` alone gives a system-assigned one. With both set, only the user-assigned identity is applied — the Logic App identity type has no combined system + user-assigned option here.
- **Encryption:** none added by this component.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- An integration account is always created; you cannot create a workflow alone with this component.
- The workflow gets the caller's resource options (`opts`) but its `dependsOn` is replaced by the integration account; `opts.dependsOn` applies to the integration account.
- `enableResourceIdentity` has no effect when `defaultUAssignedId` is set.

## 🔗 Reference

- Source: `src/app/LogicApp.ts`
- Related: [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
