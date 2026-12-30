import { aksStackHooks, previewAks } from '../testUtils/pulumiMocks';
import { roleAssignmentsOf } from '../testUtils/roleHarness';

// DRK-2806 §5 "An unchanged entry keeps its role list", cluster row: the AKS lists stay as they are today.

describe('AzKubernetes — its own groups keep the AKS role lists (DRK-2806)', () => {
  aksStackHooks();
  let logSpy: jest.SpyInstance;
  beforeEach(() => (logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined)));
  afterEach(() => logSpy.mockRestore());

  test('Scenario Outline: An unchanged entry keeps its role list — the cluster readOnly group of "aks-sandbox"', async () => {
    const { captured } = await previewAks('sandbox', 'aks-sandbox', {
      rsGroup: { resourceGroupName: 'rg-sandbox', location: 'eastus' },
      sku: { name: 'Base' },
      features: { enablePrivateCluster: false },
      agentPoolProfiles: [
        { name: 'system', vnetSubnetID: 'subnet_id', enableEncryptionAtHost: false, osDiskSizeGB: 128 },
      ],
    });

    // The cluster grants its readOnly group through the assignments named `aks-sandbox-readonly-<role>`.
    const roles = roleAssignmentsOf(captured)
      .filter((a) => a.name.startsWith('aks-sandbox-readonly-'))
      .map((a) => a.roleName)
      .sort();
    expect(roles).toEqual(['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Reader']);
  });
});
