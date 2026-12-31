import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { ofType } from '../testUtils/roleHarness';
import {
  AZURE_ASSIGNMENT,
  azureRolesOf,
  deploy,
  deployRefused,
  eligibilitiesOf,
  entraIds,
  entraRolesOf,
  expectEligibleOnly,
  expectFixedGroup,
  G,
  GROUP,
  groupOf,
  LAN,
  LINH,
  MEMBER,
  membersOf,
  MINH,
  NONPROD,
  PIM_ELIGIBILITY,
  PIM_POLICY,
  pimPolicyOf,
  PROD,
  QUAN,
  scopeOf,
  sreArgs,
  TUAN,
} from './infraRolesHarness';

/**
 * DRK-2829 §5 — the SRE roles component (`AzSRERoles`): groups 1, 2, 3, 4 and 8, their Azure roles per
 * subscription, PIM, members and owners. Brief DRK-2837 rules R1–R3, R6–R9; input domain D1, D3–D6.
 */

const READ_SET = ['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Reader', 'Reader'];
const OPERATE_SET = ['Azure Kubernetes Service RBAC Cluster Admin', 'Contributor', 'Key Vault Secrets Officer'];

describe('AzSRERoles', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new
  describe('Scenario Outline: Every group is created role-assignable with its fixed name', () => {
    test.each([G.reader, G.nonProdOperator, G.prodOperator, G.platformAdmin, G.auditReader])(
      'SRE — %s',
      async (group) => {
        const { captured } = await deploy('AzSRERoles', sreArgs());

        expectFixedGroup(captured, group);
      },
    );
  });

  // @new
  describe('Scenario Outline: Azure roles follow the production marker of each subscription', () => {
    test.each([
      { group: G.reader, subscription: 'contoso-nonprod', sub: NONPROD, roles: READ_SET },
      { group: G.reader, subscription: 'contoso-prod', sub: PROD, roles: READ_SET },
      { group: G.nonProdOperator, subscription: 'contoso-nonprod', sub: NONPROD, roles: OPERATE_SET },
      { group: G.nonProdOperator, subscription: 'contoso-prod', sub: PROD, roles: [] },
      { group: G.prodOperator, subscription: 'contoso-nonprod', sub: NONPROD, roles: [] },
      { group: G.prodOperator, subscription: 'contoso-prod', sub: PROD, roles: OPERATE_SET },
      { group: G.platformAdmin, subscription: 'contoso-nonprod', sub: NONPROD, roles: ['Owner'] },
      { group: G.platformAdmin, subscription: 'contoso-prod', sub: PROD, roles: ['Owner'] },
      { group: G.auditReader, subscription: 'contoso-nonprod', sub: NONPROD, roles: ['Reader'] },
      { group: G.auditReader, subscription: 'contoso-prod', sub: PROD, roles: ['Reader'] },
    ])('$group on $subscription', async ({ group, sub, roles }) => {
      const { captured } = await deploy('AzSRERoles', sreArgs());
      const { oid } = groupOf(captured, group);

      expect(azureRolesOf(captured, oid, scopeOf(sub))).toEqual(roles);
      ofType(captured, AZURE_ASSIGNMENT)
        .filter((c) => c.inputs.principalId === oid)
        .forEach((c) => expect(c.inputs.principalType).toBe('Group'));
    });
  });

  // @new
  describe('Scenario Outline: An operator group with no matching subscription still exists', () => {
    test.each([
      { subscription: 'contoso-nonprod', sub: NONPROD, group: G.prodOperator, entra: entraIds('Security Operator') },
      { subscription: 'contoso-prod', sub: PROD, group: G.nonProdOperator, entra: [] },
    ])('only $subscription — $group', async ({ sub, group, entra }) => {
      const { captured } = await deploy('AzSRERoles', { subscriptions: [sub] });
      const { oid } = groupOf(captured, group);

      expect(entraRolesOf(captured, oid)).toEqual(entra);
      expect(azureRolesOf(captured, oid)).toEqual([]);
    });
  });

  // @new
  test('Scenario Outline: A privileged group with no approver is refused — SRE, ROL INFRA AZ-SRE-PLATFORM-ADMIN', async () => {
    const { error, captured } = await deployRefused('AzSRERoles', sreArgs({ enablePIM: true }));

    expect(error.message).toContain('ROL INFRA AZ-SRE-PLATFORM-ADMIN');
    // refused at construction, before any child registers
    expect(captured.filter((c) => c.type.startsWith('azuread:') || c.type.startsWith('azure-native:'))).toEqual([]);
  });

  // @new
  describe('Scenario Outline: Eligible members join through PIM', () => {
    test.each([
      { group: G.prodOperator, args: { prodOperator: { eligibleMembers: [MINH] } } },
      { group: G.platformAdmin, args: { platformAdmin: { eligibleMembers: [MINH] } } },
    ])('SRE — $group', async ({ group, args }) => {
      const { captured } = await deploy('AzSRERoles', sreArgs({ enablePIM: true, approvers: [LINH], ...args }));
      expectEligibleOnly(captured, group, MINH);
    });
  });

  // @new
  describe('Scenario Outline: With PIM off, privileged groups get no members and no PIM settings', () => {
    test.each([
      { group: G.prodOperator, args: { prodOperator: { eligibleMembers: [MINH] } } },
      { group: G.platformAdmin, args: { platformAdmin: { eligibleMembers: [MINH] } } },
    ])('SRE — $group', async ({ group, args }) => {
      const { captured } = await deploy('AzSRERoles', sreArgs({ enablePIM: false, approvers: [LINH], ...args }));
      const { oid } = groupOf(captured, group);

      expect(membersOf(captured, oid)).toEqual([]);
      expect(ofType(captured, PIM_POLICY)).toEqual([]);
      expect(ofType(captured, PIM_ELIGIBILITY)).toEqual([]);
    });
  });

  // @new
  describe('Scenario Outline: Standing members are added as named', () => {
    test.each([
      { group: G.reader, args: { reader: { members: [TUAN] } } },
      { group: G.nonProdOperator, args: { nonProdOperator: { members: [TUAN] } } },
    ])('SRE — $group', async ({ group, args }) => {
      const { captured } = await deploy('AzSRERoles', sreArgs(args));

      expect(membersOf(captured, groupOf(captured, group).oid)).toEqual([TUAN]);
    });
  });

  // @new
  describe('Scenario Outline: Owners are added to every group of the component', () => {
    test.each([G.reader, G.nonProdOperator, G.prodOperator, G.platformAdmin, G.auditReader])(
      'SRE — %s',
      async (group) => {
        const { captured } = await deploy('AzSRERoles', sreArgs({ owners: [LAN] }));

        expect(groupOf(captured, group).inputs.owners).toEqual([LAN]);
      },
    );
  });

  // @new
  test('Scenario: The audit group never gets members from the deployment', async () => {
    // every member input the component takes is filled, so a member wrongly routed to group 8 would show
    const { captured } = await deploy(
      'AzSRERoles',
      sreArgs({
        owners: [LAN],
        enablePIM: true,
        approvers: [LINH],
        reader: { members: [TUAN] },
        nonProdOperator: { members: [TUAN] },
        prodOperator: { eligibleMembers: [MINH] },
        platformAdmin: { eligibleMembers: [MINH] },
      }),
    );
    const { oid } = groupOf(captured, G.auditReader);

    expect(membersOf(captured, groupOf(captured, G.reader).oid)).toEqual([TUAN]);
    expect(membersOf(captured, oid)).toEqual([]);
    expect(eligibilitiesOf(captured, oid)).toEqual([]);
  });

  // D1: an empty subscription list still creates every group and its Entra roles, with no Azure role.
  test('empty subscriptions: all 5 groups and their Entra roles, zero Azure role assignments', async () => {
    const { captured } = await deploy('AzSRERoles', { subscriptions: [] });

    expect(
      ofType(captured, GROUP)
        .map((c) => c.inputs.displayName)
        .sort(),
    ).toEqual([G.reader, G.nonProdOperator, G.prodOperator, G.platformAdmin, G.auditReader].sort());
    expect(entraRolesOf(captured, groupOf(captured, G.reader).oid)).toEqual(entraIds('Security Reader'));
    expect(entraRolesOf(captured, groupOf(captured, G.prodOperator).oid)).toEqual(entraIds('Security Operator'));
    expect(entraRolesOf(captured, groupOf(captured, G.platformAdmin).oid)).toEqual(entraIds('Security Administrator'));
    expect(entraRolesOf(captured, groupOf(captured, G.auditReader).oid)).toEqual(entraIds('Global Reader'));
    expect(ofType(captured, 'drunk:azure:RoleAssignment')).toEqual([]);
    expect(ofType(captured, AZURE_ASSIGNMENT)).toEqual([]);
  });

  // D3 (undefined = false, R8) and D4 "neither" with PIM off: no PIM, no members on 3/4, no approver check.
  test('enablePIM omitted: no PIM setting, no member on the privileged groups, and no approver is required', async () => {
    const { captured } = await deploy(
      'AzSRERoles',
      sreArgs({ prodOperator: { eligibleMembers: [MINH] }, platformAdmin: { eligibleMembers: [MINH] } }),
    );

    expect(membersOf(captured, groupOf(captured, G.prodOperator).oid)).toEqual([]);
    expect(membersOf(captured, groupOf(captured, G.platformAdmin).oid)).toEqual([]);
    expect(ofType(captured, PIM_POLICY)).toEqual([]);
    expect(ofType(captured, PIM_ELIGIBILITY)).toEqual([]);
  });

  // D4 "group only": the group's own approver is enough, with no global approver.
  test("a group's own approver alone is enough with PIM on", async () => {
    const { captured } = await deploy('AzSRERoles', sreArgs({ enablePIM: true, platformAdmin: { approvers: [QUAN] } }));

    const policy = pimPolicyOf(captured, groupOf(captured, G.platformAdmin).oid, 'member');
    expect(policy.activationRules.approvalStage.primaryApprovers.map((a: any) => a.objectId)).toEqual([QUAN]);
  });

  // D5: an empty group approver list counts as not given — the global approvers apply.
  test('empty group approvers fall back to the global approvers', async () => {
    const { captured } = await deploy(
      'AzSRERoles',
      sreArgs({ enablePIM: true, approvers: [LINH], platformAdmin: { approvers: [] } }),
    );

    const policy = pimPolicyOf(captured, groupOf(captured, G.platformAdmin).oid, 'member');
    expect(policy.activationRules.approvalStage.primaryApprovers.map((a: any) => a.objectId)).toEqual([LINH]);
  });

  // D6: an empty list adds nothing; two ids add two.
  test('empty member and owner lists add nothing', async () => {
    const { captured } = await deploy(
      'AzSRERoles',
      sreArgs({ owners: [], reader: { members: [] }, nonProdOperator: { members: [] } }),
    );

    expect(ofType(captured, MEMBER)).toEqual([]);
    expect(groupOf(captured, G.reader).inputs.owners ?? []).toEqual([]);
  });

  test('two members and two owners are all added', async () => {
    const { captured } = await deploy(
      'AzSRERoles',
      sreArgs({ owners: [LAN, TUAN], reader: { members: [TUAN, MINH] } }),
    );

    expect(membersOf(captured, groupOf(captured, G.reader).oid)).toEqual([MINH, TUAN]);
    expect(groupOf(captured, G.platformAdmin).inputs.owners).toEqual([LAN, TUAN]);
  });
});
