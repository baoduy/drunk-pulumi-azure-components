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

/**
 * `activation_rules.maximum_duration` values `@pulumi/azuread` 6.11.4 accepts: upstream terraform-provider-azuread
 * `internal/services/policies/group_role_management_policy_resource.go:204-209` at `e2a2ab1964df`.
 */
const PROVIDER_DURATIONS = [
  ...['PT30M', 'PT1H', 'PT1H30M', 'PT2H', 'PT2H30M', 'PT3H', 'PT3H30M', 'PT4H', 'PT4H30M', 'PT5H', 'PT5H30M', 'PT6H'],
  ...['PT6H30M', 'PT7H', 'PT7H30M', 'PT8H', 'PT8H30M', 'PT9H', 'PT9H30M', 'PT10H', 'PT10H30M', 'PT11H', 'PT11H30M'],
  ...['PT12H', 'PT12H30M', 'PT13H', 'PT13H30M', 'PT14H', 'PT14H30M', 'PT15H', 'PT15H30M', 'PT16H', 'PT16H30M', 'PT17H'],
  ...['PT17H30M', 'PT18H', 'PT18H30M', 'PT19H', 'PT19H30M', 'PT20H', 'PT20H30M', 'PT21H', 'PT21H30M', 'PT22H'],
  ...['PT22H30M', 'PT23H', 'PT23H30M', 'P1D'],
];

/** The value each whole hour 1..24 must emit; 24 hours is the provider's 1-day value. */
const EMITTED = [
  ...['PT1H', 'PT2H', 'PT3H', 'PT4H', 'PT5H', 'PT6H', 'PT7H', 'PT8H', 'PT9H', 'PT10H', 'PT11H', 'PT12H'],
  ...['PT13H', 'PT14H', 'PT15H', 'PT16H', 'PT17H', 'PT18H', 'PT19H', 'PT20H', 'PT21H', 'PT22H', 'PT23H', 'P1D'],
].map((duration, i) => ({ hours: i + 1, duration }));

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

  test.each(EMITTED)(
    '$hours hours emits $duration on both roles, a value the provider accepts',
    async ({ hours, duration }) => {
      const registered = await registrationsOf({
        enablePIM: true,
        pim: { members: { maxActivationHours: hours }, owners: { maxActivationHours: hours } },
      });
      const emitted = registered
        .filter((r) => r.type === PIM_POLICY)
        .map((r) => [r.props.roleId, r.props.activationRules.maximumDuration]);

      expect(emitted).toEqual([
        ['member', duration],
        ['owner', duration],
      ]);
      expect(PROVIDER_DURATIONS).toContain(duration);
    },
  );
});
