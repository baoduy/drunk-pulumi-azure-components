import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { captureResourceParents } from '../testUtils/pulumiParentSpy';
import { deployWith, GROUP, LINH, MINH, PIM_ELIGIBILITY, PIM_POLICY } from './infraRolesHarness';

/**
 * DRK-2848 Build — `AzRole` PIM resource options the spec scenarios do not reach (brief R7): an eligible assignment
 * keeps the end date it got when first created, so a redeploy never moves it.
 */

/** Deploys `AzRole` "Ops" with `args` and returns every registration with its resource options. */
async function registrationsOf(args: object) {
  let spy!: ReturnType<typeof captureResourceParents>;
  await deployWith((azAd) => {
    spy = captureResourceParents();
    return new azAd.AzRole('Ops', args);
  });
  spy.restore();
  return spy.captured;
}

describe('AzRole — PIM resource options', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test('every eligibility schedule ignores expirationDate drift and waits for its own role policy', async () => {
    const registered = await registrationsOf({
      enablePIM: true,
      eligibleMembers: [MINH],
      eligibleOwners: [LINH],
      pim: { owners: { allowPermanentEligible: true } },
    });
    const policies = registered.filter((r) => r.type === PIM_POLICY);
    const schedules = registered.filter((r) => r.type === PIM_ELIGIBILITY);
    const group = registered.find((r) => r.type === GROUP)!;

    // both policies sit under the AzRole and go with its group
    expect(policies.map((p) => [p.props.roleId, p.parent === group.parent, p.opts.deletedWith === group.res])).toEqual([
      ['member', true, true],
      ['owner', true, true],
    ]);

    expect(schedules.map((s) => [s.props.principalId, s.props.assignmentType])).toEqual([
      [MINH, 'member'],
      [LINH, 'owner'],
    ]);
    schedules.forEach((s) => {
      const policy = policies.find((p) => p.props.roleId === s.props.assignmentType)!;
      expect(s.opts.ignoreChanges).toEqual(['expirationDate']);
      const dependsOn = s.opts.dependsOn as unknown[];
      expect(dependsOn).toHaveLength(1);
      expect(dependsOn[0]).toBe(policy.res);
    });
  });

  test('a role that allows permanent active assignments sets no active expiry', async () => {
    const registered = await registrationsOf({ enablePIM: true, pim: { members: { allowPermanentActive: true } } });
    const rulesOf = (role: string) =>
      registered.find((r) => r.type === PIM_POLICY && r.props.roleId === role)!.props.activeAssignmentRules;

    expect(rulesOf('member')).toEqual({
      expirationRequired: false,
      expireAfter: undefined,
      requireMultifactorAuthentication: true,
      requireJustification: true,
    });
    expect(rulesOf('owner')).toEqual(expect.objectContaining({ expirationRequired: true, expireAfter: 'P180D' }));
  });
});
