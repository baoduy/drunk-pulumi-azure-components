import { quietStackHooks } from '../testUtils/pulumiMocks';
import { deploy } from '../sonarCleanup/harness';

/**
 * DRK-3120 (brief §6a D5): SignalR's public network access and network ACLs for each network setting. Pins the
 * branches the SonarCloud cleanup moved out of nested ternaries.
 */

const SIGNALR = 'azure-native:signalrservice:SignalR';
const PRIVATE_LINK = { subnetInfo: { subnetId: 'pe-subnet' } };
// PrivateEndpoint reads customDnsConfigs[].ipAddresses back off its own resource state.
const endpointState = ({ type }: { type: string }) =>
  type === 'azure-native:network:PrivateEndpoint' ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] } : {};

const PUBLIC_ACLS = {
  defaultAction: 'Allow',
  publicNetwork: { allow: ['ClientConnection', 'ServerConnection'], deny: ['RESTAPI'] },
};
const PRIVATE_LINK_ACLS = {
  defaultAction: 'Allow',
  publicNetwork: { allow: ['ClientConnection'], deny: ['ServerConnection', 'RESTAPI'] },
  privateEndpoints: [{ name: '', allow: ['ClientConnection', 'ServerConnection'], deny: ['RESTAPI'] }],
};

async function signalRInputs(args: object) {
  const { captured } = await deploy(
    '../../src/app/SignalR',
    'SignalR',
    'sr-net',
    { rsGroup: { resourceGroupName: 'rg', location: 'eastus' }, ...args },
    endpointState,
  );
  return captured.find((c) => c.type === SIGNALR)!.inputs;
}

describe('SignalR network access per network setting', () => {
  quietStackHooks();

  test.each([
    ['no network', undefined, 'Enabled', PUBLIC_ACLS],
    ['a private link', { privateLink: PRIVATE_LINK }, 'Disabled', PRIVATE_LINK_ACLS],
    [
      'a private link with public access on',
      { privateLink: PRIVATE_LINK, publicNetworkAccess: true },
      'Enabled',
      PRIVATE_LINK_ACLS,
    ],
    ['public access on only', { publicNetworkAccess: true }, 'Enabled', PUBLIC_ACLS],
  ])('Standard tier with %s gets its public access and network ACLs', async (_setting, network, access, acls) => {
    const inputs = await signalRInputs({ sku: { name: 'Standard_S1' }, network });

    expect(inputs.publicNetworkAccess).toBe(access);
    expect(inputs.networkACLs).toEqual(acls);
  });

  test('Free tier with a private link: public access "Disabled" and no network ACLs', async () => {
    const inputs = await signalRInputs({ sku: { name: 'Free_F1' }, network: { privateLink: PRIVATE_LINK } });

    expect(inputs.publicNetworkAccess).toBe('Disabled');
    expect(inputs.networkACLs).toBeUndefined();
  });

  test('disableAadAuth and disableLocalAuth together fail with the reason', async () => {
    await expect(
      signalRInputs({ sku: { name: 'Standard_S1' }, disableAadAuth: true, disableLocalAuth: true }),
    ).rejects.toThrow(
      "SignalR 'sr-net': disableAadAuth and disableLocalAuth cannot both be true - the service would have no way to authenticate.",
    );
  });
});
