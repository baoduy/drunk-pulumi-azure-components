# AppService

Creates an App Service plan and one web app per `webApps` entry, with secure site defaults, basic-auth publishing turned off, and `alwaysOn` / zone redundancy turned on in prd where the plan SKU supports them.

```typescript
import { AppService } from '@drunk-pulumi/azure-components/app';
```

> **Status:** stable
> **Also created by:** `AppResources.appService`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { AppKind, AppService } from '@drunk-pulumi/azure-components/app';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const web = new AppService('web', {
  rsGroup: rs.rsGroup.getOutputs(),
  kind: AppKind.AppLinux,
  reserved: true, // azure-native AppServicePlan input, passed through
  sku: { name: 'B1', tier: 'Basic', capacity: 1 },
  webApps: [{ name: 'api', siteConfig: { linuxFxVersion: 'NODE|20-lts' } }],
});

export const outputs = web.getOutputs();
```

## 🏭 Production example

```typescript
const web = new AppService('web', {
  ...rs.getOutputs(),             // rsGroup, vaultInfo, defaultUAssignedId…
  enableResourceIdentity: true,   // system-assigned identity on each web app (plus defaultUAssignedId when set)
  kind: AppKind.AppLinux,
  reserved: true,
  sku: { name: 'P1v3', tier: 'PremiumV3', capacity: 2 }, // prd: literal tier + capacity ≥ 2 → zoneRedundant and alwaysOn default to true
  webApps: [
    {
      name: 'api',
      kind: AppKind.AppLinux,
      siteConfig: { linuxFxVersion: 'NODE|20-lts' },
      publicNetworkAccess: 'Disabled', // azure-native WebApp input, passed through
    },
  ],
});
```

## 🧩 Through AppResources / ResourceBuilder

```typescript
new AppResources('my-stack', {
  ...rs.getOutputs(),
  appService: { sku: { name: 'B1', tier: 'Basic' }, webApps: [{ name: 'api' }] },
});
```

`AppResources` names the component `appService.name`, else the `AppResources` name. It removes `network`, `enableEncryption` and `diskEncryptionSet` before it passes its shared inputs on, and always passes its own `vaultInfo`.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page. Every other azure-native `AppServicePlanArgs` input (`sku`, `reserved`, `perSiteScaling`, `zoneRedundant`…) is passed to the plan as given, except `resourceGroupName`, `location` and `name`.

| Input | Type | Default | What it does |
|---|---|---|---|
| `kind` | `AppKind` | — | Kind of the plan (`app`, `app,linux`, `functionapp`, …). The web apps do not inherit it. |
| `zoneRedundant` | `boolean` | `true` in prd when `sku.tier` is a zone-capable tier and `sku.capacity` ≥ 2, else `false` | Plan zone redundancy. Zone-capable tiers: `PremiumV2`, `PremiumV3`, `PremiumMV3`, `PremiumV4`, `ElasticPremium`, `IsolatedV2`. |
| `webApps` | `Array<…>` | — (required) | One web app per entry. Each entry takes every azure-native `WebAppArgs` input except `resourceGroupName`, `location`, `serverFarmId`, `kind` and `name`, plus the fields below. |
| `webApps[].name` | `string` | — (required) | Used in the Pulumi resource name `<component>-<name>`. |
| `webApps[].kind` | `AppKind` | — | Kind of this web app. |
| `webApps[].allowBasicPublishing` | `boolean` | `false` | Re-enables basic-auth (publish-profile) publishing for FTP and SCM. FTP also needs `siteConfig.ftpsState` set to `'FtpsOnly'` or `'AllAllowed'`. |
| `webApps[].identity` | `ManagedServiceIdentityArgs` | from `enableResourceIdentity` / `defaultUAssignedId` | Replaces the identity the component would set on this web app. |
| `webApps[].httpsOnly` | `boolean` | `true` | |
| `webApps[].siteConfig` | `SiteConfigArgs` | `minTlsVersion: '1.2'`, `ftpsState: 'Disabled'`, `http20Enabled: true`, `alwaysOn` (see dev vs prd) | Each value you set wins over the default; the rest of the defaults stay. |

`AppKind` values: `App` (`app`), `AppLinux` (`app,linux`), `AppLinuxContainer` (`app,linux,container`), `HyperV` (`hyperV`), `AppContainerWindows` (`app,container,windows`), `AppLinuxKubernetes`, `AppLinuxContainerKubernetes`, `FunctionApp` (`functionapp`), `FunctionAppLinux` (`functionapp,linux`), `FunctionAppLinuxContainerKubernetes`, `FunctionAppLinuxKubernetes`.

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Id of the App Service **plan** |
| `resourceName` | `Output<string>` | Name of the plan |
| `resourceGroupName` | `Output<string>` | |

The web apps are not exposed as outputs.

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `azure-native:web:AppServicePlan` | always |
| `<name>-<webApp.name>` | `azure-native:web:WebApp` | once per `webApps` entry |
| `<name>-<webApp.name>-ftp` | `azure-native:web:WebAppFtpAllowed` | once per `webApps` entry; `allow` = `allowBasicPublishing ?? false` |
| `<name>-<webApp.name>-scm` | `azure-native:web:WebAppScmAllowed` | once per `webApps` entry; `allow` = `allowBasicPublishing ?? false` |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| `siteConfig.alwaysOn` | `false` | `true` when `sku.tier` is one of `Basic`, `Standard`, `Premium`, `PremiumV2`, `PremiumV3`, `PremiumMV3`, `PremiumV4`, `Isolated`, `IsolatedV2`, else `false` |
| Plan `zoneRedundant` | `false` | `true` on a zone-capable tier with `sku.capacity` ≥ 2, else `false` |

Both prd defaults only apply when `sku.tier` is a string and `sku.capacity` is a number at construction time; a `sku` passed as an `Output` gets neither. A value you set always wins. Nothing throws or warns.

## 🔐 Security and access

- **Identity:** the identity goes on each web app, not on the plan. `defaultUAssignedId` gives a user-assigned identity, `enableResourceIdentity` a system-assigned one, both together `SystemAssigned, UserAssigned`. A web app's own `identity` replaces it.
- **Transport:** HTTPS only and TLS 1.2 minimum by default; FTP is off (`ftpsState: 'Disabled'`) and basic-auth FTP/SCM publishing is off.
- **Encryption:** none added by this component.
- **Secrets written to the vault:** none.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- Basic-auth publishing is off by default, so SCM (Kudu/zip) deploys with publish-profile credentials fail until you set `allowBasicPublishing: true` on that web app. FTP deploys also need `siteConfig.ftpsState: 'FtpsOnly'` (or `'AllAllowed'`).
- An existing prd plan on a zone-capable tier with `sku.capacity` ≥ 2 gets `zoneRedundant: true` on its next `up`. Set `zoneRedundant: false` to keep it as it is.
- `getOutputs()` returns the plan, not the web apps. Look a web app up by name if another component needs it.
- An empty `webApps` array creates the plan only.

## 🔗 Reference

- Source: `src/app/AppService.ts`
- Related: [AppResources](../AppResources.md), [AppCert](AppCert.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
