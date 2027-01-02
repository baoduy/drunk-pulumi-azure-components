import { withStack, restoreStack } from '../testUtils/pulumiMocks';

// DRK-3119 D3: every branch of the search service's managed identity and public network access.
// The Free SKU carries no managed identity, so neither identity flag turns one on there.

jest.setTimeout(30_000);

const SEARCH_TYPE = 'azure-native:search:Service';
const uid = { id: 'uid_id', clientId: 'c', principalId: 'p', resourceName: 'uid' };
const baseArgs = { rsGroup: { resourceGroupName: 'rg', location: 'eastus' }, sku: 'basic' };

async function deploy(args: Record<string, unknown>) {
  const { pulumi, AzSearch, captured } = withStack(
    'dev',
    (p) => ({ pulumi: p, AzSearch: require('../../src/services/AzSearch').AzSearch }),
    // PrivateEndpoint reads customDnsConfigs[].ipAddresses back off its own resource state.
    (a) =>
      a.type === 'azure-native:network:PrivateEndpoint' ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] } : {},
  );

  const service = new AzSearch('search-id', { ...baseArgs, ...args } as any);
  await pulumi.output(service.id).promise();
  await new Promise((resolve) => setTimeout(resolve, 50));

  return captured.find((c) => c.type === SEARCH_TYPE)!.inputs;
}

describe('AzSearch — managed identity and public network access (DRK-3119)', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  test.each([
    ['no identity flag', {}, undefined],
    ['enableResourceIdentity only', { enableResourceIdentity: true }, { type: 'SystemAssigned' }],
    [
      'defaultUAssignedId only',
      { defaultUAssignedId: uid },
      { type: 'UserAssigned', userAssignedIdentities: ['uid_id'] },
    ],
    [
      'both identity flags',
      { enableResourceIdentity: true, defaultUAssignedId: uid },
      { type: 'SystemAssigned, UserAssigned', userAssignedIdentities: ['uid_id'] },
    ],
    ['the Free SKU with both flags', { sku: 'free', enableResourceIdentity: true, defaultUAssignedId: uid }, undefined],
  ])('%s', async (_label, args, expected) => {
    const inputs = await deploy(args);
    expect(inputs.identity).toEqual(expected);
  });

  test.each([
    ['no network', {}, 'Enabled'],
    ['private link only', { network: { privateLink: { subnetInfo: { subnetId: 'sub' } } } }, 'Disabled'],
    [
      'private link with public access',
      { network: { privateLink: { subnetInfo: { subnetId: 'sub' } }, publicNetworkAccess: true } },
      'Enabled',
    ],
    ['public access without private link', { network: { publicNetworkAccess: true } }, 'Enabled'],
  ])('public network access with %s', async (_label, args, expected) => {
    const inputs = await deploy(args);
    expect(inputs.publicNetworkAccess).toBe(expected);
  });
});
