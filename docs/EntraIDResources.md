# EntraIDResources

`EntraIDResources` creates everything a stack needs in Entra ID from one call: keyed security groups, contributor/readOnly group pairs, app registrations, one set of SRE and MDM infra roles, and Pulumi deployer identities.

```typescript
import { EntraIDResources } from '@drunk-pulumi/azure-components';
```

> **Status:** stable
> **Also created by:** entry point; nothing else creates it.

## 🧭 Where it sits

`EntraIDResources` comes first, and a stack usually has two of them:

1. **Groups first.** One `EntraIDResources` creates the env group pair and any extra groups. Its `groupRoles.<key>` feeds `ResourceBuilder.groupRoles`, which needs it before it creates the vault.
2. [ResourceBuilder](ResourceBuilder.md) creates the resource group and vault.
3. **Apps after.** A second `EntraIDResources` takes `rs.vaultInfo` for app registrations and deployers that keep their ids and secrets in that vault. It joins the first one's groups through `memberof`.
4. [AppResources](AppResources.md) creates the rest.

| Output of `EntraIDResources` | Feeds |
|---|---|
| `groupRoles.<key>` | `ResourceBuilder.groupRoles` (and `AppResources.groupRoles` through `rs.getOutputs()`) |
| `groups.<key>` | `memberof` of an app registration in another `EntraIDResources` |

The full one-stack example is in the [README](../README.md#example-one-stack-with-all-three).

## 🚀 Quick start

```typescript
import { EntraIDResources, ResourceBuilder } from '@drunk-pulumi/azure-components';

const entra = new EntraIDResources('my-stack', {
  groups: { ops: { members: ['<ops user object id>'] } },
  groupRoles: { env: { contributor: { members: ['<deployer object id>'] } } },
});

const rs = new ResourceBuilder('my-stack', {
  groupRoles: entra.groupRoles.env,
  vaultCreate: { groupMembers: { contributor: ['<deployer object id>'] } },
});

const apps = new EntraIDResources('my-stack-apps', {
  vaultInfo: rs.vaultInfo,
  appRegistrations: {
    api: { servicePrincipal: { enable: true }, memberof: [entra.groups.ops] },
  },
});

export const outputs = { entra: entra.getOutputs(), apps: apps.getOutputs() };
```

**Output** (stack `dev`):

```json
{
  "entra": {
    "groups": {
      "ops": {
        "objectId": "<group object id>",
        "displayName": "ROL DEV OPS"
      }
    },
    "groupRoles": {
      "env": {
        "contributor": {
          "objectId": "<group object id>",
          "displayName": "ROL DEV ENV CONTRIBUTOR"
        },
        "readOnly": {
          "objectId": "<group object id>",
          "displayName": "ROL DEV ENV READONLY"
        }
      }
    },
    "appRegistrations": {},
    "pulumiDeployers": {},
    "readOnlyAgents": {}
  },
  "apps": {
    "groups": {},
    "groupRoles": {},
    "appRegistrations": {
      "api": {
        "tenantId": "<tenant id>",
        "clientId": "<client id>",
        "servicePrincipalId": "<service principal id>",
        "vaultSecrets": {
          "client-id": {
            "id": "<secret id>",
            "vaultUrl": "<vault url>",
            "version": "<secret version>"
          },
          "principal-id": {
            "id": "<secret id>",
            "vaultUrl": "<vault url>",
            "version": "<secret version>"
          }
        },
        "applicationId": "<application id>",
        "roleGroups": {}
      }
    },
    "pulumiDeployers": {},
    "readOnlyAgents": {}
  }
}
```

## 🏭 Production example

`EntraIDResources` has no prd check of its own. The example adds the infra roles with PIM and a deployer that signs in from GitHub Actions.

```typescript
const infra = new EntraIDResources('infra', {
  groupRoles: { env: {} },
  appRegistrations: {
    api: { servicePrincipal: { enable: true }, memberOfGroups: ['env.readOnly'] }, // joins this component's group by key
  },
  infraRoles: {
    enablePIM: true,                               // eligible, not standing, membership
    approvers: ['<approver group object id>'],     // required with PIM
    sre: {
      subscriptions: [
        { id: '<non-prod subscription id>', isPrd: false },
        { id: '<production subscription id>', isPrd: true },
      ],
    },
    mdm: {
      supportScopeGroups: ['<group of the staff the helpdesk supports>'],
      managedScopeGroups: ['<group of the users and devices MDM manages>'],
    },
  },
  pulumiDeployers: {
    deployer: {
      enableIntuneDeployment: true,
      federatedCredentials: [                      // no stored secret
        {
          name: 'github-main',
          issuer: 'https://token.actions.githubusercontent.com',
          subject: 'repo:<org>/<repo>:ref:refs/heads/main',
        },
      ],
    },
  },
});
```

**Output** of `infra.getOutputs()` (stack `dev`):

```json
{
  "groups": {},
  "groupRoles": {
    "env": {
      "contributor": {
        "objectId": "<group object id>",
        "displayName": "ROL DEV ENV CONTRIBUTOR"
      },
      "readOnly": {
        "objectId": "<group object id>",
        "displayName": "ROL DEV ENV READONLY"
      }
    }
  },
  "appRegistrations": {
    "api": {
      "tenantId": "<tenant id>",
      "clientId": "<client id>",
      "servicePrincipalId": "<service principal id>",
      "vaultSecrets": {},
      "applicationId": "<application id>",
      "roleGroups": {}
    }
  },
  "infraRoles": {
    "sre": {
      "reader": {
        "objectId": "<group object id>",
        "displayName": "ROL INFRA AZ-SRE-READER"
      },
      "nonProdOperator": {
        "objectId": "<group object id>",
        "displayName": "ROL INFRA AZ-SRE-NONPROD-OPERATOR"
      },
      "prodOperator": {
        "objectId": "<group object id>",
        "displayName": "ROL INFRA AZ-SRE-PROD-OPERATOR"
      },
      "platformAdmin": {
        "objectId": "<group object id>",
        "displayName": "ROL INFRA AZ-SRE-PLATFORM-ADMIN"
      },
      "auditReader": {
        "objectId": "<group object id>",
        "displayName": "ROL INFRA SEC-AUDIT-READER"
      }
    },
    "mdm": {
      "helpdesk": {
        "objectId": "<group object id>",
        "displayName": "ROL INFRA MDM-HELPDESK"
      },
      "engineer": {
        "objectId": "<group object id>",
        "displayName": "ROL INFRA MDM-ENGINEER"
      },
      "admin": {
        "objectId": "<group object id>",
        "displayName": "ROL INFRA MDM-ADMIN"
      }
    }
  },
  "pulumiDeployers": {
    "deployer": {
      "tenantId": "<tenant id>",
      "clientId": "<client id>",
      "applicationId": "<application id>",
      "servicePrincipalId": "<service principal id>",
      "vaultSecrets": {}
    }
  },
  "readOnlyAgents": {}
}
```

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `groups` | `Record<string, AzRoleArgs>` | `{}` | One [AzRole](azAd/AzRole.md) per key: `ROL <STACK> <KEY>`. |
| `groupRoles` | `Record<string, GroupRoleArgs>` | `{}` | One [GroupRole](azAd/GroupRole.md) pair per key. |
| `appRegistrations` | `Record<string, AppRegistrationArgs & { memberOfGroups? }>` | `{}` | One [AppRegistration](azAd/AppRegistration.md) per key. `vaultInfo` defaults to the component's. |
| `appRegistrations.<key>.memberOfGroups` | `string[]` | — | Groups of this component the app's service principal joins: a `groups` key (`'ops'`) or `<groupRoles key>.contributor` / `.readOnly` (`'env.readOnly'`). Added to the app's `memberof`. |
| `infraRoles` | `InfraRolesArgs` | — | One [InfraRoles](azAd/InfraRoles.md): the SRE and/or MDM groups under their fixed, tenant-wide names. `sre` and `mdm` are each optional; give at least one. |
| `pulumiDeployers` | `Record<string, InfraPulumiDeployerArgs>` | `{}` | One [InfraPulumiDeployer](azAd/InfraPulumiDeployer.md) per key, with every deployer option: `enableAzureDeployment`, `enableEntraDeployment`, `enableIntuneDeployment` and `enableAccessReviewDeployment` (declares `AccessReview.ReadWrite.All` for [AccessReview](azAd/AccessReview.md); default `false`). `vaultInfo` defaults to the component's. |
| `readOnlyAgents` | `Record<string, ReadOnlyAgentAppArgs>` | `{}` | One [ReadOnlyAgentApp](azAd/ReadOnlyAgentApp.md) per key. `vaultInfo` defaults to the component's. |
| `vaultInfo` | `VaultInfoInputs` | — | The vault given to every app registration and deployer that does not name its own. See [Common inputs](types.md). |

## 📤 Outputs

`getOutputs()` returns the same six properties that are also public on the instance:

| Property | Type | Notes |
|---|---|---|
| `groups` | `Record<string, { objectId, displayName }>` | one per `groups` key |
| `groupRoles` | `Record<string, GroupRoleOutputTypes>` | `groupRoles.<key>.contributor` / `.readOnly` |
| `appRegistrations` | `Record<string, AppRegistration outputs>` | one per `appRegistrations` key |
| `infraRoles` | `InfraRoles` outputs \| `undefined` | `sre` / `mdm`, each `undefined` when not given; `undefined` when `infraRoles` is not given |
| `pulumiDeployers` | `Record<string, InfraPulumiDeployer outputs>` | one per `pulumiDeployers` key |
| `readOnlyAgents` | `Record<string, ReadOnlyAgentApp outputs>` | one per `readOnlyAgents` key; `{}` when none |

## 🧱 What it creates

| Resource | Type | Created when |
|---|---|---|
| `<key>` security group | [AzRole](azAd/AzRole.md) | per `groups` key |
| `<key>` group pair | [GroupRole](azAd/GroupRole.md) | per `groupRoles` key |
| `<key>` app registration | [AppRegistration](azAd/AppRegistration.md) | per `appRegistrations` key |
| the infra roles groups | [InfraRoles](azAd/InfraRoles.md) | `infraRoles` is set |
| `<key>` deployer identity | [InfraPulumiDeployer](azAd/InfraPulumiDeployer.md) | per `pulumiDeployers` key |

Each child is named by its record key (the infra roles by the component's name), not prefixed with the component's name.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| `EntraIDResources` itself | no check | no check |

`InfraRoles` separates non-prod and prod subscriptions by each entry's own `isPrd`, not by the stack. See [InfraRoles](azAd/InfraRoles.md).

## 🔐 Security and access

- **Identity:** app registrations and deployers each get a service principal; see their pages.
- **Encryption:** none.
- **Secrets written to the vault:** the app registrations and deployers write their ids (and any client secret) into their `vaultInfo` under their key. `EntraIDResources` itself writes none.
- **Deployers:** they sign in with federated credentials and get no client secret unless `enableClientSecret` is on. Limit who can change their federated credentials, since those grant everything the identity holds.

**Role map:** None — this component grants no roles itself. Each entry carries the role map of the component it builds: [AzRole](azAd/AzRole.md), [GroupRole](azAd/GroupRole.md), [AppRegistration](azAd/AppRegistration.md), [InfraRoles](azAd/InfraRoles.md), [InfraPulumiDeployer](azAd/InfraPulumiDeployer.md).

## ⚠️ Gotchas and limits

- **Refused before anything is created.** Invalid `infraRoles` and invalid deployer args throw before any child of the component is created.
- **Unknown group keys.** A `memberOfGroups` key that names no group of this component throws and lists the known keys. `memberOfGroups` with `servicePrincipal.enable: false` throws too.
- **Other components' groups.** `memberOfGroups` only names this component's keys. Join groups of another `EntraIDResources` with `memberof`.
- **Deployer and app keys.** A `pulumiDeployers` key must differ from every `appRegistrations` key on the same component: both write `<key>`-named vault secrets (`client-id`, `principal-id`), so the same key makes them collide. The code does not check this.
- **One set of infra roles per tenant.** The `ROL INFRA` names are fixed. Give `infraRoles` to one `EntraIDResources` only, and do not also deploy a standalone [InfraRoles](azAd/InfraRoles.md).

## 🔗 Reference

- Source: `src/EntraIDResources.ts`
- Related: [ResourceBuilder](ResourceBuilder.md), [AppResources](AppResources.md), [Common inputs](types.md)
- Guide: [Entra ID Groups for SRE and MDM Teams](azAd/SRE-MDM-Access-Guide.md)
- All groups and roles: [Access and permissions reference](access-and-permissions.md)
