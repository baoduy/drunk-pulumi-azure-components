import { dropExitListenerHooks, quietStackHooks, registrationOf, settle, withStack } from '../testUtils/pulumiMocks';

/**
 * DRK-3118: splitting the nested ternary out of the vault kept its public-access result — `Disabled` only for a
 * private-link vault that did not ask for public access, `Enabled` otherwise.
 */

const privateLink = { subnetInfo: { subnetId: 'pe-subnet' } };

async function vaultPublicNetworkAccess(network: object | undefined) {
  const { pulumi, KeyVault, captured } = withStack(
    'dev',
    (p) => ({ pulumi: p, KeyVault: require('../../src/vault/KeyVault').KeyVault }),
    // PrivateEndpoint reads customDnsConfigs[].ipAddresses back off its own resource state.
    (args) =>
      args.type === 'azure-native:network:PrivateEndpoint' ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] } : {},
  );
  const vault = new KeyVault('kv1', { rsGroup: { resourceGroupName: 'rg', location: 'eastus' }, network });
  await settle(pulumi, vault.id);
  return registrationOf(captured, 'azure-native:keyvault:Vault', 'kv1').properties.publicNetworkAccess;
}

describe('KeyVault public network access', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test.each([
    ['no network settings', undefined, 'Enabled'],
    ['public access asked for', { publicNetworkAccess: true }, 'Enabled'],
    ['a private link', { privateLink }, 'Disabled'],
    ['a private link and public access asked for', { privateLink, publicNetworkAccess: true }, 'Enabled'],
  ])('a vault with %s has public network access %s', async (_, network, expected) => {
    expect(await vaultPublicNetworkAccess(network)).toBe(expected);
  });
});
