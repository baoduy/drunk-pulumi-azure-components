import { rsRoleDefinitions } from '../../src/azAd/helpers/rsRoleDefinition';

// DRK-2806 §3 table and §3a: every entry of the shared role map, its exact lists and whether a resource group may
// grant it. "unchanged" rows carry today's lists. Every value is a literal from the spec.

const expected: Record<string, { readOnly: string[]; contributor: string[]; allowResourceGroupScope: boolean }> = {
  rsGroup: { readOnly: [], contributor: [], allowResourceGroupScope: true },
  aks: {
    readOnly: ['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Reader'],
    contributor: ['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Writer'],
    allowResourceGroupScope: false,
  },
  iotHub: {
    readOnly: ['IoT Hub Data Reader'],
    contributor: ['IoT Hub Data Contributor'],
    allowResourceGroupScope: true,
  },
  keyVault: {
    readOnly: ['Key Vault Crypto Service Encryption User'],
    contributor: ['Key Vault Secrets Officer', 'Key Vault Certificates Officer'],
    allowResourceGroupScope: false,
  },
  storage: {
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
    allowResourceGroupScope: true,
  },
  containerRegistry: {
    readOnly: ['Container Registry Repository Reader'],
    contributor: ['Container Registry Repository Writer'],
    allowResourceGroupScope: true,
  },
  appConfig: {
    readOnly: ['App Configuration Data Reader'],
    contributor: ['App Configuration Data Owner'],
    allowResourceGroupScope: true,
  },
  // DRK-2813 §3a: the Service Bus component grants these through its own groups.
  serviceBus: {
    readOnly: ['Reader'],
    contributor: ['Azure Service Bus Data Sender', 'Azure Service Bus Data Receiver'],
    allowResourceGroupScope: false,
  },
  signalR: {
    readOnly: ['SignalR REST API Reader'],
    contributor: ['SignalR REST API Owner'],
    allowResourceGroupScope: true,
  },
  redis: { readOnly: [], contributor: ['Redis Cache Contributor'], allowResourceGroupScope: true },
  virtualMachine: { readOnly: [], contributor: ['Virtual Machine User Login'], allowResourceGroupScope: true },
  logs: { readOnly: ['Log Analytics Reader'], contributor: [], allowResourceGroupScope: false },
  search: {
    readOnly: ['Search Index Data Reader'],
    contributor: ['Search Index Data Contributor'],
    allowResourceGroupScope: true,
  },
  apim: { readOnly: ['API Management Service Reader Role'], contributor: [], allowResourceGroupScope: true },
};

describe('rsRoleDefinitions — the least-privilege role map (DRK-2806)', () => {
  const defs = rsRoleDefinitions as unknown as Record<string, any>;

  test.each(Object.keys(expected))('the %s entry carries exactly the spec lists and scope flag', (key) => {
    const { readOnly, contributor, allowResourceGroupScope } = defs[key];

    expect([...readOnly].sort()).toEqual([...expected[key].readOnly].sort());
    expect([...contributor].sort()).toEqual([...expected[key].contributor].sort());
    expect(allowResourceGroupScope).toBe(expected[key].allowResourceGroupScope);
  });

  test.each(Object.keys(expected))('the %s getters carry the entry key and the scope flag', (key) => {
    const flag = expected[key].allowResourceGroupScope;

    expect(defs[key].entry).toBe(key);
    expect(defs[key].getReadOnly()).toEqual({
      entry: key,
      allowResourceGroupScope: flag,
      readOnly: defs[key].readOnly,
      contributor: [],
    });
    expect(defs[key].getContributor()).toEqual({
      entry: key,
      allowResourceGroupScope: flag,
      readOnly: defs[key].readOnly,
      contributor: defs[key].contributor,
    });
  });

  // @new — DRK-2813 §5
  describe('Scenario Outline: The Service Bus entry carries the new lists', () => {
    test.each([
      ['readOnly', ['Reader']],
      ['contributor', ['Azure Service Bus Data Sender', 'Azure Service Bus Data Receiver']],
    ])('its %s list is exactly %j', (tier, roles) => {
      expect([...defs.serviceBus[tier]].sort()).toEqual([...roles].sort());
    });
  });
});
