# UserAssignedIdentity

`UserAssignedIdentity` creates an Azure user-assigned managed identity and adds federated credentials, Entra ID group memberships and vault secrets holding its ids.

```typescript
import { UserAssignedIdentity } from '@drunk-pulumi/azure-components/azAd';
```

> **Status:** stable
> **Also created by:** `ResourceBuilder.defaultUAssignedIdCreate`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { UserAssignedIdentity } from '@drunk-pulumi/azure-components/azAd';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const uid = new UserAssignedIdentity('app', {
  rsGroup: rs.rsGroup.getOutputs(),
});

export const outputs = uid.getOutputs();
```

## 🏭 Production example

The component has no prd-only checks. This example adds what a workload identity usually needs: its ids in the vault, a federated credential for a Kubernetes service account, and a group membership.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { UserAssignedIdentity } from '@drunk-pulumi/azure-components/azAd';

const rs = new ResourceBuilder('my-stack', {
  vaultCreate: {},
  groupRolesCreate: { name: 'my-stack' },
});

const uid = new UserAssignedIdentity('app', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo, // writes the ids to the vault
  memberof: rs.groupRoles ? [rs.groupRoles.readOnly] : undefined,
  federations: {
    'aks-app': {
      issuer: '<AKS OIDC issuer URL>',
      subject: 'system:serviceaccount:<namespace>:<service account>',
    },
  },
});
```

## 🧩 Through AppResources / ResourceBuilder

`ResourceBuilder` creates one shared identity with `defaultUAssignedIdCreate`. It fills in `rsGroup` and `vaultInfo` itself.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';

const rs = new ResourceBuilder('my-stack', {
  vaultCreate: {},
  groupRolesCreate: { name: 'my-stack' },
  defaultUAssignedIdCreate: {
    memberof: 'readOnly', // the env group it joins; default 'readOnly'
  },
});

export const identity = rs.defaultUAssignedId?.getOutputs();
```

Here `memberof` is a group key (`'readOnly'` or `'contributor'`) of the builder's own env groups, not a list of groups. It only takes effect when the builder has `groupRoles` or `groupRolesCreate`. The builder also adds the identity to the vault's readOnly group, unless `joinVaultReadOnly: false` is set.

[Postgres](../database/Postgres.md), [MySql](../database/MySql.md), [AzKubernetes](../aks/AzKubernetes.md) and [Automation](../services/Automation.md) create their own identity with this component.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `vaultInfo`) are on the [Common inputs](../types.md) page. `groupRoles` is not an input of this component.

| Input | Type | Default | What it does |
|---|---|---|---|
| `memberof` | `Input<{ objectId; displayName }>[]` | — | Entra ID groups the identity's principal joins. |
| `federations` | `Record<string, { subject; issuer? }>` | — | One federated identity credential per key. The key is the credential name. |
| `federations.<key>.subject` | `Input<string>` | — | The token subject to trust, for example a Kubernetes service account. |
| `federations.<key>.issuer` | `Input<string>` | `https://login.microsoftonline.com/<tenant id>/v2.0` | The token issuer to trust. |

## 📤 Outputs

What `getOutputs()` returns. The same values are public properties of the component.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |
| `clientId` | `Output<string>` | Client (application) id |
| `principalId` | `Output<string>` | Object id of the identity's service principal |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `managedidentity:UserAssignedIdentity` | always |
| Federated credential `<key>` | `managedidentity:FederatedIdentityCredential` | one per `federations` key |
| Group membership | `azuread:GroupMember` | one per `memberof` entry |
| Vault secrets `<name>-uid-id`, `<name>-uid-clientid`, `<name>-uid-principalid` | Key Vault secret | `vaultInfo` is set |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any stack check | none | none — the component behaves the same on every stack |

## 🔐 Security and access

- **Identity:** the component is the identity. Other components take its outputs as `defaultUAssignedId` (see [Common inputs](../types.md)).
- **Federated credentials:** every credential has the audience `api://AzureADTokenExchange`. Anyone who can get a token from the issuer for the given subject can sign in as this identity.
- **Encryption:** not applicable.
- **Secrets written to the vault:** the resource id, the client id and the principal id, under the names in the table above. The secret names are lower case, and the stack name is removed from them.

**Role map:** None — this component grants no roles. It only adds the identity to the `memberof` groups.

## ⚠️ Gotchas and limits

- Group memberships are kept when the identity is deleted. Pulumi drops them from the state but does not remove them in Entra ID.
- Federated credentials are deleted together with the identity.
- The component itself grants no access to the vault. Through `ResourceBuilder`, the builder adds the identity to the vault's readOnly group.
- With the `protect` resource option set, the component adds a `CanNotDelete` management lock on the identity.

## 🔗 Reference

- Source: `src/azAd/UserAssignedIdentity.ts`
- Related: [ResourceBuilder](../ResourceBuilder.md), [AzKubernetes](../aks/AzKubernetes.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
