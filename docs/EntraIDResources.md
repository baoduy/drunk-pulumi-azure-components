# EntraIDResources

`EntraIDResources` is the package-root entry point for everything in Entra ID: keyed groups, contributor/readOnly group pairs, app registrations, one set of SRE and MDM infra roles, and Pulumi deployer identities.

```typescript
import { EntraIDResources } from '@drunk-pulumi/azure-components';
```

## 🚀 Usage

```typescript
import { EntraIDResources } from '@drunk-pulumi/azure-components';

const entra = new EntraIDResources('my-stack', {
  groups: { ops: { members: ['<ops user object id>'] } },
  groupRoles: { env: { contributor: { members: ['<developer object id>'] } } },
  infraRoles: {
    enablePIM: true,
    approvers: ['<approver group object id>'],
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
      federatedCredentials: [
        {
          name: 'github-main',
          issuer: 'https://token.actions.githubusercontent.com',
          subject: 'repo:<org>/<repo>:ref:refs/heads/main',
        },
      ],
    },
  },
});

export const entraOutputs = entra.getOutputs(); // groups, groupRoles, appRegistrations, infraRoles, pulumiDeployers
```

Each entry builds one component, keyed by the record key:

| Entry | Builds | Output |
|---|---|---|
| `groups` | one [AzRole](azAd/AzRole.md) per key | `groups.<key>` |
| `groupRoles` | one [GroupRole](azAd/GroupRole.md) pair per key | `groupRoles.<key>.contributor` / `.readOnly` |
| `appRegistrations` | one [AppRegistration](azAd/AppRegistration.md) per key | `appRegistrations.<key>` |
| `infraRoles` | one [InfraRoles](azAd/InfraRoles.md) | `infraRoles.sre` / `.mdm`; `undefined` when not given |
| `pulumiDeployers` | one [InfraPulumiDeployer](azAd/InfraPulumiDeployer.md) per key | `pulumiDeployers.<key>` |

- **Joining groups by key.** An app registration joins this component's groups with `memberOfGroups`: a `groups` key (`'ops'`) or `<groupRoles key>.contributor` / `.readOnly` (`'env.readOnly'`). Its service principal is the member. Groups of another `EntraIDResources` are joined through `memberof`.
- **Vault.** `vaultInfo` is passed to every app registration and deployer that does not name its own.
- **Order.** `ResourceBuilder` needs the group roles before it creates the vault, and app registrations that store secrets need that vault. So a stack usually has two of these components: groups first, apps after. The [README example](../README.md#example-one-stack-with-all-three) shows the pattern.

## 🔐 Role map

`EntraIDResources` grants nothing itself. Each entry carries the role map of the component it builds:

| Entry | Groups and names | Roles | PIM |
|---|---|---|---|
| `groups` | `ROL <STACK> <KEY>` ([AzRole](azAd/AzRole.md)) | none | per group, `enablePIM` |
| `groupRoles` | `ROL <STACK> <KEY> CONTRIBUTOR` → `ROL <STACK> <KEY> READONLY` ([GroupRole](azAd/GroupRole.md)) | none here; [RsGroup](common/RsGroup.md) grants the env pair its role lists | none |
| `appRegistrations` | `ROL <STACK> <KEY>-<ROLE VALUE>` per app role ([AppRegistration](azAd/AppRegistration.md)) | the service principal's `roleAssignments` | none |
| `infraRoles` | the 8 `ROL INFRA …` groups ([AzSRERoles](azAd/AzSRERoles.md), [MDMRoles](azAd/MDMRoles.md)) | Entra, Azure and Intune roles | groups 3, 4, 6, 7 with `enablePIM` |
| `pulumiDeployers` | none; one service principal per key | `Owner` on the subscriptions, Graph permissions ([InfraPulumiDeployer](azAd/InfraPulumiDeployer.md)) | none |

## ⚠️ Gotchas & limits

- **Refused before anything is created.** Bad `infraRoles` (a missing PIM approver, a PIM setting outside its limits) and a deployer with both deployment options off stop the deploy before any child of this component is created.
- **Unknown group keys.** A `memberOfGroups` key that names no group of this component fails `pulumi preview`, listing the known keys. Setting `memberOfGroups` with `servicePrincipal.enable: false` fails too.
- **Deployer keys.** A `pulumiDeployers` key must differ from every `appRegistrations` key on the same component. Both store their ids in the same vault under that key (`<key>-client-id`, `<key>-principal-id`), so the same key makes them collide. The code does not check this.
- **One set of infra roles per tenant.** The `ROL INFRA` names are fixed. Give `infraRoles` to one `EntraIDResources` only, and do not also deploy a standalone [InfraRoles](azAd/InfraRoles.md).
- **Deployer client secrets.** Deployers sign in with federated credentials and get no client secret unless `enableClientSecret` is on.

## 🔗 Reference

- Generated API page: none yet (the docs generator has not written one).
- Related: [ResourceBuilder](ResourceBuilder.md), [AppResources](AppResources.md), and every component in the table above.
- Guide: [Entra ID Groups for SRE and MDM Teams](azAd/SRE-MDM-Access-Guide.md).
- All groups and roles in one place: [Access and permissions reference](access-and-permissions.md).
