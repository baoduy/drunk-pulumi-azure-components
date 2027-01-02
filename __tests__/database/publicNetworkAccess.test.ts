import { restoreStack, settle, withStack } from '../testUtils/pulumiMocks';
import { generalPurposeArgs } from '../testUtils/flexibleServer';

// DRK-3119 D3: every branch of the servers' public network access. Only a private link without
// `publicNetworkAccess: true` disables it; every other combination keeps it enabled.

jest.setTimeout(30000);

// PrivateEndpoint reads customDnsConfigs[].ipAddresses back off its own resource state.
const privateEndpointState = (a: { type: string }) =>
  a.type === 'azure-native:network:PrivateEndpoint' ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] } : {};

const servers = [
  { kind: 'Postgres', type: 'azure-native:dbforpostgresql:Server', args: generalPurposeArgs, nested: true },
  { kind: 'MySql', type: 'azure-native:dbformysql:Server', args: generalPurposeArgs, nested: true },
  {
    kind: 'AzSql',
    type: 'azure-native:sql:Server',
    args: { rsGroup: { resourceGroupName: 'rg', location: 'eastus' }, vulnerabilityAssessment: { enabled: false } },
    nested: false,
  },
];

const privateLink = { subnetInfo: { subnetId: 'snet' } };

describe.each(servers)('$kind — public network access (DRK-3119)', ({ kind, type, args, nested }) => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  test.each([
    ['no network', undefined, 'Enabled'],
    ['a private link only', { privateLink }, 'Disabled'],
    ['a private link with public access', { privateLink, publicNetworkAccess: true }, 'Enabled'],
    ['public access without a private link', { publicNetworkAccess: true }, 'Enabled'],
  ])('%s gives %s', async (_label, network, expected) => {
    const { pulumi, Component, captured } = withStack(
      'dev',
      (p) => ({ pulumi: p, Component: require(`../../src/database/${kind}`)[kind] }),
      privateEndpointState,
    );
    const server = new Component(`pna-${kind.toLowerCase()}`, { ...args, network } as any);
    await settle(pulumi, server.id);

    const inputs = captured.find((c) => c.type === type)!.inputs;
    expect(nested ? inputs.network.publicNetworkAccess : inputs.publicNetworkAccess).toBe(expected);
  });
});
