import * as types from '../../types';

import { dictReduce } from '../../helpers/rsHelpers';

/**
 * A role list per tier. `allowResourceGroupScope: false` marks a map entry whose component grants it through its own
 * groups: `RsGroup` refuses it. `entry` is the map key, so that refusal can name it. A hand-built list carries neither.
 */
export type RsRoleDefinitionType = Record<types.GroupRoleTypes, string[]> & {
  allowResourceGroupScope?: boolean;
  entry?: string;
};

const rsRoles = {
  // No `Reader` at resource-group scope: its `*/read` would also let the env readOnly group query every
  // Log Analytics workspace in the group. Each component grants its own access (e.g. the Logs ReadOnly group).
  rsGroup: {
    allowResourceGroupScope: true,
    contributor: [],
    readOnly: [],
  },
  // Each list is assigned to its own group, so a list has to stand on its own: `Cluster User Role`
  // is repeated because without it a contributor cannot even run `az aks get-credentials`.
  // The `Azure Arc Kubernetes *` roles are deliberately absent - their data actions are scoped to
  // `Microsoft.Kubernetes/connectedClusters`, so they grant nothing on a managed AKS cluster.
  aks: {
    allowResourceGroupScope: false,
    readOnly: ['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Reader'],
    // Writer covers the core/apps/batch/networking objects AND secrets, but not CRDs or RBAC.
    contributor: ['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Writer'],
  },
  iotHub: {
    allowResourceGroupScope: true,
    readOnly: ['IoT Hub Data Reader'],
    contributor: ['IoT Hub Data Contributor'],
  },
  // `KeyVault` assigns these to its own groups at vault scope - never to a resource group.
  // ReadOnly must not list: every built-in that reads secrets or certs also carries `secrets/readMetadata`
  // (list), so secrets and certs (as `/secrets/<cert-name>`) are read through KeyVault's own get-only custom role.
  // Encryption User stays for the CMK identities (storage, databases, disk encryption sets): its `keys/read`
  // is get and list at once, so key names stay listable.
  keyVault: {
    allowResourceGroupScope: false,
    readOnly: ['Key Vault Crypto Service Encryption User'],
    // People, under PIM: manage and list secrets and certs, never keys - the identity running `pulumi up` owns the
    // keys. The `Contributor` group is also a member of `ReadOnly`.
    contributor: ['Key Vault Secrets Officer', 'Key Vault Certificates Officer'],
  },
  // Data roles only: no account management roles, and no "Privileged" file roles that bypass file permissions.
  storage: {
    allowResourceGroupScope: true,
    readOnly: [
      'Storage Blob Data Reader',
      'Storage Queue Data Reader',
      'Storage Table Data Reader',
      'Storage File Data SMB Share Reader',
    ],
    contributor: [
      'Storage Blob Data Contributor',
      'Storage Queue Data Contributor',
      'Storage Table Data Contributor',
      'Storage File Data SMB Share Contributor',
    ],
  },
  // Only the Repository roles: `AcrPull` and `AcrPush` grant the same repository access again.
  containerRegistry: {
    allowResourceGroupScope: true,
    readOnly: ['Container Registry Repository Reader'],
    contributor: ['Container Registry Repository Writer'],
  },
  appConfig: {
    allowResourceGroupScope: true,
    readOnly: ['App Configuration Data Reader'],
    contributor: ['App Configuration Data Owner'],
  },
  // `ServiceBus` grants these through its own per-namespace groups; message access is held under PIM.
  serviceBus: {
    allowResourceGroupScope: false,
    readOnly: ['Reader'],
    contributor: ['Azure Service Bus Data Sender', 'Azure Service Bus Data Receiver'],
  },
  // `SignalR App Server` is for the app, not people: `SignalR` grants it to its shared default identity.
  signalR: {
    allowResourceGroupScope: true,
    readOnly: ['SignalR REST API Reader'],
    contributor: ['SignalR REST API Owner'],
  },
  redis: {
    allowResourceGroupScope: true,
    readOnly: [],
    contributor: ['Redis Cache Contributor'],
  },
  // Sign-in as a non-admin user only; managing the VM itself is not this tier's job.
  virtualMachine: {
    allowResourceGroupScope: true,
    readOnly: [],
    contributor: ['Virtual Machine User Login'],
  },
  // `Logs` grants these to its own readOnly group, on the workspace and App Insights.
  logs: {
    allowResourceGroupScope: false,
    readOnly: ['Log Analytics Reader'],
    contributor: [],
  },
  search: {
    allowResourceGroupScope: true,
    readOnly: ['Search Index Data Reader'],
    contributor: ['Search Index Data Contributor'],
  },
  apim: {
    allowResourceGroupScope: true,
    readOnly: ['API Management Service Reader Role'],
    contributor: [],
  },
};

type RsRoleDefinitionWithMethods = RsRoleDefinitionType & {
  getReadOnly: () => RsRoleDefinitionType;
  getContributor: () => RsRoleDefinitionType;
};

export type RsRoleDefinitionObject = {
  [K in keyof typeof rsRoles]: RsRoleDefinitionWithMethods;
};

function getRsRoleDefinitions() {
  return dictReduce(rsRoles, (key, roles) => {
    // the getters keep the flag and the key, so `RsGroup` refuses an entry in every form it is given
    const meta = { allowResourceGroupScope: roles.allowResourceGroupScope, entry: key };
    return {
      ...roles,
      ...meta,
      getReadOnly: () => ({ ...meta, contributor: [], readOnly: roles.readOnly }),
      getContributor: () => ({ ...meta, contributor: roles.contributor, readOnly: roles.readOnly }),
    } as RsRoleDefinitionWithMethods;
  });
}

export const rsRoleDefinitions = getRsRoleDefinitions();
