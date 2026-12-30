import { dropExitListenerHooks, quietStackHooks, settle, withStack } from '../testUtils/pulumiMocks';
import { groupOidState, ofType, roleAssignmentsOf } from '../testUtils/roleHarness';
import { rsGroup } from '../testUtils/vaultAccess';

/**
 * DRK-2815 Build tests: pins what the DRK-2813 acceptance tests leave open — the role assignments' resource names
 * (a rename replaces the live assignment), their principal type, and the groups' duplicate-name guard.
 */
async function deployOrders() {
  const { pulumi, bus, captured } = withStack(
    'sandbox',
    (p) => {
      const { ServiceBus } = require('../../src/services/ServiceBus');
      return {
        pulumi: p,
        bus: new ServiceBus('orders', { rsGroup, sku: { name: 'Standard' }, disableLocalAuth: true }),
      };
    },
    groupOidState,
  );
  await settle(pulumi, bus.id);
  return captured;
}

describe('ServiceBus — group role assignments (DRK-2815)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test('each grant is a Group assignment with a stable name per tier and role', async () => {
    const captured = await deployOrders();

    expect(
      roleAssignmentsOf(captured)
        .map(({ name, principalType }) => [name, principalType])
        .sort(),
    ).toEqual([
      ['orders-contributor-azure-service-bus-data-receiver', 'Group'],
      ['orders-contributor-azure-service-bus-data-sender', 'Group'],
      ['orders-readonly-reader', 'Group'],
    ]);
  });

  test('both groups refuse a duplicate display name', async () => {
    const captured = await deployOrders();
    const groups = ofType(captured, 'azuread:index/group:Group');

    expect(groups.map((g) => [g.inputs.displayName, g.inputs.preventDuplicateNames]).sort()).toEqual([
      ['ROL SANDBOX ORDERS-SB CONTRIBUTOR', true],
      ['ROL SANDBOX ORDERS-SB READONLY', true],
    ]);
  });
});
