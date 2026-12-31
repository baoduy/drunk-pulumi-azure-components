import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { ofType } from '../testUtils/roleHarness';
import {
  approverTypeOf,
  CI_RUNNER,
  DEFAULT_POLICY,
  deployRole,
  deployRoleRefused,
  eligibilitiesOf,
  expectRefusal,
  groupOf,
  LINH,
  membersOf,
  MINH,
  OPS,
  PIM_ELIGIBILITY,
  PIM_POLICY,
  pimPoliciesOf,
  pimPolicyOf,
  QUAN,
  SRE_LEADS,
} from './infraRolesHarness';

/**
 * DRK-2845 §5 — `AzRole`: the stack prefix can be turned off, the group can be role-assignable, and PIM gives the
 * member and the owner role a policy each, with their own settings, limits and eligible assignments.
 * Every deploy runs under stack "dev". Brief DRK-2847 rules R1–R7.
 */

describe('AzRole', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @existing
  test('Scenario: Group name keeps the stack prefix by default', async () => {
    const { captured } = await deployRole({});
    const { inputs, oid } = groupOf(captured, 'ROL DEV OPS');

    expect(inputs.assignableToRole).toBe(false);
    expect(pimPoliciesOf(captured, oid)).toEqual([]);
    expect(eligibilitiesOf(captured, oid)).toEqual([]);
  });

  // @new
  test('Scenario: Group name without the stack prefix', async () => {
    const { captured } = await deployRole({ disableStackPrefix: true });

    expect(ofType(captured, 'azuread:index/group:Group').map((c) => c.inputs.displayName)).toEqual(['ROL OPS']);
  });

  // @new
  test('Scenario: Role-assignable group', async () => {
    const { captured } = await deployRole({ assignableToRole: true });

    expect(groupOf(captured, OPS).inputs.assignableToRole).toBe(true);
  });

  // @new
  test('Scenario: PIM on with all defaults', async () => {
    const { captured } = await deployRole({ enablePIM: true });
    const { oid } = groupOf(captured, OPS);

    expect(pimPoliciesOf(captured, oid)).toHaveLength(2);
    (['member', 'owner'] as const).forEach((role) =>
      expect(pimPolicyOf(captured, oid, role)).toEqual({ groupId: oid, roleId: role, ...DEFAULT_POLICY }),
    );
  });

  // @new
  test('Scenario: Members and owners get separate settings', async () => {
    const { captured } = await deployRole({
      enablePIM: true,
      pim: { members: { maxActivationHours: 4 }, owners: { maxActivationHours: 1, requireTicketInfo: false } },
    });
    const { oid } = groupOf(captured, OPS);

    expect(pimPolicyOf(captured, oid, 'member').activationRules).toEqual(
      expect.objectContaining({ maximumDuration: 'PT4H', requireTicketInfo: true }),
    );
    expect(pimPolicyOf(captured, oid, 'owner').activationRules).toEqual(
      expect.objectContaining({ maximumDuration: 'PT1H', requireTicketInfo: false }),
    );
  });

  // @new
  test('Scenario: Activation without MFA', async () => {
    const { captured } = await deployRole({ enablePIM: true, pim: { members: { activationRequirement: 'None' } } });
    const { oid } = groupOf(captured, OPS);

    expect(pimPolicyOf(captured, oid, 'member').activationRules.requireMultifactorAuthentication).toBe(false);
    expect(pimPolicyOf(captured, oid, 'owner').activationRules.requireMultifactorAuthentication).toBe(true);
  });

  // @new
  test('Scenario: Activation requirement outside the allowed values', async () => {
    const { error, captured } = await deployRoleRefused({
      enablePIM: true,
      pim: { owners: { activationRequirement: 'Passkey' } },
    });

    expectRefusal(error, OPS, 'owner');
    expect(captured).toEqual([]);
  });

  // @new
  describe('Scenario Outline: Approvers of a role that requires approval', () => {
    test.each([
      { approver: 'Linh', objectId: LINH, kinds: {}, type: 'singleUser' },
      { approver: 'SRE Leads', objectId: SRE_LEADS, kinds: { [SRE_LEADS]: 'Group' }, type: 'groupMembers' },
    ])('$approver', async ({ objectId, kinds, type }) => {
      const { captured } = await deployRole(
        { enablePIM: true, pim: { members: { requireApproval: true, approvers: [objectId] } } },
        kinds,
      );
      const { activationRules } = pimPolicyOf(captured, groupOf(captured, OPS).oid, 'member');

      expect(activationRules.requireApproval).toBe(true);
      expect(activationRules.approvalStage).toEqual({ primaryApprovers: [{ objectId, type }] });
    });
  });

  // @new
  describe('Scenario Outline: Approval required with no approver', () => {
    test.each([{ role: 'member' as const }, { role: 'owner' as const }])('$role', async ({ role }) => {
      const { error, captured } = await deployRoleRefused({
        enablePIM: true,
        pim: { [`${role}s`]: { requireApproval: true } },
      });

      expectRefusal(error, OPS, role);
      expect(captured).toEqual([]);
    });
  });

  // @new
  describe('Scenario Outline: Maximum activation limits', () => {
    test.each([
      { hours: 1, maximumDuration: 'PT1H' },
      { hours: 24, maximumDuration: 'PT24H' },
    ])('$hours hours succeeds', async ({ hours, maximumDuration }) => {
      const { captured } = await deployRole({ enablePIM: true, pim: { owners: { maxActivationHours: hours } } });

      expect(pimPolicyOf(captured, groupOf(captured, OPS).oid, 'owner').activationRules.maximumDuration).toBe(
        maximumDuration,
      );
    });

    test.each([{ hours: 0 }, { hours: 25 }, { hours: 4.5 }])('$hours hours stops', async ({ hours }) => {
      const { error, captured } = await deployRoleRefused({
        enablePIM: true,
        pim: { owners: { maxActivationHours: hours } },
      });

      expectRefusal(error, OPS, 'owner');
      expect(captured).toEqual([]);
    });
  });

  // @new
  describe('Scenario Outline: Expiry limits', () => {
    test('eligible 15 days succeeds', async () => {
      const { captured } = await deployRole({ enablePIM: true, pim: { members: { eligibleExpiry: 'P15D' } } });

      expect(pimPolicyOf(captured, groupOf(captured, OPS).oid, 'member').eligibleAssignmentRules).toEqual({
        expirationRequired: true,
        expireAfter: 'P15D',
      });
    });

    test('active 365 days succeeds', async () => {
      const { captured } = await deployRole({ enablePIM: true, pim: { members: { activeExpiry: 'P365D' } } });

      expect(pimPolicyOf(captured, groupOf(captured, OPS).oid, 'member').activeAssignmentRules).toEqual(
        expect.objectContaining({ expirationRequired: true, expireAfter: 'P365D' }),
      );
    });

    test.each([
      { kind: 'eligible', setting: { eligibleExpiry: 'P60D' } },
      { kind: 'active', setting: { activeExpiry: 'P730D' } },
    ])('$kind $setting stops', async ({ setting }) => {
      const { error, captured } = await deployRoleRefused({ enablePIM: true, pim: { members: setting } });

      expectRefusal(error, OPS, 'member');
      expect(captured).toEqual([]);
    });
  });

  // @new
  describe('Scenario Outline: Eligible assignments follow the permanent setting', () => {
    // Given the date is 2027-01-15: only `Date` is faked, so Pulumi's timers and the drain keep running
    beforeEach(() =>
      jest.useFakeTimers({
        now: new Date('2027-01-15T12:00:00Z'),
        doNotFake: [
          'hrtime',
          'nextTick',
          'performance',
          'queueMicrotask',
          'setImmediate',
          'clearImmediate',
          'setInterval',
          'clearInterval',
          'setTimeout',
          'clearTimeout',
        ],
      }),
    );
    afterEach(() => jest.useRealTimers());

    test.each([
      { role: 'member' as const, permanent: false, until: '2027-07-14' },
      { role: 'member' as const, permanent: true, until: undefined },
      { role: 'owner' as const, permanent: false, until: '2027-07-14' },
    ])('$role, permanent eligible $permanent', async ({ role, permanent, until }) => {
      const roleKey = role === 'member' ? 'Members' : 'Owners';
      const { captured } = await deployRole({
        enablePIM: true,
        [`eligible${roleKey}`]: [MINH],
        pim: { [`${role}s`]: { allowPermanentEligible: permanent } },
      });

      const eligible = eligibilitiesOf(captured, groupOf(captured, OPS).oid);
      expect(eligible).toHaveLength(1);
      expect(eligible[0]).toEqual(expect.objectContaining({ principalId: MINH, assignmentType: role }));
      if (until) {
        expect(eligible[0].permanentAssignment ?? false).toBe(false);
        expect(new Date(eligible[0].expirationDate).toISOString().slice(0, 10)).toBe(until);
      } else {
        expect(eligible[0].permanentAssignment).toBe(true);
        expect(eligible[0].expirationDate).toBeUndefined();
        expect(eligible[0].duration).toBeUndefined();
      }
    });
  });

  // @new
  test('Scenario: Eligible lists do nothing with PIM off', async () => {
    const { captured } = await deployRole({ enablePIM: false, eligibleMembers: [MINH] });

    expect(ofType(captured, PIM_ELIGIBILITY)).toEqual([]);
    expect(ofType(captured, PIM_POLICY)).toEqual([]);
    // presence sibling: the same list with PIM on does make Minh eligible
    const on = await deployRole({ enablePIM: true, eligibleMembers: [MINH] });
    expect(ofType(on.captured, PIM_ELIGIBILITY).map((c) => c.inputs.principalId)).toEqual([MINH]);
  });

  // @new
  test('Scenario: Standing members stay with PIM on', async () => {
    const { captured } = await deployRole({ enablePIM: true, members: [QUAN], owners: [LINH] });
    const { inputs, oid } = groupOf(captured, OPS);

    // PIM is on: both roles have their policy
    expect(
      pimPoliciesOf(captured, oid)
        .map((p) => p.roleId)
        .sort(),
    ).toEqual(['member', 'owner']);
    expect(membersOf(captured, oid)).toEqual([QUAN]);
    expect(inputs.owners).toEqual([LINH]);
    expect(eligibilitiesOf(captured, oid)).toEqual([]);
  });

  // @new
  test('Scenario: Approver that is neither a user nor a group', async () => {
    await expect(approverTypeOf(OPS, CI_RUNNER, 'ServicePrincipal')).rejects.toThrow(
      'ROL DEV OPS: PIM approver ci-runner is a ServicePrincipal; only a user or a group can approve.',
    );
  });
});
