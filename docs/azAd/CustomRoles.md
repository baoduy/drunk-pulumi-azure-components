# CustomRoles

`CustomRoles` creates the package's custom Azure RBAC role definitions in the stack's subscription. Today there is one: a role that lets a user request just-in-time (JIT) remote access to a virtual machine.

```typescript
import { CustomRoles } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** standalone only

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { CustomRoles } from '@drunk-pulumi/azure-components/azAd';

new CustomRoles('custom-roles', {
  enableJustInTimeRemoteRole: true,
});
```

## 🏭 Production example

The component has no prd-only checks, and the Quick start is the whole configuration. Create it once per subscription: the role definition is scoped to the stack's subscription.

```typescript
import { CustomRoles } from '@drunk-pulumi/azure-components/azAd';

new CustomRoles('custom-roles', {
  enableJustInTimeRemoteRole: true, // the only role it can create today
});
```

## ⚙️ Inputs

The component takes none of the shared inputs on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `enableJustInTimeRemoteRole` | `boolean` | off | Creates the role `custom-Just-In-Time-User-Remote-Request-Role`. Without it the component creates no Azure resource. |

## 📤 Outputs

`getOutputs()` returns an empty object. The component exposes no role id.

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `JustInTime-User-Remote-Request` | `authorization:RoleDefinition` | `enableJustInTimeRemoteRole: true` |

The role, named `custom-Just-In-Time-User-Remote-Request-Role`, has the description "Just-in-time virtual machine user remote request role". It can be assigned in the stack's subscription only, and allows these actions:

- `Microsoft.Security/locations/jitNetworkAccessPolicies/initiate/action`
- `Microsoft.Security/locations/jitNetworkAccessPolicies/*/read`
- `Microsoft.Security/policies/read`
- `Microsoft.Compute/virtualMachines/read`
- `Microsoft.Network/networkInterfaces/*/read`

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any stack check | none | none — the component behaves the same on every stack |

## 🔐 Security and access

- **Identity:** none.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles. It defines a role; assign it to users or groups yourself.

## ⚠️ Gotchas and limits

- The role definition has a fixed Pulumi resource name and is not created as a child of the component. The `name` you pass does not change it, and two `CustomRoles` with the role turned on in one stack collide on that name.
- [RoleAssignment](RoleAssignment.md) cannot assign this role by name: its `roleName` lookup only knows the roles bundled with the package. Assign it with the `azure-native` `authorization.RoleAssignment` resource, passing the role definition's id; look the id up yourself, since this component does not output it.

## 🔗 Reference

- Source: `src/azAd/CustomRoles.ts`
- Related: [RoleAssignment](RoleAssignment.md), [VirtualMachine](../vm/VirtualMachine.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
