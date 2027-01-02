import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { ofType } from '../testUtils/roleHarness';
import {
  azureRolesOf,
  deploy,
  deployRefused,
  deployWith,
  entraIds,
  entraRolesOf,
  G,
  GROUP,
  groupOf,
  infraArgs,
  LINH,
  mdmArgs,
  memberOfGroups,
  membersOf,
  NONPROD,
  PIM_POLICY,
  pimPolicyOf,
  PROD,
  QUAN,
  scopeOf,
  sreArgs,
} from './infraRolesHarness';

/**
 * DRK-2829 §5 — the Infra roles component (`InfraRoles`): both teams' groups from one set of inputs, their
 * Entra roles and PIM settings, and the existing component groups left as they are.
 * Brief DRK-2837 rules R4, R6, R7, R10.
 */

const ALL_GROUPS = Object.values(G);
const SRE_GROUPS = [G.reader, G.nonProdOperator, G.prodOperator, G.platformAdmin, G.auditReader];
const MDM_GROUPS = [G.helpdesk, G.engineer, G.admin];
const INFRA_ROLES = 'drunk:azure:InfraRoles';

describe('InfraRoles', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new
  describe('Scenario Outline: Each group holds exactly its Entra roles', () => {
    test.each([
      { group: G.reader, roles: entraIds('Security Reader') },
      { group: G.nonProdOperator, roles: [] },
      { group: G.prodOperator, roles: entraIds('Security Operator') },
      { group: G.platformAdmin, roles: entraIds('Security Administrator') },
      { group: G.helpdesk, roles: entraIds('Helpdesk Administrator', 'Authentication Administrator') },
      {
        group: G.engineer,
        roles: entraIds('Cloud Device Administrator', 'Authentication Administrator', 'Security Reader'),
      },
      {
        group: G.admin,
        roles: entraIds(
          'Intune Administrator',
          'Cloud Device Administrator',
          'Security Reader',
          'User Administrator',
          'Authentication Administrator',
        ),
      },
      { group: G.auditReader, roles: entraIds('Global Reader') },
    ])('$group', async ({ group, roles }) => {
      const { captured } = await deploy('InfraRoles', infraArgs());

      expect(entraRolesOf(captured, groupOf(captured, group).oid)).toEqual(roles);
    });
  });

  // @new
  test('Scenario: MDM groups hold no Azure role', async () => {
    const { captured } = await deploy('InfraRoles', infraArgs());

    // presence sibling: the subscriptions do carry Azure roles, for the SRE groups
    expect(azureRolesOf(captured, groupOf(captured, G.reader).oid, scopeOf(PROD))).not.toEqual([]);
    [G.helpdesk, G.engineer, G.admin].forEach((group) => {
      const { oid } = groupOf(captured, group);
      expect(azureRolesOf(captured, oid, scopeOf(NONPROD))).toEqual([]);
      expect(azureRolesOf(captured, oid, scopeOf(PROD))).toEqual([]);
      expect(azureRolesOf(captured, oid)).toEqual([]);
    });
  });

  // @new
  test("Scenario: The Infra roles component creates both teams' groups", async () => {
    const { pulumi, result, captured } = await deploy('InfraRoles', infraArgs());

    expect(
      ofType(captured, GROUP)
        .map((c) => c.inputs.displayName)
        .sort(),
    ).toEqual([...ALL_GROUPS].sort());
    const out = (group: string) => ({ objectId: groupOf(captured, group).oid, displayName: group });
    expect(await pulumi.output(result.sre).promise()).toEqual({
      reader: out(G.reader),
      nonProdOperator: out(G.nonProdOperator),
      prodOperator: out(G.prodOperator),
      platformAdmin: out(G.platformAdmin),
      auditReader: out(G.auditReader),
    });
    expect(await pulumi.output(result.mdm).promise()).toEqual({
      helpdesk: out(G.helpdesk),
      engineer: out(G.engineer),
      admin: out(G.admin),
    });
  });

  // @new
  describe('Scenario Outline: PIM settings per privileged group', () => {
    test.each([
      { group: G.prodOperator, maximumDuration: 'PT4H', ticket: true, approval: false },
      { group: G.platformAdmin, maximumDuration: 'PT2H', ticket: true, approval: true },
      { group: G.engineer, maximumDuration: 'PT8H', ticket: false, approval: false },
      { group: G.admin, maximumDuration: 'PT2H', ticket: true, approval: true },
    ])('$group — $maximumDuration', async ({ group, maximumDuration, ticket, approval }) => {
      const { captured } = await deploy('InfraRoles', infraArgs({ enablePIM: true, approvers: [LINH] }));

      // DRK-2845: the group is role-assignable, and its member policy keeps the built-in values
      expect(groupOf(captured, group).inputs.assignableToRole).toBe(true);
      const policy = pimPolicyOf(captured, groupOf(captured, group).oid, 'member');
      expect(policy.eligibleAssignmentRules.expirationRequired).toBe(false);
      expect(policy.activationRules).toEqual(
        expect.objectContaining({
          maximumDuration,
          requireMultifactorAuthentication: true,
          requireJustification: true,
          requireTicketInfo: ticket,
          requireApproval: approval,
        }),
      );
      if (approval) {
        expect(policy.activationRules.approvalStage.primaryApprovers.map((a: any) => a.objectId)).toEqual([LINH]);
      }
      // activation emails are on
      const emails = Object.values(policy.notificationRules?.eligibleActivations ?? {}) as any[];
      expect(emails.length).toBeGreaterThan(0);
      emails.forEach((n) =>
        expect(n).toEqual(expect.objectContaining({ defaultRecipients: true, notificationLevel: 'All' })),
      );
    });

    // R6: only groups 3, 4, 6 and 7 get a PIM policy (DRK-2845: one per role, so each group id once).
    test('no other group gets a PIM policy', async () => {
      const { captured } = await deploy('InfraRoles', infraArgs({ enablePIM: true, approvers: [LINH] }));

      expect([...new Set(ofType(captured, PIM_POLICY).map((c) => c.inputs.groupId as string))].sort()).toEqual(
        [G.prodOperator, G.platformAdmin, G.engineer, G.admin].map((g) => groupOf(captured, g).oid).sort(),
      );
    });
  });

  // @new
  test("Scenario: A group's own approver replaces the global approver", async () => {
    const { captured } = await deploy(
      'InfraRoles',
      infraArgs({ enablePIM: true, approvers: [LINH], mdm: mdmArgs({ admin: { approvers: [QUAN] } }) }),
    );
    const approversOf = (group: string) =>
      pimPolicyOf(captured, groupOf(captured, group).oid, 'member').activationRules.approvalStage.primaryApprovers.map(
        (a: any) => a.objectId,
      );

    expect(approversOf(G.admin)).toEqual([QUAN]);
    expect(approversOf(G.platformAdmin)).toEqual([LINH]);
  });

  // @new
  test('Scenario: Existing component groups are unchanged', async () => {
    const { captured, error } = await deployWith((azAd) => {
      new azAd.GroupRole('payments');
      return new azAd.InfraRoles('roles-infraroles', infraArgs());
    });
    if (error) throw error;

    const payments = ['ROL DEV PAYMENTS CONTRIBUTOR', 'ROL DEV PAYMENTS READONLY'].map((name) =>
      groupOf(captured, name),
    );
    const infra = ALL_GROUPS.map((name) => groupOf(captured, name).oid);

    payments.forEach(({ inputs, oid }) => {
      expect(inputs.assignableToRole).toBe(false);
      expect(memberOfGroups(captured, oid).filter((g) => infra.includes(g))).toEqual([]);
      expect(membersOf(captured, oid).filter((m) => infra.includes(m))).toEqual([]);
      ALL_GROUPS.forEach((name) => expect(groupOf(captured, name).inputs.members ?? []).not.toContain(oid));
    });
  });

  // @new
  describe('Scenario Outline: Only the team given gets its groups', () => {
    test.each([
      { team: 'sre', args: { sre: sreArgs() }, groups: SRE_GROUPS, child: 'drunk:azure:AzSRERoles', absent: 'mdm' },
      { team: 'mdm', args: { mdm: mdmArgs() }, groups: MDM_GROUPS, child: 'drunk:azure:MDMRoles', absent: 'sre' },
    ] as const)('$team only', async ({ args, groups, child, absent }) => {
      const { pulumi, result, captured } = await deploy('InfraRoles', args);

      expect(
        ofType(captured, GROUP)
          .map((c) => c.inputs.displayName)
          .sort(),
      ).toEqual([...groups].sort());
      // only the given team's component is created
      const ROLE_COMPONENTS = ['drunk:azure:AzSRERoles', 'drunk:azure:MDMRoles'];
      expect(captured.filter((c) => ROLE_COMPONENTS.includes(c.type)).map((c) => c.type)).toEqual([child]);
      expect(result[absent]).toBeUndefined();
      const outputs = await pulumi.output(result.getOutputs()).promise();
      expect(outputs[absent]).toBeUndefined();
      expect(Object.keys(outputs[absent === 'sre' ? 'mdm' : 'sre'])).not.toEqual([]);
    });
  });

  // @new
  test('Scenario: PIM checks run only for the team given', async () => {
    // SRE only: group 7 (MDM admin) is not created, so only group 4's approver is checked
    const sreOnly = await deployRefused('InfraRoles', { enablePIM: true, sre: sreArgs() });
    expect(sreOnly.error.message).toContain(G.platformAdmin);
    expect(sreOnly.captured.map((c) => c.type)).toEqual([INFRA_ROLES]);

    // MDM only, with its own admin approver: nothing else needs one
    const { captured } = await deploy('InfraRoles', {
      enablePIM: true,
      mdm: mdmArgs({ admin: { approvers: [QUAN] } }),
    });
    expect(
      ofType(captured, GROUP)
        .map((c) => c.inputs.displayName)
        .sort(),
    ).toEqual([...MDM_GROUPS].sort());
  });

  // @new
  test('Scenario: Leaving out both teams is refused before anything is created', async () => {
    const { error, captured } = await deployRefused('InfraRoles', { enablePIM: true, approvers: [LINH] });

    expect(error.message).toBe('InfraRoles: sre and mdm are both left out; give at least one.');
    expect(captured.map((c) => c.type)).toEqual([INFRA_ROLES]);
  });
});
