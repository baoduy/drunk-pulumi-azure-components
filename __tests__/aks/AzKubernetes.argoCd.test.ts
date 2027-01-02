import { aksStackHooks, previewAks } from '../testUtils/pulumiMocks';

/**
 * DRK-3118: the ArgoCD federated identity credentials are still created one per service account, in the same
 * order, after their `.map` loops became `forEach`.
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

aksStackHooks();

describe('An AKS cluster with ArgoCD', () => {
  test('gets one federated credential per ArgoCD service account, on the app for the server and the identity for the rest', async () => {
    const { captured } = await previewAks('dev', 'aks-payments', {
      rsGroup: { resourceGroupName: 'rg-aks', location: 'southeastasia' },
      sku: { name: 'Base' },
      features: { enablePrivateCluster: false, enableWorkloadIdentity: true },
      agentPoolProfiles: [
        { name: 'system', vnetSubnetID: NODE_SUBNET_ID, enableEncryptionAtHost: true, osDiskSizeGB: 128 },
      ],
      groupRoles: {
        contributor: { objectId: 'contrib_object_id', displayName: 'contributors' },
        readOnly: { objectId: 'read_object_id', displayName: 'readers' },
      },
      extensions: { argoCd: { argoCdDomain: 'argocd.contoso.com', defaultUAssignedId: uid, permission: {} } },
    });

    const appCredentials = captured.filter(
      (c) => c.type === 'azuread:index/applicationFederatedIdentityCredential:ApplicationFederatedIdentityCredential',
    );
    expect(appCredentials.map((c) => [c.name, c.inputs.subject])).toEqual([
      ['aks-payments-federated-argocd-server', 'system:serviceaccount:argocd:argocd-server'],
    ]);

    const identityCredentials = captured.filter(
      (c) => c.type === 'azure-native:managedidentity:FederatedIdentityCredential',
    );
    expect(
      identityCredentials.map((c) => [c.name, c.inputs.federatedIdentityCredentialResourceName, c.inputs.resourceName]),
    ).toEqual([
      ['aks-payments-federated-argocd-repo-server', 'argocd-repo-server', 'uid'],
      ['aks-payments-federated-argocd-application-controller', 'argocd-application-controller', 'uid'],
    ]);
  });
});
