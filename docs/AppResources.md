# AppResources

`AppResources` is a single-call fan-out: give it the keys for the domain resources you want (storage, Service Bus, APIM, databases, AKS, a VM, app services and more), and it creates each one wired to the same resource group, env group roles, Key Vault and default identity.

```typescript
import { AppResources } from '@drunk-pulumi/azure-components';
```

## 🚀 Usage

```typescript
import { AppResources, ResourceBuilder } from '@drunk-pulumi/azure-components';

const base = new ResourceBuilder('demo', {
  vaultCreate: { groupMembers: { contributor: ['<deployer object id>'] } },
});

const apps = new AppResources('demo', {
  rsGroup: base.rsGroup.getOutputs(),
  vaultInfo: base.getOutputs().vaultInfo,
  storageAccount: {},
  serviceBus: { sku: { name: 'Standard' }, disableLocalAuth: true },
});

export const storageId = apps.getOutputs().storage?.id;
```

- Every resource is optional: supplying its key (e.g. `storageAccount: {}`) creates it; leaving the key out skips it entirely.
- `rsGroup`, `groupRoles`, `defaultUAssignedId`, `network`, `enableEncryption` and `diskEncryptionSet` are shared: `AppResources` spreads them into every child that accepts them, so each one gets the same resource group, identity and network settings unless it sets its own.
- `aks` and `virtualMachine` never receive the shared `network` (they shape it differently); `appService` additionally never receives `enableEncryption` or `diskEncryptionSet`.
- `vaultInfo` is shared the same way: give an existing one, or `vaultCreate` to have `AppResources` build it (through `KeyVault`) and hand the resulting `vaultInfo` to every child that takes one.
- `AppResources` creates or grants nothing itself: every group, role grant and vault-group join happens inside the child component it constructs — see that child's own page (e.g. [KeyVault](vault/KeyVault.md), [ServiceBus](services/ServiceBus.md), [AzKubernetes](aks/AzKubernetes.md)).
- `redis` is deprecated (Azure retires Cache for Redis Basic/Standard/Premium on 30 Sep 2028); give `managedRedis` its own `name` while both exist in a stack, or they write the same vault secrets.

## ⚠️ Gotchas & limits

- When both `vaultInfo` and `vaultCreate` are given, `vaultInfo` wins and `vaultCreate` is ignored.
- `vaultCreate` is read only to build the vault; it is stripped out before the shared args are spread into every child, so it never leaks into a child's own args.
- `aks` and `virtualMachine` define `network` with a different shape than the rest, so `AppResources` strips the shared `network` out of what they receive — set it directly on `aks.network` / `virtualMachine.network` instead.
- `redis` and `managedRedis` can both be declared at once with no error, but they write the same vault secrets unless `managedRedis` is given its own `name`.

## 🔗 Reference

- Generated API page: none yet (the docs generator has not written one).
- Related: [KeyVault](vault/KeyVault.md), [ServiceBus](services/ServiceBus.md), [AzKubernetes](aks/AzKubernetes.md), [VirtualMachine](vm/VirtualMachine.md), [AzSql](database/AzSql.md), [Postgres](database/Postgres.md), [MySql](database/MySql.md), [Redis](database/Redis.md), [ManagedRedis](database/ManagedRedis.md), [Apim](apim/Apim.md), [SignalR](app/SignalR.md), [Automation](services/Automation.md), [StorageAccount](storage/StorageAccount.md), [AppCert](app/AppCert.md), [ResourceBuilder](ResourceBuilder.md) (typically the source of the `rsGroup` / `groupRoles` / `vaultInfo` passed in).
- [Access and permissions reference](access-and-permissions.md).
