# AzKubernetes

Creates an AKS cluster — `Base` with your node pools, or `Automatic` with AKS-managed nodes — together with its own admin, contributor and readOnly Entra groups, the app registration it signs in as, SSH credentials in the vault, Cilium overlay networking, maintenance windows and optional customer-key disk encryption, ACR pull, Key Vault CSI and Argo CD.

```typescript
import { AzKubernetes } from '@drunk-pulumi/azure-components/aks';
```

> **Status:** stable
> **Also created by:** `AppResources.aks`

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: a public `Base` cluster with one node pool.

```typescript
import { ResourceBuilder } from '@drunk-pulumi/azure-components';
import { AzKubernetes } from '@drunk-pulumi/azure-components/aks';

const rs = new ResourceBuilder('my-stack', { vaultCreate: {} });

const aks = new AzKubernetes('my-aks', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo, // stores the SSH keys and app registration secrets
  features: { enablePrivateCluster: false },
  agentPoolProfiles: [
    { name: 'system', mode: 'System', count: 1, vnetSubnetID: '<subnet id>', enableEncryptionAtHost: true, osDiskSizeGB: 128 },
  ],
});

export const outputs = aks.getOutputs();
```

**Output** (stack `dev`):

```json
{
  "id": "<resource id>",
  "resourceName": "<cluster name>",
  "resourceGroupName": "<resource group name>",
  "namespaces": {},
  "azAppIdentity": {
    "tenantId": "<tenant id>",
    "clientId": "<client id>",
    "servicePrincipalId": "<service principal id>",
    "vaultSecrets": {
      "client-id": {
        "id": "<secret id>",
        "vaultUrl": "<vault url>",
        "version": "<secret version>"
      },
      "client-secret": {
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
  },
  "kubeletIdentity": {
    "id": "<identity resource id>",
    "clientId": "<client id>",
    "objectId": "<object id>"
  },
  "systemIdentityId": "<principal id>",
  "groups": {
    "contributor": {
      "objectId": "<group object id>",
      "displayName": "ROL DEV MY-AKS CONTRIBUTOR"
    },
    "readOnly": {
      "objectId": "<group object id>",
      "displayName": "ROL DEV MY-AKS READONLY"
    }
  },
  "adminGroup": {
    "objectId": "<group object id>",
    "displayName": "ROL DEV MY-AKS-ADMIN"
  }
}
```

## 🏭 Production example

In a prd stack, leaving `sku.name` out gives an `Automatic` cluster, which needs three subnets in one VNet and takes no node pool.

```typescript
const aks = new AzKubernetes('my-aks', {
  rsGroup: rs.rsGroup.getOutputs(),
  vaultInfo: rs.vaultInfo,
  groupRoles: rs.groupRoles,                    // turns on Entra RBAC and the admin-group binding
  features: {
    enablePrivateCluster: true,
    enableAzureKeyVault: true,
    enableCostAnalysis: true,                   // prd: warns when left off
  },
  network: {
    apiServerSubnetId: '<api server subnet id>',  // Automatic: required, at least /28, delegated to AKS
    systemNodeSubnetId: '<system node subnet id>',// Automatic: required, at least /26
    workloadNodeSubnetId: '<workload subnet id>', // Automatic: required
  },
  logWorkspace: rs.logs?.getOutputs().workspace, // prd: Defender for Containers turns on with a workspace
  attachToAcr: acr.getOutputs(),
  groupMembers: { admin: ['<admin object id>'], readOnly: ['<team object id>'] },
});
```

**Output** (stack `prd`):

```json
{
  "id": "<resource id>",
  "resourceName": "<cluster name>",
  "resourceGroupName": "<resource group name>",
  "namespaces": {},
  "privateDnsZone": {
    "id": "<private DNS zone id>",
    "resourceName": "<private DNS zone name>",
    "resourceGroupName": "<resource group name>"
  },
  "privateIpAddress": "<private IP address>",
  "azAppIdentity": {
    "tenantId": "<tenant id>",
    "clientId": "<client id>",
    "servicePrincipalId": "<service principal id>",
    "vaultSecrets": {
      "client-id": {
        "id": "<secret id>",
        "vaultUrl": "<vault url>",
        "version": "<secret version>"
      },
      "client-secret": {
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
  },
  "keyVaultSecretProviderIdentity": {
    "id": "<identity resource id>",
    "clientId": "<client id>",
    "objectId": "<object id>"
  },
  "kubeletIdentity": {
    "id": "<identity resource id>",
    "clientId": "<client id>",
    "objectId": "<object id>"
  },
  "systemIdentityId": "<principal id>",
  "oidcIssuerUrl": "<OIDC issuer URL>",
  "groups": {
    "contributor": {
      "objectId": "<group object id>",
      "displayName": "ROL PRD MY-AKS CONTRIBUTOR"
    },
    "readOnly": {
      "objectId": "<group object id>",
      "displayName": "ROL PRD MY-AKS READONLY"
    }
  },
  "adminGroup": {
    "objectId": "<group object id>",
    "displayName": "ROL PRD MY-AKS-ADMIN"
  }
}
```

`acr` is a [ContainerRegistry](ContainerRegistry.md).

## 🧩 Through AppResources / ResourceBuilder

`AppResources` passes its shared inputs except `network` (a cluster's `network` has a different shape), and its vault. `features` is required in the block.

```typescript
import { AppResources } from '@drunk-pulumi/azure-components';

new AppResources('my-stack', {
  ...rs.getOutputs(),
  aks: {
    sku: { name: 'Base' },
    features: { enablePrivateCluster: true },
    agentPoolProfiles: [
      { name: 'system', mode: 'System', count: 1, vnetSubnetID: '<subnet id>', enableEncryptionAtHost: true, osDiskSizeGB: 128 },
    ],
  },
});
```

**Output** (stack `dev`; the cluster's entry of the `AppResources` outputs):

```json
{
  "aks": {
    "id": "<resource id>",
    "resourceName": "<cluster name>",
    "resourceGroupName": "<resource group name>",
    "namespaces": {},
    "privateDnsZone": {
      "id": "<private DNS zone id>",
      "resourceName": "<private DNS zone name>",
      "resourceGroupName": "<resource group name>"
    },
    "privateIpAddress": "<private IP address>",
    "azAppIdentity": {
      "tenantId": "<tenant id>",
      "clientId": "<client id>",
      "servicePrincipalId": "<service principal id>",
      "vaultSecrets": {
        "client-id": {
          "id": "<secret id>",
          "vaultUrl": "<vault url>",
          "version": "<secret version>"
        },
        "client-secret": {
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
    },
    "kubeletIdentity": {
      "id": "<identity resource id>",
      "clientId": "<client id>",
      "objectId": "<object id>"
    },
    "systemIdentityId": "<principal id>",
    "groups": {
      "contributor": {
        "objectId": "<group object id>",
        "displayName": "ROL DEV MY-STACK-AKS CONTRIBUTOR"
      },
      "readOnly": {
        "objectId": "<group object id>",
        "displayName": "ROL DEV MY-STACK-AKS READONLY"
      }
    },
    "adminGroup": {
      "objectId": "<group object id>",
      "displayName": "ROL DEV MY-STACK-AKS-ADMIN"
    }
  }
}
```

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs (`rsGroup`, `groupRoles`, `vaultInfo`, `enableResourceIdentity`, `defaultUAssignedId`, `enableEncryption`, `diskEncryptionSet`, `logStorage`, `logCategories`, `metricCategories`) are on the [Common inputs](../types.md) page.

### SKU name

> **Warning:** removing `sku.name` from an existing prd stack requests Automatic. Azure cannot migrate a Base cluster to Automatic, so keep `sku.name: 'Base'` on every existing prd cluster.

### Cluster

| Input | Type | Default | What it does |
|---|---|---|---|
| `sku.name` | `ManagedClusterSKUName` | `Automatic` in prd, `Base` elsewhere | Cluster kind. A given value always wins. |
| `sku.tier` | `ManagedClusterSKUTier` | `Standard` in prd and on every `Automatic` cluster, `Free` elsewhere | Pricing tier. |
| `groupRoles` | env group pair | — | Turns on Entra RBAC (`aadProfile`) with this cluster's admin group as Kubernetes cluster-admin, and adds the env readOnly group to the app registration. Its groups get nothing else. |
| `groupMembers` | `{ admin?, contributor?, readOnly? }` | — | Members of the cluster's own groups. Never linked to the env groups. |
| `nodeResourceGroup` | `Input<string>` | `<resource group>-nodes` | Resource group AKS puts the nodes in. |
| `dnsPrefix` | `Input<string>` | `<env>-<name>` | DNS prefix. |
| `namespaces` | `Record<string, NamespaceArgs['properties']>` | — | One AKS-managed namespace per key. |
| `attachToAcr` | `ResourceInputs` | — | Lets the kubelet identity pull from that registry. |
| `autoUpgradeProfile` | `ManagedClusterAutoUpgradeProfile` | `stable` / `NodeImage` | Upgrade channels. |
| `autoScalerProfile` | `ManagedClusterPropertiesAutoScalerProfile` | the package's tuning when node auto-provisioning is off | Given, it is passed as is. |
| `supportPlan`, `storageProfile` | | — | Passed to Azure as is. |
| `extensions.argoCd` | `ArgoCDExtensionArgs` | — | Installs the Argo CD extension with Entra sign-in through the cluster's app registration. Needs `groupRoles`. |

### Node pools (`Base` only)

| Input | Type | Default | What it does |
|---|---|---|---|
| `agentPoolProfiles` | `AgentPoolProfile[]` | required on `Base` | Node pools created with the cluster. `name`, `vnetSubnetID`, `enableEncryptionAtHost` and `osDiskSizeGB` are required on each. Later changes are ignored: add pools with `extraAgentPoolProfiles`. |
| `extraAgentPoolProfiles` | `AgentPoolProfile[]` | — | Pools added as separate resources. `retainOnDelete` keeps a pool when it is removed from the list. |
| pool `vmSize` | `string` | `Standard_D4ps_v6` | Node size. |
| pool `securityProfile` | | secure boot and vTPM on | Node security. |
| pool `availabilityZones` | `string[]` | `['1', '2', '3']` in prd, none elsewhere | Node zones. |

### Features

| Input | Type | Default | What it does |
|---|---|---|---|
| `features.enablePrivateCluster` | `boolean` | required | Private API server with the `system` private DNS zone. |
| `features.enablePrivateClusterPublicFQDN` | `boolean` | `true` | Public DNS name for the private API server. |
| `features.enableWorkloadIdentity` | `boolean` | `false` | OIDC issuer and workload identity. |
| `features.enableAzureKeyVault` | `boolean` | `false` | Key Vault CSI secrets provider with secret rotation; its identity joins the vault's `readOnly` group. |
| `features.enableAzurePolicy` | `boolean` | `true` in prd, `false` elsewhere | Azure Policy add-on. |
| `features.enableKeda` | `boolean` | `false` | KEDA. |
| `features.enableVerticalPodAutoscaler` | `boolean` | `false` | Vertical pod autoscaler. |
| `features.enableNodeAutoProvisioning` | `boolean` | see below | `true`: node auto-provisioning with AKS default pools. `false`: off. |
| `features.enableCostAnalysis` | `boolean` | `false` | Cost analysis add-on. Skipped with a warning on the `Free` tier. |

Left out, `enableNodeAutoProvisioning` turns node auto-provisioning on without default pools, unless a declared pool autoscales or a disk encryption set is used.

### Network

| Input | Type | Default | What it does |
|---|---|---|---|
| `network.networkPolicy` | `NetworkPolicy` | `'cilium'` | Network policy engine. |
| `network.networkDataplane` | `NetworkDataplane` | `'cilium'` | Dataplane. |
| `network.outboundType` | `OutboundType` | `'userDefinedRouting'` | Egress path. |
| `network.authorizedIPRanges` | `Input<string>[]` | `[]` | API server allow-list; ignored on a private cluster. |
| `network.virtualHostSubnetName` | `Input<string>` | — | Turns on virtual nodes (ACI connector) in that subnet. |
| `network.apiServerSubnetId`, `systemNodeSubnetId`, `workloadNodeSubnetId` | `Input<string>` | — | `Automatic` only, and required there. |
| `network.loadBalancerProfile`, other network fields | | — | Passed to the network profile as is. |

The network plugin is always Azure CNI in overlay mode with a Standard load balancer.

### Maintenance

| Input | Type | Default | What it does |
|---|---|---|---|
| `maintenance.default` (or `timeInWeek` / `notAllowedTime` at the top level) | | Sunday, hour slots 0 and 23 | The `default` maintenance configuration. |
| `maintenance.autoUpgrade` | `MaintenanceWindow & { configName? }` | weekly on Sunday, 4 hours from 00:00 UTC+08:00 | Cluster auto-upgrade window. |
| `maintenance.nodeOS` | `MaintenanceWindow & { configName? }` | the same as `autoUpgrade` | Node OS upgrade window. |

### Logs

| Input | Type | Default | What it does |
|---|---|---|---|
| `logWorkspace` | `ResourceInputs & { defenderEnabled? }` | — | The workspace's `id` feeds the monitoring add-on, Defender and the diagnostic setting. |
| `logWorkspace.defenderEnabled` | `boolean` | `true` in prd when `logWorkspace.id` is set | Defender for Containers. |

The diagnostic setting sends `kube-audit-admin`, `guard` and `cluster-autoscaler` unless `logCategories` replaces them.

## 📤 Outputs

What `getOutputs()` returns; every entry is also a public property.

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |
| `groups` | `GroupRoleOutputTypes` | the cluster's contributor and readOnly groups |
| `adminGroup` | `AsOutput<GroupRoleOutput>` | the cluster's admin group |
| `azAppIdentity` | `AppRegistration` outputs | the app registration the cluster signs in as |
| `systemIdentityId` | `Output<string>` | principal id of the cluster identity |
| `kubeletIdentity` | `IdentityOutputs` | read from Azure after the cluster exists |
| `keyVaultSecretProviderIdentity` | `IdentityOutputs` | with `features.enableAzureKeyVault` |
| `oidcIssuerUrl` | `Output<string>` | with `features.enableWorkloadIdentity`, and always on `Automatic` |
| `namespaces` | `Record<string, ResourceOutputs>` | one per `namespaces` key |
| `privateDnsZone` | `ResourceOutputs` | private cluster only |
| `privateIpAddress` | `Output<string \| undefined>` | private cluster only; the API server's private IP |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `azure-native:containerservice:ManagedCluster` | `Base` |
| `<name>` | `azure-native:resources:Resource` (`Microsoft.ContainerService/managedClusters`) | `Automatic` |
| `<name>-cluster-identity` | [UserAssignedIdentity](../azAd/UserAssignedIdentity.md) | `Automatic` |
| Groups `ROL <STACK> <NAME>-AKS CONTRIBUTOR` and `READONLY` | Entra groups, through [GroupRole](../azAd/GroupRole.md) | always |
| Group `ROL <STACK> <NAME>-AKS-ADMIN` | Entra group, through [AzRole](../azAd/AzRole.md) | always |
| `<name>-identity` | [AppRegistration](../azAd/AppRegistration.md) with service principal and client secret | always |
| `<name>-ssh` | [SshGenerator](../common/SshGenerator.md) | always |
| `<name>-disk-encryption-set` | [DiskEncryptionSet](../vm/DiskEncryptionSet.md) | `enableEncryption`, no `diskEncryptionSet`, and `features.enableNodeAutoProvisioning` is not `true` |
| `<name>-<pool name>` | `azure-native:containerservice:AgentPool` | one per `extraAgentPoolProfiles` entry |
| `<name>-ns-<namespace>` | `azure-native:containerservice:Namespace` | one per `namespaces` key |
| `default`, `aksManagedAutoUpgradeSchedule`, `aksManagedNodeOSUpgradeSchedule` | `azure-native:containerservice:MaintenanceConfiguration` | always |
| `<name>-diag` | diagnostic setting | `logWorkspace.id` or `logStorage.id` |
| `<name>-argocd` + federated credentials for `argocd-server`, `argocd-repo-server`, `argocd-application-controller` | AKS extension, `azuread:ApplicationFederatedIdentityCredential`, `managedidentity:FederatedIdentityCredential` | `extensions.argoCd` and `groupRoles` |
| Role assignments | [RoleAssignment](../azAd/RoleAssignment.md) | see the role map |

Settings it fixes on every cluster: local accounts off, Kubernetes RBAC on, run command off, Kubernetes dashboard and HTTP application routing off, image cleaner every 24 hours.

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| `sku.name` left out | `Base` | `Automatic` |
| `sku.tier` left out | `Free` (`Standard` on `Automatic`) | `Standard` |
| Azure Policy add-on | off | on |
| Defender for Containers with `logWorkspace.id` | off | on |
| Node pool zones left out | none | `['1', '2', '3']` |
| `features.enableCostAnalysis` left off | silent | **warns** — set `features.enableCostAnalysis` |

### `Automatic` clusters

An `Automatic` cluster throws at construction, naming the input, when:

- any of `network.apiServerSubnetId`, `systemNodeSubnetId`, `workloadNodeSubnetId` is missing, or `apiServerSubnetId` has no `/subnets/<name>` segment;
- `agentPoolProfiles` has a pool;
- `features.enableWorkloadIdentity`, `enableKeda`, `enableVerticalPodAutoscaler` or `enableNodeAutoProvisioning` is `false` (all four are always on);
- `enableResourceIdentity` is `true` (the cluster signs in with `<name>-cluster-identity`);
- `network.virtualHostSubnetName` is set;
- `autoUpgradeProfile` asks for a channel other than `stable` / `NodeImage`, or gives it as an Output;
- an `extraAgentPoolProfiles` pool autoscales, or gives `enableAutoScaling` as an Output;
- `enableEncryption` or `diskEncryptionSet` is set.

It is created as a generic resource on Azure API `2026-02-01`, the first with `hostedSystemProfile`. Entra RBAC is on even without `groupRoles`, but then no admin group is bound.

## 🔐 Security and access

- **Identity:**
  - `Base`: `enableResourceIdentity` gives a system-assigned identity; `defaultUAssignedId` alone gives that user-assigned identity. With both, only the system-assigned one is used (AKS takes one kind).
  - `Automatic`: always `<name>-cluster-identity`.
  - The cluster also signs in through its app registration `<name>-identity` (service principal and client secret).
- **Encryption:** `enableEncryption` puts the node disks on a customer-managed key: on `diskEncryptionSet` when given, otherwise on a new `<name>-disk-encryption-set`. `vaultInfo` is then required.
- **Secrets written to the vault** (when `vaultInfo` is set):
  - `<name>-ssh-publicKey`, `<name>-ssh-privateKey`, `<name>-ssh-password` — the node admin's SSH key pair and its 50-character password;
  - `<name>-identity-client-id`, `-client-secret`, `-principal-id`, `-principal-secret` — the app registration's credentials;
  - `<name>` — the random part of the node admin user name.

**Role map:**

| Group | Name | Member of | Roles (scope) | Members setting |
|---|---|---|---|---|
| admin | `ROL <STACK> <NAME>-AKS-ADMIN` | contributor | no Azure role; Kubernetes cluster-admin through `aadProfile.adminGroupObjectIDs`, only when `groupRoles` is given | `groupMembers.admin` |
| contributor | `ROL <STACK> <NAME>-AKS CONTRIBUTOR` | readOnly | `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Writer` (cluster) | `groupMembers.contributor` |
| readOnly | `ROL <STACK> <NAME>-AKS READONLY` | nothing | `Azure Kubernetes Service Cluster User Role`, `Azure Kubernetes Service RBAC Reader` (cluster) | `groupMembers.readOnly` |
| — | the system-assigned identity (`enableResourceIdentity`) | the env readOnly group, when `groupRoles` is given | `Contributor` (resource group and node resource group) | automatic |
| — | the Key Vault secrets-provider identity (`features.enableAzureKeyVault`) | the vault's `readOnly` group | none granted here | automatic |
| — | the app registration `<name>-identity` | nothing; the env readOnly group is assigned to its service principal when `groupRoles` is given | `Reader` (resource group) | automatic |
| — | `<name>-cluster-identity` (`Automatic`) | nothing | `Network Contributor` (the VNet of `network.apiServerSubnetId`) | automatic |
| — | the kubelet identity (`attachToAcr`) | nothing | `Container Registry Repository Reader` (that registry) | automatic |

A name that already contains `AKS` is not suffixed again: `my-aks` gives `ROL <STACK> MY-AKS CONTRIBUTOR`. The groups have no PIM settings.

## ⚠️ Gotchas and limits

- Removing `sku.name` from an existing prd cluster requests `Automatic`, and Azure cannot turn a `Base` cluster into `Automatic`: keep `sku.name: 'Base'` on every existing prd cluster.
- A `Base` cluster throws at construction when `agentPoolProfiles` is left out; pass an empty list for an existing cluster.
- Without `groupRoles` a `Base` cluster has no Entra RBAC, and local accounts are always off: plan how you will reach the API server.
- `extensions.argoCd` without `groupRoles` installs nothing, without a warning.
- `enableEncryption` together with `features.enableNodeAutoProvisioning: true` creates no disk encryption set, without a warning.
- The admin group's name uses a hyphen (`-AKS-ADMIN`), the other two a space (`-AKS CONTRIBUTOR`): the admin group keeps its older name.
- Some children are kept when the stack deletes them: the admin group's membership of the contributor group, the system identity's membership of the env readOnly group, the namespaces and the Argo CD extension.
- `network.extraPrivateDnsVnets` is accepted but not used.

## 🔗 Reference

- Source: `src/aks/AzKubernetes.ts`
- Related: [ContainerRegistry](ContainerRegistry.md) (`attachToAcr`), [DiskEncryptionSet](../vm/DiskEncryptionSet.md), [KeyVault](../vault/KeyVault.md), [GroupRole](../azAd/GroupRole.md), [AzRole](../azAd/AzRole.md), [AppRegistration](../azAd/AppRegistration.md), [AppResources](../AppResources.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
