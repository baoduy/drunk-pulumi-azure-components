import { quietStackHooks, settle, withStack } from '../testUtils/pulumiMocks';
import { drain, roleAssignmentsOf } from '../testUtils/roleHarness';

// DRK-2806 §3 "Other components": SignalR grants `SignalR App Server` to the shared default identity it is given,
// on that SignalR resource only. With no default identity, nobody gets it.

const uidSandbox = {
  id: 'uid-sandbox_id',
  clientId: 'uid-sandbox_client',
  principalId: 'uid-sandbox_principal',
  resourceName: 'uid-sandbox',
  resourceGroupName: 'rg-sandbox',
};

async function deploySignalR(extra: Record<string, unknown>) {
  const { pulumi, SignalR, captured } = withStack('sandbox', (p) => ({
    pulumi: p,
    SignalR: require('../../src/app/SignalR').SignalR,
  }));
  const sr = new SignalR('sr-sandbox', {
    rsGroup: { resourceGroupName: 'rg-sandbox', location: 'eastus' },
    sku: { name: 'Standard_S1' },
    ...extra,
  });
  await settle(pulumi, sr.id);
  await drain();
  return roleAssignmentsOf(captured).filter((a) => a.roleName === 'SignalR App Server');
}

describe('SignalR — App Server for its default identity (DRK-2806)', () => {
  quietStackHooks();

  test('Scenario: SignalR grants App Server to its default identity — "uid-sandbox" holds it on "sr-sandbox" only', async () => {
    const grants = await deploySignalR({ defaultUAssignedId: uidSandbox });

    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({
      roleName: 'SignalR App Server',
      principalId: 'uid-sandbox_principal',
      principalType: 'ServicePrincipal',
      scope: 'sr-sandbox_id',
    });
  });

  test('Scenario: SignalR without a default identity grants App Server to nobody', async () => {
    expect(await deploySignalR({})).toEqual([]);
  });

  // D5: a caller's own `identity` is not the shared default identity, so it gets nothing (spec §3b).
  test('a caller-supplied identity with no default identity gets no App Server grant', async () => {
    expect(await deploySignalR({ identity: { type: 'SystemAssigned' }, enableResourceIdentity: true })).toEqual([]);
  });
});
