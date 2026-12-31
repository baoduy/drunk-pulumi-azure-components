# ServiceBus

`ServiceBus` creates a Service Bus namespace — optionally with queues, topics and subscriptions — plus its own `<name>-SB` contributor/readOnly Entra group pair, scoped to that namespace.

```typescript
import { ServiceBus } from '@drunk-pulumi/azure-components/services';
```

## 🚀 Usage

```typescript
import { ServiceBus } from '@drunk-pulumi/azure-components/services';
import { RsGroup } from '@drunk-pulumi/azure-components/common';

const rsGroup = new RsGroup('demo').getOutputs();

const bus = new ServiceBus('demo', {
  rsGroup,
  sku: { name: 'Standard' },
  disableLocalAuth: true,
  groupMembers: { contributor: ['<contributor object id>'], readOnly: ['<reader object id>'] },
});

export const busId = bus.id;
```

- Every namespace gets its own `<name>-SB` group pair; the shared default identity never joins them and the env `groupRoles` never get a Service Bus role — name every member yourself in `groupMembers`.
- `disableLocalAuth` has no default; you must choose. `true` removes the SAS connection strings (and the vault secrets that held them), leaving only the `bus-hostname` secret plus an `sb://` endpoint secret. `false` keeps `RootManageSharedAccessKey`-based listen/send rules and writes their connection strings to the vault.
- `enableEncryption` only takes effect on the `Premium` SKU; given `sku.name: 'Standard'` (or any non-`Premium` tier), it is silently ignored and no encryption key is created.
- `network.privateLink` disables public access on both the namespace and its network rule set; left out, public access defaults to enabled.
- The `Premium` tier additionally sends `RuntimeAuditLogs` in its diagnostic setting, on top of `OperationalLogs` and `VNetAndIPFilteringLogs`.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| contributor | `ROL <STACK> <NAME>-SB CONTRIBUTOR` | readOnly | `Azure Service Bus Data Sender`, `Azure Service Bus Data Receiver` (namespace) | `groupMembers.contributor` |
| readOnly | `ROL <STACK> <NAME>-SB READONLY` | nothing | `Reader` (namespace) | `groupMembers.readOnly` |

**PIM and approval.** None: `ServiceBus` sets no PIM on its groups. Put contributor under PIM yourself if people need eligible rather than standing membership.

## ⚠️ Gotchas & limits

- In a `prd` stack, construction throws unless `network.privateLink` is set without `publicNetworkAccess: true`, or `network.ipRules` / `network.vnetRules` restrict access — the same guard `KeyVault` uses.
- The `serviceBus` entry in `rsRoleDefinitions` is refused at resource-group scope; these roles are only ever granted through this namespace's own groups.
- `readOnly`'s `Reader` role sees queues, topics, subscriptions and message counts only; it cannot read, peek or receive a message — that needs `contributor` (`Data Sender`/`Data Receiver`).
- Turning `disableLocalAuth` on later deletes the SAS connection-string secrets from the vault, unlike most of this component's other vault writes.
- Listen/send rule connection-string secrets exist only when `disableLocalAuth` is `false`; the `bus-hostname` secret is written either way.

## 🔗 Reference

- Generated API page: [ServiceBus](ServiceBus.md).
- Related: [AppResources](../AppResources.md) (`serviceBus` block), [KeyVault](../vault/KeyVault.md) (where its connection-string and hostname secrets land), [GroupRole](../azAd/GroupRole.md).
- [Access and permissions reference](../access-and-permissions.md).
