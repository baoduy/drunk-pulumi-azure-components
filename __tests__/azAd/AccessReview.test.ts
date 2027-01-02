import { Captured, dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { ofType } from '../testUtils/roleHarness';
import { deployWith, DYNAMIC, groupOf } from './infraRolesHarness';

/**
 * DRK-2985 §5 (spec revision 13) — the access review component (`AccessReview`). One test per scenario, named after
 * it. Brief DRK-2998 rules R1–R3, input domain D1–D6. The `@integration` scenarios are proven with the Pulumi mocks:
 * the inputs each review hands the engine. Each review is the providers access review resource, a dynamic resource
 * named `csp:AccessReviews:<child name>`; the mocks give it the id `<name>_id`. What the resource itself does with
 * its inputs (defaults, refusals) is read from its own `check`, as the Pulumi engine calls it at preview.
 *
 * People and groups of the spec stand in as object ids: "secops@drunkcoding.net" is `secops-oid`,
 * "lead@drunkcoding.net" `lead-oid`, "ROL DEV LEADS" `rol-dev-leads-oid`, "ROL SECOPS" `rol-secops-oid`.
 */

// The resource's provider is exported at runtime but marked internal, so its typings leave it out.
const { AccessReviewResourceProvider } = require('@drunk-pulumi/azure-providers/AccessReview') as {
  AccessReviewResourceProvider: new (name: string) => {
    check(olds: object, news: object): Promise<{ inputs: any; failures: { property: string; reason: string }[] }>;
  };
};

const REVIEW_PREFIX = 'csp:AccessReviews:';
const SECOPS = 'secops-oid';
const CONTRIBUTORS = { name: 'contributors', groupId: 'rol-dev-contributor-oid' };
const READERS = { name: 'readers', groupId: 'rol-dev-readonly-oid' };

/** "reviewers group owners, a quarterly schedule from 2027-02-05 and fallback reviewer secops@drunkcoding.net". */
const QUARTERLY_GROUP_OWNERS = {
  reviewerType: 'groupOwners',
  frequency: 'quarterly',
  startDate: '2027-02-05',
  fallbackReviewerUserIds: [SECOPS],
};

type Args = import('../../src/azAd').AccessReviewArgs;

const mockIds = ({ name }: { name: string }) => ({ clientId: `${name}_client`, objectId: `${name}_oid` });

/** Deploys the access review component "dev-access" with `args`; `build` may add other components first. */
const deployAccess = (args: Args | ((azAd: typeof import('../../src/azAd')) => Args)) =>
  deployWith(
    (azAd) => new azAd.AccessReview('dev-access', typeof args === 'function' ? args(azAd) : args),
    {},
    mockIds,
  );

/** Deploys "dev-access" and fails the test if it was refused. */
async function deployed(args: Args | ((azAd: typeof import('../../src/azAd')) => Args)) {
  const d = await deployAccess(args);
  if (d.error) throw d.error;
  return d;
}

/** Every access review that reached the engine. */
const reviewsOf = (captured: Captured[]) => ofType(captured, DYNAMIC).filter((c) => c.name.startsWith(REVIEW_PREFIX));

/** The one review with this display name; fails the test on zero or several. */
function reviewOf(captured: Captured[], displayName: string) {
  const found = reviewsOf(captured).filter((c) => c.inputs.displayName === displayName);
  expect(found).toHaveLength(1);
  return found[0];
}

/** A review's settings: every input but its display name, its group and the dynamic provider itself. */
function settingsOf(review: Captured) {
  const { displayName: _name, groupId: _group, __provider: _provider, ...settings } = review.inputs;
  return settings;
}

/** What identifies a review to the engine and what it holds: type, Pulumi name and inputs (not the provider code). */
function identityOf(review: Captured) {
  const { __provider: _provider, ...inputs } = review.inputs;
  return { type: review.type, name: review.name, inputs };
}

/** What the providers resource's own `check` makes of a review's inputs: the inputs with defaults, and its refusals. */
const resourceCheck = (review: Captured) => new AccessReviewResourceProvider(review.name).check({}, review.inputs);

describe('AccessReview — access reviews for several groups and apps (DRK-2985)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new @integration
  test('Scenario: One review is created per target group', async () => {
    const { captured } = await deployed((azAd) => {
      const dev = new azAd.GroupRole('dev', {});
      const portal = new azAd.AppRegistration('dev-portal', {
        appRoles: [
          {
            id: 'users-id',
            value: 'users',
            displayName: 'users',
            description: 'users',
            allowedMemberTypes: ['User'],
          },
        ],
      });
      return {
        ...QUARTERLY_GROUP_OWNERS,
        targets: [
          { name: 'contributors', groupId: dev.contributor.objectId },
          { name: 'readers', groupId: dev.readOnly.objectId },
          { name: 'portal-users', groupId: portal.roleGroups.users.objectId },
        ],
      } as Args;
    });

    expect(
      reviewsOf(captured)
        .map((r) => r.inputs.displayName)
        .sort(),
    ).toEqual(['dev-access - contributors', 'dev-access - portal-users', 'dev-access - readers']);

    // Each review reviews its own group: the groups given as deploy-time outputs (D3).
    expect(reviewOf(captured, 'dev-access - contributors').inputs.groupId).toBe(
      groupOf(captured, 'ROL DEV CONTRIBUTOR').oid,
    );
    expect(reviewOf(captured, 'dev-access - readers').inputs.groupId).toBe(groupOf(captured, 'ROL DEV READONLY').oid);
    expect(reviewOf(captured, 'dev-access - portal-users').inputs.groupId).toBe(
      groupOf(captured, 'ROL DEV DEV-PORTAL-USERS').oid,
    );

    // Each review uses the same quarterly schedule and rules.
    for (const review of reviewsOf(captured)) expect(settingsOf(review)).toEqual(QUARTERLY_GROUP_OWNERS);
  });

  // @new @integration
  test('Scenario: Review settings reach every review', async () => {
    const settings = {
      reviewerType: 'managers',
      fallbackReviewerUserIds: [SECOPS],
      frequency: 'monthly',
      startDate: '2027-02-05',
      defaultDecision: 'deny',
    };
    const { captured } = await deployed({ ...settings, targets: [CONTRIBUTORS, READERS] } as Args);

    expect(reviewsOf(captured)).toHaveLength(2);
    expect(settingsOf(reviewOf(captured, 'dev-access - contributors'))).toEqual(settings);
    expect(settingsOf(reviewOf(captured, 'dev-access - readers'))).toEqual(settings);
  });

  // @new @integration
  test("Scenario: Settings left out take the resource's defaults", async () => {
    const { captured } = await deployed({ ...QUARTERLY_GROUP_OWNERS, targets: [CONTRIBUTORS] } as Args);
    const review = reviewOf(captured, 'dev-access - contributors');

    // No other review setting: the component adds none of its own (R2).
    expect(settingsOf(review)).toEqual(QUARTERLY_GROUP_OWNERS);

    const { inputs, failures } = await resourceCheck(review);
    expect(failures).toEqual([]);
    // Open 14 days, requires justification and has no end date.
    expect(inputs.durationInDays).toBe(14);
    expect(inputs.justificationRequired).toBe(true);
    expect(inputs.occurrences).toBeUndefined();
    // Shows recommendations based on the last 30 days.
    expect(inputs.recommendationsEnabled).toBe(true);
    expect(inputs.recommendationLookBackDays).toBe(30);
    // Sends mail and reminder notifications.
    expect(inputs.mailNotificationsEnabled).toBe(true);
    expect(inputs.reminderNotificationsEnabled).toBe(true);
    // Takes no decision for unanswered members and applies no decision automatically.
    expect(inputs.defaultDecision).toBe('none');
    expect(inputs.autoApplyDecisions).toBe(false);
  });

  // @new @integration
  describe('Scenario Outline: Each review setting reaches every review', () => {
    test.each([
      ['reviewers', '"self"', { reviewerType: 'self' }],
      [
        'reviewers',
        'named reviewer user "lead@drunkcoding.net"',
        { reviewerType: 'principals', reviewerUserIds: ['lead-oid'] },
      ],
      [
        'reviewers',
        'named reviewer group "ROL DEV LEADS"',
        { reviewerType: 'principals', reviewerGroupIds: ['rol-dev-leads-oid'] },
      ],
      ['fallback reviewer group', '"ROL SECOPS"', { fallbackReviewerGroupIds: ['rol-secops-oid'] }],
      ['occurrences', '4', { occurrences: 4 }],
      ['open for', '7 days', { durationInDays: 7 }],
      ['justification required', 'off', { justificationRequired: false }],
      [
        'description for admins',
        '"Quarterly dev access check"',
        { descriptionForAdmins: 'Quarterly dev access check' },
      ],
      [
        'description for reviewers',
        '"Confirm each member still needs access"',
        { descriptionForReviewers: 'Confirm each member still needs access' },
      ],
      ['recommendations', 'off', { recommendationsEnabled: false }],
      ['recommendation look-back', '60 days', { recommendationLookBackDays: 60 }],
      ['mail notifications', 'off', { mailNotificationsEnabled: false }],
      ['reminder notifications', 'off', { reminderNotificationsEnabled: false }],
      ['default decision', '"approve"', { defaultDecision: 'approve' }],
      ['automatic apply', 'on', { autoApplyDecisions: true }],
    ])('%s set to %s', async (_setting, _value, setting) => {
      // Reviewers "group owners" unless the row sets the reviewers.
      const expected = { ...QUARTERLY_GROUP_OWNERS, ...setting };
      const { captured } = await deployed({ ...expected, targets: [CONTRIBUTORS, READERS] } as Args);

      expect(reviewsOf(captured)).toHaveLength(2);
      expect(settingsOf(reviewOf(captured, 'dev-access - contributors'))).toEqual(expected);
      expect(settingsOf(reviewOf(captured, 'dev-access - readers'))).toEqual(expected);
    });
  });

  // @new @unit
  describe('Scenario Outline: Invalid target lists are refused', () => {
    test.each([
      // The field is named as a whole word; the spec fixes no more of the message (D1, D2).
      ['no target', [], /\btargets\b/],
      ['two targets named "contributors"', [CONTRIBUTORS, { ...READERS, name: 'contributors' }], /\bcontributors\b/],
    ])('%s', async (_targets, targets, field) => {
      const { error, captured } = await deployAccess({ ...QUARTERLY_GROUP_OWNERS, targets } as Args);

      // The preview fails on the field, and no review is created in Entra ID (R3).
      expect(error?.message).toMatch(field);
      expect(reviewsOf(captured)).toEqual([]);

      // presence sibling: the same settings with two distinct targets create their reviews
      const accepted = await deployed({ ...QUARTERLY_GROUP_OWNERS, targets: [CONTRIBUTORS, READERS] } as Args);
      expect(reviewsOf(accepted.captured)).toHaveLength(2);
    });
  });

  // @new @unit
  test('Scenario: A review setting refused by the resource is refused by the component', async () => {
    const { fallbackReviewerUserIds: _none, ...noFallback } = QUARTERLY_GROUP_OWNERS;
    const { captured } = await deployed({ ...noFallback, targets: [CONTRIBUTORS] } as Args);

    // The preview fails on the fallback reviewers: the resource's check refuses the review the component hands it.
    const { failures } = await resourceCheck(reviewOf(captured, 'dev-access - contributors'));
    expect(failures).toEqual([
      { property: 'fallbackReviewerUserIds', reason: 'reviewerType "groupOwners" needs a fallback reviewer' },
      { property: 'fallbackReviewerGroupIds', reason: 'reviewerType "groupOwners" needs a fallback reviewer' },
    ]);
  });

  // @new @integration
  test('Scenario: Adding a target adds only its review', async () => {
    const before = await deployed({ ...QUARTERLY_GROUP_OWNERS, targets: [CONTRIBUTORS] } as Args);
    // "readers" goes first, so "contributors" moves in the list (R1).
    const after = await deployed({ ...QUARTERLY_GROUP_OWNERS, targets: [READERS, CONTRIBUTORS] } as Args);

    // A review "dev-access - readers" is created.
    expect(reviewsOf(after.captured)).toHaveLength(2);
    expect(reviewOf(after.captured, 'dev-access - readers').inputs.groupId).toBe(READERS.groupId);

    // The review "dev-access - contributors" keeps its id and history: same resource, same inputs.
    expect(identityOf(reviewOf(after.captured, 'dev-access - contributors'))).toEqual(
      identityOf(reviewOf(before.captured, 'dev-access - contributors')),
    );
    expect(await after.result.reviewIds.contributors.promise()).toBe(
      await before.result.reviewIds.contributors.promise(),
    );
  });

  // @new @integration
  test('Scenario: Removing a target deletes only its review', async () => {
    const before = await deployed({ ...QUARTERLY_GROUP_OWNERS, targets: [READERS, CONTRIBUTORS] } as Args);
    const after = await deployed({ ...QUARTERLY_GROUP_OWNERS, targets: [CONTRIBUTORS] } as Args);

    // The review "dev-access - readers" is deleted: it is no longer declared.
    expect(reviewsOf(before.captured)).toHaveLength(2);
    expect(reviewsOf(after.captured).map((r) => r.inputs.displayName)).toEqual(['dev-access - contributors']);

    // The review "dev-access - contributors" keeps its id: same resource, same inputs.
    expect(identityOf(reviewOf(after.captured, 'dev-access - contributors'))).toEqual(
      identityOf(reviewOf(before.captured, 'dev-access - contributors')),
    );
    expect(await after.result.reviewIds.contributors.promise()).toBe(
      await before.result.reviewIds.contributors.promise(),
    );
  });

  // @new @integration
  test('Scenario: Review ids are given back by target name', async () => {
    const { result, captured } = await deployed({
      ...QUARTERLY_GROUP_OWNERS,
      targets: [CONTRIBUTORS, READERS],
    } as Args);
    const { reviewIds } = result.getOutputs();

    expect(Object.keys(reviewIds).sort()).toEqual(['contributors', 'readers']);
    expect(await reviewIds.contributors.promise()).toBe(`${reviewOf(captured, 'dev-access - contributors').name}_id`);
    expect(await reviewIds.readers.promise()).toBe(`${reviewOf(captured, 'dev-access - readers').name}_id`);
  });

  // @existing @unit
  test('Scenario: Existing components create no access review', async () => {
    const { captured, error } = await deployWith(
      (azAd) => {
        new azAd.GroupRole('dev', {});
        new azAd.AppRegistration('dev-portal', {});
        new azAd.InfraPulumiDeployer('dev-deployer', {});
      },
      {},
      mockIds,
    );

    expect(error).toBeUndefined();
    // presence sibling: the stack did deploy (the group role's groups, the app and the deployer's app)
    groupOf(captured, 'ROL DEV CONTRIBUTOR');
    expect(ofType(captured, 'azuread:index/application:Application')).toHaveLength(2);
    expect(reviewsOf(captured)).toEqual([]);
  });
});
