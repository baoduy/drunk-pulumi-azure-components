# AppResources

`AppResources` creates the stack's application resources from one call — storage, Service Bus, databases, Redis, APIM, App Service, Container Apps, AKS, VMs and more — each in the same resource group, with the same env group roles, vault, default identity and network settings.

```typescript
import { AppResources } from '@drunk-pulumi/azure-components';
```

> **Status:** stable. The `redis` slot is deprecated — use `managedRedis` instead.
> **Also created by:** entry point; nothing else creates it.

## 🧭 Where it sits

`AppResources` comes last of the three entry points. It takes the outputs of [ResourceBuilder](ResourceBuilder.md) as its base, which in turn took its group roles from [EntraIDResources](EntraIDResources.md):

```text
EntraIDResources (groupRoles.env) ─▶ ResourceBuilder (rsGroup, vaultInfo, defaultUAssignedId, …) ─▶ AppResources
```

Spread `rs.getOutputs()` into its args. The keys `AppResources` reads from it are `rsGroup`, `groupRoles`, `vaultInfo`, `defaultUAssignedId` and `diskEncryptionSet`; the rest (`logs`, `vnet`, `defaultAppIdentity`) are not inputs of `AppResources`. The full one-stack example is in the [README](../README.md#example-one-stack-with-all-three).

## 🚀 Quick start

```typescript
import { AppResources, ResourceBuilder } from '@drunk-pulumi/azure-components';

const rs = new ResourceBuilder('my-stack', {
  vaultCreate: { groupMembers: { contributor: ['<deployer object id>'] } },
  defaultUAssignedIdCreate: {},
});

const apps = new AppResources('my-stack', {
  ...rs.getOutputs(),
  storageAccount: {},
  serviceBus: { sku: { name: 'Standard' }, disableLocalAuth: true },
});

export const storage = apps.getOutputs().storage;
```

## 🏭 Production example

`AppResources` has no prd check of its own; each child applies its own. A shared `network.privateLink` reaches every child that takes the shared network, which satisfies the prd network checks of `KeyVault` and `ServiceBus`.

```typescript
const apps = new AppResources('my-stack', {
  ...rs.getOutputs(),
  enableEncryption: true, // CMK keys in the vault for the children that support it
  network: { privateLink: { subnetInfo: { subnetId: '<subnet id>' } } }, // prd: no public access
  storageAccount: {},
  serviceBus: { sku: { name: 'Premium' }, disableLocalAuth: true }, // Service Bus uses CMK only on Premium
});
```

## ⚙️ Inputs

### Shared inputs

Spread into every child (see the exceptions below). They are described on the [Common inputs](types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `rsGroup` | `ResourceGroupInputs` | required | The resource group of every child. |
| `groupRoles` | `GroupRoleOutputTypes` | — | The env group pair, passed to every child. |
| `vaultInfo` | `VaultInfoInputs` | — | The vault of every child. Wins over `vaultCreate`. |
| `vaultCreate` | `{ name? } & Partial<KeyVaultArgs>` | — | Creates a [KeyVault](vault/KeyVault.md) and gives it to every child. It gets the shared `network` and `defaultUAssignedId` unless it sets its own. |
| `defaultUAssignedId` | `UserAssignedIdentityInputs` | — | The shared identity. |
| `enableResourceIdentity` | `boolean` | — | Asks each child for a system-assigned identity. |
| `enableEncryption` | `boolean` | — | Asks each child for a CMK key in the vault. |
| `diskEncryptionSet` | `SubResourceInputs` | — | Passed to the children that take one (`aks`, `virtualMachine`). |
| `network` | `NetworkArgs` | — | The shared network settings. |

### Slots

Each slot is optional: give it and its component is created; leave it out and nothing is. A slot takes that component's args, all optional except the ones listed, plus `name`.

| Slot | Creates | Required in the slot |
|---|---|---|
| `storageAccount` | [StorageAccount](storage/StorageAccount.md) | — |
| `serviceBus` | [ServiceBus](services/ServiceBus.md) | `sku`, `disableLocalAuth` |
| `automation` | [Automation](services/Automation.md) | — |
| `azSearch` | [AzSearch](services/AzSearch.md) | `sku` |
| `apim` | [Apim](apim/Apim.md) | `sku`, `disableSignIn` |
| `appCert` | [AppCert](app/AppCert.md) | `domain`, `productType` |
| `appConfig` | [AppConfig](app/AppConfig.md) | — |
| `appContainerEnv` | [AppContainerEnv](app/AppContainerEnv.md) | — |
| `appService` | [AppService](app/AppService.md) | `webApps` |
| `containerRegistry` | [ContainerRegistry](aks/ContainerRegistry.md) | `sku` |
| `aks` | [AzKubernetes](aks/AzKubernetes.md) | `features` |
| `virtualMachine` | [VirtualMachine](vm/VirtualMachine.md) | `network` |
| `iotHub` | [IoTHub](app/IoTHub.md) | `sku` |
| `logicApp` | [LogicApp](app/LogicApp.md) | `integrationAccount`, `workflow` |
| `signalR` | [SignalR](app/SignalR.md) | `sku` |
| `azSql` | [AzSql](database/AzSql.md) | `administrators` |
| `mySql` | [MySql](database/MySql.md) | `sku`, `administratorLogin`, `enableAzureADAdmin`, `version` |
| `postgres` | [Postgres](database/Postgres.md) | `sku`, `administratorLogin`, `enableAzureADAdmin`, `version` |
| `redis` | [Redis](database/Redis.md) — **deprecated** | `sku`, `disableAccessKeyAuthentication` |
| `managedRedis` | [ManagedRedis](database/ManagedRedis.md) | — |

A slot's own value replaces the shared one for that child; nothing is merged. Each child is named by its slot's `name`, else by the `AppResources` name.

| Shared input | Not given to |
|---|---|
| `network` | `aks`, `virtualMachine` (their `network` has another shape; set it in the slot), `appService` |
| `enableEncryption`, `diskEncryptionSet` | `appService` |

## 📤 Outputs

`getOutputs()` returns `vaultInfo` plus one entry per slot, each the child's own `getOutputs()` or `undefined` when the slot is not set:

| Property | Notes |
|---|---|
| `vaultInfo` | the vault given or created; `undefined` when neither |
| `storage` | from the `storageAccount` slot |
| `apim`, `serviceBus`, `automation`, `azSearch`, `appCert`, `appConfig`, `appContainerEnv`, `appService`, `containerRegistry`, `aks`, `virtualMachine`, `iotHub`, `logicApp`, `signalR`, `azSql`, `mySql`, `postgres`, `redis`, `managedRedis` | one per slot of the same name |

The component instances are public properties under the same names (`apps.storage`, `apps.aks`, …).

## 🧱 What it creates

| Resource | Type | Created when |
|---|---|---|
| Key Vault | [KeyVault](vault/KeyVault.md) | `vaultCreate` is set and `vaultInfo` is not |
| one component per slot | see the slot table | the slot is set |

`AppResources` creates nothing else: every group, role grant, vault secret and vault-group join comes from the child.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| `AppResources` itself | no check | no check |
| `vaultCreate`, `serviceBus`, `appConfig`, `managedRedis` without a private network | allowed | **throws** (from the child) |

The rules differ per child — for example `KeyVault` and `ServiceBus` also accept `ipRules` / `vnetRules`, `AppConfig` and `ManagedRedis` only private link. See each child's page.

## 🔐 Security and access

- **Identity:** each child gets the shared `defaultUAssignedId` and `enableResourceIdentity`, and decides how to use them.
- **Encryption:** each child that supports `enableEncryption` creates its own key in the shared vault.
- **Secrets written to the vault:** none by `AppResources` itself. Each child writes its own into the shared vault.

**Role map:** None — this component grants no roles. Each child carries its own role map.

## ⚠️ Gotchas and limits

- A slot cannot pick its own vault: `AppResources` always passes its own `vaultInfo` (given or created) to the child, after the slot's values.
- With both `vaultInfo` and `vaultCreate`, `vaultInfo` wins and `vaultCreate` is ignored without a warning.
- Spreading `rs.getOutputs()` brings the foundation `vaultInfo`, so a `vaultCreate` next to it is ignored. For a separate app vault, pass the other shared inputs without `vaultInfo`.
- `redis` and `managedRedis` can both be set. Give `managedRedis` its own `name` while both exist, or both write the same vault secrets.
- Every child without a `name` takes the `AppResources` name.

## 🔗 Reference

- Source: `src/AppResources.ts`
- Related: [ResourceBuilder](ResourceBuilder.md), [EntraIDResources](EntraIDResources.md), [Common inputs](types.md)
- All groups and roles: [Access and permissions reference](access-and-permissions.md)
