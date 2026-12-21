import * as types from '../../types';

import { dictReduce } from '../../helpers/rsHelpers';

export type RsRoleDefinitionType = Record<types.GroupRoleTypes, string[]>;

const rsRoles = {
  // No `Reader` at resource-group scope: its `*/read` would also let the env readOnly group query every
  // Log Analytics workspace in the group. Each component grants its own access (e.g. the Logs ReadOnly group).
  rsGroup: {
    contributor: [],
    readOnly: [],
  },
  // Each list is assigned to its own group, so a list has to stand on its own: `Cluster User Role`
  // is repeated because without it a contributor cannot even run `az aks get-credentials`.
  // The `Azure Arc Kubernetes *` roles are deliberately absent - their data actions are scoped to
  // `Microsoft.Kubernetes/connectedClusters`, so they grant nothing on a managed AKS cluster.
  aks: {
    readOnly: ['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Reader'],
    // Writer covers the core/apps/batch/networking objects AND secrets, but not CRDs or RBAC.
    contributor: ['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Writer'],
  },
  iotHub: {
    readOnly: ['IoT Hub Data Reader'],
    contributor: ['IoT Hub Data Contributor'],
  },
  // `KeyVault` assigns these to its own groups at vault scope - do not add them to a resource group.
  // ReadOnly reads keys, certs and secrets by URL. `Key Vault Reader` is left out because it only lists metadata.
  // Built-in roles still let a reader list secret/cert/key names: Azure has no separate list action for keys
  // and certs, and listing secrets is only blockable with a custom role.
  keyVault: {
    readOnly: [
      'Key Vault Crypto Service Encryption User',
      'Key Vault Crypto Service Release User',
      'Key Vault Secrets User',
      'Key Vault Crypto User',
      'Key Vault Certificate User',
    ],
    // Officers manage and list keys, certs and secrets. The `Contributor` group is also a member of `ReadOnly`.
    contributor: ['Key Vault Certificates Officer', 'Key Vault Crypto Officer', 'Key Vault Secrets Officer'],
  },
  storage: {
    readOnly: [
      'Storage Blob Data Reader',
      'Storage File Data SMB Share Reader',
      'Storage Queue Data Reader',
      'Storage Table Data Reader',
    ],
    contributor: [
      'Storage Account Backup Contributor',
      'Storage Account Contributor',
      'Storage Blob Data Contributor',
      'Storage File Data Privileged Reader',
      'Storage File Data SMB Share Contributor',
      'Storage File Data SMB Share Elevated Contributor',
      'Storage Queue Data Contributor',
      'Storage Queue Data Message Processor',
      'Storage Queue Data Message Sender',
      'Storage Table Data Contributor',
    ],
  },
  containerRegistry: {
    readOnly: ['Container Registry Repository Reader', 'AcrPull'],
    contributor: [
      'Container Registry Repository Writer',
      'AcrPush',
      'Container Registry Repository Contributor',
      'Container Registry Data Importer and Data Reader',
    ],
  },
  appConfig: {
    readOnly: ['App Configuration Data Reader'],
    contributor: ['App Configuration Data Owner'],
  },
  serviceBus: {
    readOnly: ['Azure Service Bus Data Receiver'],
    contributor: ['Azure Service Bus Data Sender'],
  },
  signalR: {
    readOnly: ['SignalR REST API Reader'],
    contributor: ['SignalR App Server'],
  },
  redis: {
    readOnly: [],
    contributor: ['Redis Cache Contributor'],
  },
  virtualMachine: {
    readOnly: ['Virtual Machine User Login', 'Virtual Machine Local User Login'],
    contributor: ['Virtual Machine Contributor'],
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
  // return Object.entries(rsRoles).reduce((acc, [key, roles]) => {
  //   acc[key as keyof typeof rsRoles] = {
  //     ...roles,
  //     getReadOnly: () => ({
  //       contributor: [],
  //       readOnly: roles.readOnly,
  //     }),
  //     getContributor: () => ({
  //       contributor: roles.contributor,
  //       readOnly: roles.readOnly,
  //     }),
  //   };
  //   return acc;
  // }, {} as RsRoleDefinitionObject);
  return dictReduce(
    rsRoles,
    (key, roles) =>
      ({
        ...roles,
        getReadOnly: () => ({
          contributor: [],
          readOnly: roles.readOnly,
        }),
        getContributor: () => ({
          contributor: roles.contributor,
          readOnly: roles.readOnly,
        }),
      }) as RsRoleDefinitionWithMethods,
  );
}

export const rsRoleDefinitions = getRsRoleDefinitions();
