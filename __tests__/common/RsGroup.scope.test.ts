import {
  deployRsGroup,
  ENV_CONTRIBUTOR_OID,
  ENV_READONLY_OID,
  ofType,
  roleAssignmentsOf,
  rolesGranted,
} from '../testUtils/roleHarness';

// DRK-2806 §3, §3a, §5: what a resource group grants the env groups from each entry of the shared role map,
// and which entries it refuses at resource-group scope. Every expected role name is a literal from the spec.

const RG_SCOPE = 'rg-sandbox_id';
const envOid = { readOnly: ENV_READONLY_OID, contributor: ENV_CONTRIBUTOR_OID } as const;
type Tier = keyof typeof envOid;
const listOf = (tier: Tier) => (tier === 'readOnly' ? 'getReadOnly' : 'getContributor');

describe('RsGroup — least-privilege role map at resource-group scope (DRK-2806)', () => {
  let logSpy: jest.SpyInstance;
  beforeEach(() => (logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined)));
  afterEach(() => logSpy.mockRestore());

  describe('Scenario Outline: A resource group grants the new role list of an entry', () => {
    test.each<[string, string, Tier, string[]]>([
      [
        'storage',
        'storage',
        'contributor',
        [
          'Storage Blob Data Contributor',
          'Storage Queue Data Contributor',
          'Storage Table Data Contributor',
          'Storage File Data SMB Share Contributor',
        ],
      ],
      ['Container Registry', 'containerRegistry', 'readOnly', ['Container Registry Repository Reader']],
      ['Container Registry', 'containerRegistry', 'contributor', ['Container Registry Repository Writer']],
      ['SignalR', 'signalR', 'contributor', ['SignalR REST API Owner']],
      ['virtual machine', 'virtualMachine', 'readOnly', []],
      ['virtual machine', 'virtualMachine', 'contributor', ['Virtual Machine User Login']],
      ['Search', 'search', 'readOnly', ['Search Index Data Reader']],
      ['Search', 'search', 'contributor', ['Search Index Data Contributor']],
      ['APIM', 'apim', 'readOnly', ['API Management Service Reader Role']],
      ['APIM', 'apim', 'contributor', []],
    ])(
      'the %s entry (%s), %s list: that env group gets exactly %j on "rg-sandbox"',
      async (_label, key, tier, roles) => {
        const { error, captured } = await deployRsGroup((defs) => [defs[key][listOf(tier)]()]);

        expect(error).toBeUndefined();
        expect(rolesGranted(captured, envOid[tier], RG_SCOPE)).toEqual([...roles].sort());
      },
    );
  });

  describe('Scenario Outline: An entry with its own groups is refused at resource-group scope', () => {
    test.each([
      ['AKS', 'aks'],
      ['Key Vault', 'keyVault'],
      ['Logs', 'logs'],
      ['Service Bus', 'serviceBus'],
    ])('the %s readOnly list fails the preview, naming %s, before any child resource', async (_label, key) => {
      const { error, captured } = await deployRsGroup((defs) => [defs[key].getReadOnly()]);

      expect(error).toBeInstanceOf(Error);
      expect(error!.message).toMatch(new RegExp(`\\b${key}\\b`));
      expect(error!.message).toMatch(/through its own groups/);
      expect(ofType(captured, 'azure-native:resources:ResourceGroup')).toHaveLength(0);
      expect(roleAssignmentsOf(captured)).toHaveLength(0);
    });

    // D3: the flag travels with the entry object and with both getters.
    test.each([
      ['aks', 'entry'],
      ['aks', 'getReadOnly'],
      ['aks', 'getContributor'],
      ['keyVault', 'entry'],
      ['keyVault', 'getReadOnly'],
      ['keyVault', 'getContributor'],
      ['logs', 'entry'],
      ['logs', 'getReadOnly'],
      ['logs', 'getContributor'],
      ['serviceBus', 'entry'],
      ['serviceBus', 'getReadOnly'],
      ['serviceBus', 'getContributor'],
    ])('the %s entry given as %s is refused', async (key, form) => {
      const { error } = await deployRsGroup((defs) => [form === 'entry' ? defs[key] : defs[key][form]()]);

      expect(error?.message).toMatch(new RegExp(`\\b${key}\\b`));
      expect(error?.message).toMatch(/through its own groups/);
    });

    // D4: one refused entry in the list refuses the whole list, before anything registers.
    test('a list mixing an allowed and a refused entry is refused and registers nothing', async () => {
      const { error, captured } = await deployRsGroup((defs) => [defs.storage.getReadOnly(), defs.aks.getReadOnly()]);

      expect(error?.message).toMatch(/\baks\b/);
      expect(ofType(captured, 'azure-native:resources:ResourceGroup')).toHaveLength(0);
      expect(roleAssignmentsOf(captured)).toHaveLength(0);
    });
  });

  // D1: the map's 14 keys; only aks, keyVault, logs and serviceBus (DRK-2813) are refused.
  describe('Every map entry states whether a resource group may grant it', () => {
    test('the role map has exactly the 14 entries of the spec', async () => {
      const { rsRoleDefinitions } = require('../../src/azAd/helpers/rsRoleDefinition');

      expect(Object.keys(rsRoleDefinitions).sort()).toEqual(
        [
          'rsGroup',
          'aks',
          'iotHub',
          'keyVault',
          'storage',
          'containerRegistry',
          'appConfig',
          'serviceBus',
          'signalR',
          'redis',
          'virtualMachine',
          'logs',
          'search',
          'apim',
        ].sort(),
      );
    });

    test.each([
      'rsGroup',
      'iotHub',
      'storage',
      'containerRegistry',
      'appConfig',
      'signalR',
      'redis',
      'virtualMachine',
      'search',
      'apim',
    ])('the %s entry is accepted at resource-group scope', async (key) => {
      const { error, captured } = await deployRsGroup((defs) => [defs[key].getContributor()]);

      expect(error).toBeUndefined();
      expect(ofType(captured, 'azure-native:resources:ResourceGroup')).toHaveLength(1);
    });
  });

  // @new — DRK-2813 §5; replaces DRK-2806's "Service Bus is still accepted at resource-group scope in this stage".
  describe('Scenario: The Service Bus entry is refused at resource-group scope', () => {
    test('the Service Bus readOnly list fails the preview with an error that names Service Bus', async () => {
      const { error, captured } = await deployRsGroup((defs) => [defs.serviceBus.getReadOnly()]);

      expect(error).toBeInstanceOf(Error);
      expect(error!.message).toMatch(/\bserviceBus\b/);
      expect(error!.message).toMatch(/its component grants it through its own groups/);
      expect(roleAssignmentsOf(captured)).toHaveLength(0);
    });

    // D5: only map entries carry the flag, so a caller's own Service Bus list is granted as given.
    test('a hand-built list with the old Service Bus readOnly role is granted as given', async () => {
      const { error, captured } = await deployRsGroup(() => [
        { readOnly: ['Azure Service Bus Data Receiver'], contributor: [] },
      ]);

      expect(error).toBeUndefined();
      expect(rolesGranted(captured, ENV_READONLY_OID, RG_SCOPE)).toEqual(['Azure Service Bus Data Receiver']);
    });
  });

  describe('Scenario Outline: An unchanged entry keeps its role list (resource-group rows)', () => {
    test.each<[string, string, Tier, string[]]>([
      ['IoT Hub', 'iotHub', 'readOnly', ['IoT Hub Data Reader']],
      ['App Configuration', 'appConfig', 'contributor', ['App Configuration Data Owner']],
      ['Redis', 'redis', 'contributor', ['Redis Cache Contributor']],
    ])('the %s entry (%s), %s list: that env group gets exactly %j', async (_label, key, tier, roles) => {
      const { error, captured } = await deployRsGroup((defs) => [defs[key][listOf(tier)]()]);

      expect(error).toBeUndefined();
      expect(rolesGranted(captured, envOid[tier], RG_SCOPE)).toEqual(roles);
    });
  });

  describe('Scenario: A resource group given no list grants nothing', () => {
    // D2: undefined and an empty list grant nothing.
    test.each([
      ['no list', undefined],
      ['an empty list', () => []],
    ])('%s: no role is granted on "rg-sandbox"', async (_label, list) => {
      const { error, captured } = await deployRsGroup(list);

      expect(error).toBeUndefined();
      expect(ofType(captured, 'azure-native:resources:ResourceGroup')).toHaveLength(1);
      expect(roleAssignmentsOf(captured)).toHaveLength(0);
    });

    // D2 / R1: only map entries carry the flag, so a caller's own list is granted as given (spec §4).
    test('a hand-built list is granted as given, even with roles of a refused entry', async () => {
      const { error, captured } = await deployRsGroup(() => [
        { readOnly: ['Log Analytics Reader'], contributor: ['Azure Kubernetes Service RBAC Writer'] },
      ]);

      expect(error).toBeUndefined();
      expect(rolesGranted(captured, ENV_READONLY_OID, RG_SCOPE)).toEqual(['Log Analytics Reader']);
      expect(rolesGranted(captured, ENV_CONTRIBUTOR_OID, RG_SCOPE)).toEqual(['Azure Kubernetes Service RBAC Writer']);
    });
  });
});
