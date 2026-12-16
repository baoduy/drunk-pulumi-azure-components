import * as types from '../../types';

import { dictReduce } from '../../helpers/rsHelpers';

export type RsRoleDefinitionType = Record<types.GroupRoleTypes, string[]>;

const rsRoles = {
  rsGroup: {
    admin: [],
    contributor: [],
    readOnly: ['Reader'],
  },
  // Each list is assigned to its own group, so a list has to stand on its own: `Cluster User Role`
  // is repeated because without it a contributor cannot even run `az aks get-credentials`.
  // The `Azure Arc Kubernetes *` roles are deliberately absent - their data actions are scoped to
  // `Microsoft.Kubernetes/connectedClusters`, so they grant nothing on a managed AKS cluster.
  aks: {
    readOnly: ['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Reader'],
    // Writer covers the core/apps/batch/networking objects AND secrets, but not CRDs or RBAC.
    contributor: ['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Writer'],
    admin: [],
  },
  iotHub: {
    readOnly: ['IoT Hub Data Reader'],
    contributor: ['IoT Hub Data Contributor'],
    admin: [],
  },
  keyVault: {
    readOnly: [
      'Key Vault Crypto Service Encryption User',
      'Key Vault Crypto Service Release User',
      'Key Vault Secrets User',
      'Key Vault Crypto User',
      'Key Vault Certificate User',
      'Key Vault Reader',
    ],
    contributor: ['Key Vault Certificates Officer', 'Key Vault Crypto Officer', 'Key Vault Secrets Officer'],
    admin: [],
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
    admin: [
      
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
    admin: ['AcrDelete'],
  },
  appConfig: {
    readOnly: ['App Configuration Data Reader'],
    contributor: ['App Configuration Data Owner'],
    admin: [],
  },
  serviceBus: {
    readOnly: ['Azure Service Bus Data Receiver'],
    contributor: ['Azure Service Bus Data Sender'],
    admin: [],
  },
  signalR: {
    readOnly: ['SignalR REST API Reader'],
    contributor: ['SignalR App Server'],
    admin: [],
  },
  redis: {
    readOnly: [],
    contributor: ['Redis Cache Contributor'],
    admin: [],
  },
  virtualMachine: {
    readOnly: ['Virtual Machine User Login', 'Virtual Machine Local User Login'],
    contributor: ['Virtual Machine Contributor'],
    admin: [],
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
  //       admin: [],
  //       contributor: [],
  //       readOnly: roles.readOnly,
  //     }),
  //     getContributor: () => ({
  //       admin: [],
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
          admin: [],
          contributor: [],
          readOnly: roles.readOnly,
        }),
        getContributor: () => ({
          admin: [],
          contributor: roles.contributor,
          readOnly: roles.readOnly,
        }),
      }) as RsRoleDefinitionWithMethods,
  );
}

export const rsRoleDefinitions = getRsRoleDefinitions();
