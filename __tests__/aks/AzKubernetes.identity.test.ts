import { aksClusterOf, aksStackHooks, previewAks } from '../testUtils/pulumiMocks';

/**
 * DRK-3118: the cluster identity moved out of createCluster into its own method with the same results. AKS has
 * no "SystemAssigned, UserAssigned" type, so with both asked for the system identity wins.
 */

jest.setTimeout(30000);

const NODE_SUBNET_ID =
  '/subscriptions/sub/resourceGroups/rg-net/providers/Microsoft.Network/virtualNetworks/vnet-dev-hub/subnets/snet-aks-nodes';
const uid = {
  id: 'uid_id',
  clientId: 'uid_client',
  principalId: 'uid_principal',
  resourceName: 'uid',
  resourceGroupName: 'rg-aks',
};

const pools = [{ name: 'system', vnetSubnetID: NODE_SUBNET_ID, enableEncryptionAtHost: true, osDiskSizeGB: 128 }];

aksStackHooks();

describe('The identity of a Base cluster', () => {
  test.each([
    ['only its own identity', { enableResourceIdentity: true }, { type: 'SystemAssigned' }],
    [
      'only the shared identity',
      { defaultUAssignedId: uid },
      { type: 'UserAssigned', userAssignedIdentities: ['uid_id'] },
    ],
    ['both identities', { enableResourceIdentity: true, defaultUAssignedId: uid }, { type: 'SystemAssigned' }],
  ])('a cluster with %s gets the matching identity', async (_, identityArgs, expected) => {
    const { captured } = await previewAks('dev', 'aks-payments', {
      rsGroup: { resourceGroupName: 'rg-aks', location: 'southeastasia' },
      sku: { name: 'Base' },
      features: { enablePrivateCluster: false },
      agentPoolProfiles: [
        { name: 'system', vnetSubnetID: NODE_SUBNET_ID, enableEncryptionAtHost: true, osDiskSizeGB: 128 },
      ],
      ...identityArgs,
    });

    expect(aksClusterOf(captured).inputs.identity).toEqual(expected);
  });
});
