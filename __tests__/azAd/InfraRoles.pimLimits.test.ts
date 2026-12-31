import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { deployRefused, expectRefusal, G, LINH, mdmArgs } from './infraRolesHarness';

/** DRK-2848 Build — an infra owner setting outside the limits names the owner role, before any group registers. */

describe('MDMRoles — PIM owner limits', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test('a component-wide owner activation of 0 hours stops the deploy, naming the first PIM group and the owner role', async () => {
    const { error, captured } = await deployRefused(
      'MDMRoles',
      mdmArgs({ enablePIM: true, approvers: [LINH], pim: { owners: { maxActivationHours: 0 } } }),
    );

    expectRefusal(error, G.engineer, 'owner');
    expect(captured.map((c) => c.type)).toEqual(['drunk:azure:MDMRoles']);
  });
});
