import { quietStackHooks } from '../testUtils/pulumiMocks';
import { deploy } from '../sonarCleanup/harness';

/**
 * DRK-3120 (brief §6a D5): AppConfig's public network access per network setting, the branch the SonarCloud
 * cleanup turned from a nested ternary into one condition.
 */

// PrivateEndpoint reads customDnsConfigs[].ipAddresses back off its own resource state.
const endpointState = ({ type }: { type: string }) =>
  type === 'azure-native:network:PrivateEndpoint' ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] } : {};
const PRIVATE_LINK = { subnetInfo: { subnetId: 'pe-subnet' } };

describe('AppConfig public network access per network setting', () => {
  quietStackHooks();

  test.each([
    ['no network', undefined, 'Enabled'],
    ['a private link', { privateLink: PRIVATE_LINK }, 'Disabled'],
    ['a private link with public access on', { privateLink: PRIVATE_LINK, publicNetworkAccess: true }, 'Enabled'],
  ])('with %s the store gets public access "%s"', async (_setting, network, expected) => {
    const { captured } = await deploy(
      '../../src/app/AppConfig',
      'AppConfig',
      'ac-net',
      { rsGroup: { resourceGroupName: 'rg', location: 'eastus' }, network },
      endpointState,
    );
    const store = captured.find((c) => c.type === 'azure-native:appconfiguration:ConfigurationStore')!;

    expect(store.inputs.publicNetworkAccess).toBe(expected);
  });
});
