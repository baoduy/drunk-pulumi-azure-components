# AzKubernetes

`AzKubernetes` creates an AKS cluster (`Base` or `Automatic` SKU) plus its own admin/contributor/readOnly Entra groups and the app registration the cluster signs in as.

```typescript
import { AzKubernetes } from '@drunk-pulumi/azure-components/aks';
```

## 🚀 Usage

```typescript
import { AzKubernetes } from '@drunk-pulumi/azure-components/aks';
import { RsGroup } from '@drunk-pulumi/azure-components/common';

const rsGroup = new RsGroup('demo').getOutputs();

const aks = new AzKubernetes('demo', {
  rsGroup,
  agentPoolProfiles: [
    { name: 'system', vnetSubnetID: '<subnet id>', enableEncryptionAtHost: false, osDiskSizeGB: 128 },
  ],
  features: { enablePrivateCluster: false, enableAzureKeyVault: true },
  groupMembers: { admin: ['<admin object id>'], contributor: ['<contributor object id>'] },
});

export const clusterId = aks.id;
```

- `sku.name` left out resolves to `Automatic` in a `prd` stack and `Base` elsewhere; an explicit value always wins. `Automatic` needs `network.apiServerSubnetId`, `systemNodeSubnetId` and `workloadNodeSubnetId`; `Base` needs `agentPoolProfiles` (an empty array is accepted for an existing cluster).
- `features.enablePodIdentity` does not exist on `AzKubernetesArgs`: the retired AKS pod-managed-identity add-on is never requested, even from an untyped caller that still sets it.
- `disableLocalAccounts` is always `true`: Kubernetes local accounts are never available on a cluster this component creates.
- `features.enableAzureKeyVault` turns on the CSI Key Vault secrets-provider add-on and joins its managed identity to the vault's `readOnly` group automatically (through `addMemberToVaultRole`, inherited from `BaseResourceComponent`).
- `groupMembers` takes three tiers: `admin`, `contributor` and `readOnly`.

## 🔐 Role map

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| admin | `ROL <STACK> <NAME>-AKS-ADMIN` | contributor | none as an Azure role; granted cluster-admin inside Kubernetes via `aadProfile.adminGroupObjectIDs` | `groupMembers.admin` |
| contributor | `ROL <STACK> <NAME>-AKS CONTRIBUTOR` | readOnly | `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Writer` (cluster) | `groupMembers.contributor` |
| readOnly | `ROL <STACK> <NAME>-AKS READONLY` | nothing | `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Reader` (cluster) | `groupMembers.readOnly` |
| — | the cluster's system-assigned identity (`enableResourceIdentity`) | the env readOnly group | `Contributor` on the resource group and on the node resource group | automatic |
| — | the cluster's Key Vault secrets-provider identity (`features.enableAzureKeyVault`) | the vault's `readOnly` group | none granted here (vault roles are granted by `KeyVault`) | automatic |
| — | the cluster's app registration `<name>-identity` (always created) | nothing; the env readOnly group is assigned to its service principal when `groupRoles` is given | `Reader` (resource group) | automatic |
| — | the cluster identity `<name>-cluster-identity` (Automatic SKU only) | nothing | `Network Contributor` (the cluster subnet's VNet) | automatic |
| — | the kubelet identity, when `attachToAcr` is given | nothing | `Container Registry Repository Reader` (that registry) | automatic |

**PIM and approval.** None: `AzKubernetes` sets no PIM on its groups.

## ⚠️ Gotchas & limits

- A `Base` cluster throws at construction if `agentPoolProfiles` is left out: give the node pools, or an empty list for an existing cluster.
- Removing `sku.name` from an existing `prd` cluster requests `Automatic`; Azure cannot migrate a `Base` cluster to `Automatic`, so an existing `prd` cluster must keep `sku.name: 'Base'`.
- Group display names aren't fully consistent: `admin` is `<NAME>-AKS-ADMIN` (hyphen before `ADMIN`), while `contributor`/`readOnly` are `<NAME>-AKS CONTRIBUTOR` / `READONLY` (space) — `admin` is a direct `AzRole`, the other two go through `GroupRole`'s own naming.
- Entra RBAC (`aadProfile`) — and with it the cluster's admin-group binding — is set only when the caller also passes the env `groupRoles`, even though that value plays no other role here. Leave it out and the cluster has `disableLocalAccounts: true` with no `aadProfile` either.
- `features.enableCostAnalysis` is skipped with a warning on the `Free` tier (Azure rejects it there), and is not turned on by default even in `prd` unless you set it yourself.

## 🔗 Reference

- Generated API page: [AzKubernetes](AzKubernetes.md).
- Related: [KeyVault](../vault/KeyVault.md) (its secrets-provider identity joins the vault's `readOnly` group), [AppResources](../AppResources.md) (`aks` block), [GroupRole](../azAd/GroupRole.md), [AzRole](../azAd/AzRole.md).
- [Access and permissions reference](../access-and-permissions.md).
