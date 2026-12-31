import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { ofType } from '../testUtils/roleHarness';
import {
  azureRolesOf,
  DEFAULT_POLICY,
  deploy,
  deployRefused,
  entraIds,
  entraRolesOf,
  expectRefusal,
  G,
  groupOf,
  infraArgs,
  intuneAssignmentOf,
  intuneDefinitionOf,
  INTUNE_BUILT_IN,
  LINH,
  mdmArgs,
  membersOf,
  PIM_GROUPS,
  PIM_POLICY,
  pimPoliciesOf,
  pimPolicyOf,
  QUAN,
  sreArgs,
  TUAN,
} from './infraRolesHarness';

/**
 * DRK-2845 §5 — the SRE, MDM and Infra roles components build their groups and PIM on `AzRole`: both roles of the
 * 4 PIM groups get a policy, component-wide PIM settings and per-group overrides apply in the order override,
 * component-wide, built-in, `AzRole` default, and approvers serve every policy that requires approval.
 * Brief DRK-2847 rules R6, R8, R9.
 */

type Role = 'member' | 'owner';
const COMPONENTS = { 'SRE roles': 'AzSRERoles', 'MDM roles': 'MDMRoles', 'Infra roles': 'InfraRoles' } as const;
type ComponentName = keyof typeof COMPONENTS;

/** The PIM groups a component creates. */
const pimGroupsOf = (component: ComponentName) =>
  PIM_GROUPS.filter((g) => component === 'Infra roles' || (component === 'SRE roles') === (g.component === 'sre'));

/** `extra` args for `component`, PIM on; for the Infra roles, `sre`/`mdm` are merged into its defaults. */
function argsOf(component: ComponentName, extra: { sre?: object; mdm?: object; [k: string]: unknown }) {
  const { sre, mdm, ...shared } = extra;
  if (component === 'SRE roles') return sreArgs({ enablePIM: true, ...shared, ...sre });
  if (component === 'MDM roles') return mdmArgs({ enablePIM: true, ...shared, ...mdm });
  return infraArgs({ enablePIM: true, ...shared, sre: sreArgs(sre), mdm: mdmArgs(mdm) });
}

const hoursOf = (captured: any[], group: string, role: Role) =>
  pimPolicyOf(captured, groupOf(captured, group).oid, role).activationRules.maximumDuration;

const approversOf = (captured: any[], group: string, role: Role) => {
  const { activationRules } = pimPolicyOf(captured, groupOf(captured, group).oid, role);
  expect(activationRules.requireApproval).toBe(true);
  return activationRules.approvalStage.primaryApprovers.map((a: any) => a.objectId);
};

describe('InfraRoles — PIM on AzRole', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new
  test('Scenario: Infra settings not set today take the AzRole defaults', async () => {
    const { captured } = await deploy('InfraRoles', infraArgs({ enablePIM: true, approvers: [LINH] }));
    const { oid } = groupOf(captured, G.prodOperator);

    expect(pimPolicyOf(captured, oid, 'owner').activationRules).toEqual(DEFAULT_POLICY.activationRules);
    expect(pimPolicyOf(captured, oid, 'member').activeAssignmentRules).toEqual(DEFAULT_POLICY.activeAssignmentRules);
  });

  // @new
  describe('Scenario Outline: A component-wide setting changes every PIM group of that component', () => {
    test.each([
      { component: 'SRE roles' as const, role: 'member' as const },
      { component: 'MDM roles' as const, role: 'member' as const },
      { component: 'Infra roles' as const, role: 'member' as const },
      { component: 'SRE roles' as const, role: 'owner' as const },
      { component: 'MDM roles' as const, role: 'owner' as const },
      { component: 'Infra roles' as const, role: 'owner' as const },
    ])('$component — $role', async ({ component, role }) => {
      const { captured } = await deploy(
        COMPONENTS[component],
        argsOf(component, { approvers: [LINH], pim: { [`${role}s`]: { maxActivationHours: 6 } } }),
      );

      const groups = pimGroupsOf(component);
      expect(groups).toHaveLength(component === 'Infra roles' ? 4 : 2);
      groups.forEach(({ group }) => expect([group, hoursOf(captured, group, role)]).toEqual([group, 'PT6H']));
    });
  });

  // @new
  describe('Scenario Outline: A group override wins over the component-wide setting', () => {
    test.each(
      (['member', 'owner'] as const).flatMap((role) =>
        PIM_GROUPS.map(({ group, component, key }) => ({ group, component, key, role })),
      ),
    )('$group — $role', async ({ group, component, key, role }) => {
      const pim = { [`${role}s`]: { maxActivationHours: 6 } };
      const override = { [key]: { pim: { [`${role}s`]: { maxActivationHours: 1 } } } };
      const { captured } = await deploy(
        'InfraRoles',
        argsOf('Infra roles', { approvers: [LINH], pim, [component]: override }),
      );

      expect(hoursOf(captured, group, role)).toBe('PT1H');
      const others = PIM_GROUPS.filter((g) => g.group !== group);
      expect(others).toHaveLength(3);
      others.forEach((g) => expect([g.group, hoursOf(captured, g.group, role)]).toEqual([g.group, 'PT6H']));
    });
  });

  // @new
  test('Scenario: Infra setting outside the limits', async () => {
    const { error, captured } = await deployRefused(
      'InfraRoles',
      argsOf('Infra roles', { approvers: [LINH], mdm: { engineer: { pim: { members: { maxActivationHours: 25 } } } } }),
    );

    expectRefusal(error, G.engineer, 'member');
    expect(captured.map((c) => c.type)).toEqual(['drunk:azure:InfraRoles']);
  });

  // @new
  test('Scenario: Infra groups without PIM stay without PIM', async () => {
    const { captured } = await deploy(
      'InfraRoles',
      argsOf('Infra roles', {
        approvers: [LINH],
        pim: { members: { maxActivationHours: 6 } },
        sre: { reader: { members: [TUAN] }, nonProdOperator: { members: [TUAN] } },
        mdm: { helpdesk: { members: [TUAN] } },
      }),
    );

    // presence sibling: the component-wide setting reached the PIM groups
    expect(hoursOf(captured, G.prodOperator, 'member')).toBe('PT6H');
    [
      { group: G.reader, roles: entraIds('Security Reader'), members: [TUAN] },
      { group: G.nonProdOperator, roles: [], members: [TUAN] },
      { group: G.auditReader, roles: entraIds('Global Reader'), members: [] },
      {
        group: G.helpdesk,
        roles: entraIds('Helpdesk Administrator', 'Authentication Administrator'),
        members: [TUAN],
      },
    ].forEach(({ group, roles, members }) => {
      const { oid } = groupOf(captured, group);
      expect([group, pimPoliciesOf(captured, oid)]).toEqual([group, []]);
      expect([group, entraRolesOf(captured, oid)]).toEqual([group, roles]);
      expect([group, membersOf(captured, oid)]).toEqual([group, members]);
    });
  });

  // @new
  test('Scenario: Infra PIM off creates no policy', async () => {
    const pim = { members: { maxActivationHours: 6 } };
    const { captured } = await deploy('InfraRoles', infraArgs({ enablePIM: false, pim }));

    expect(ofType(captured, PIM_POLICY)).toEqual([]);
    // presence sibling: the same setting with PIM on does reach the PIM groups
    const on = await deploy('InfraRoles', infraArgs({ enablePIM: true, approvers: [LINH], pim }));
    expect(hoursOf(on.captured, G.engineer, 'member')).toBe('PT6H');
  });

  // @existing
  describe('Scenario Outline: Infra groups keep their Azure and Intune role assignments', () => {
    const PRD = { id: 'prd', isPrd: true };
    const DEV = { id: 'dev', isPrd: false };
    const SUPPORT = 'support-oid';
    const MANAGED = 'managed-oid';
    const READ = ['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Reader', 'Reader'];
    const OPERATE = ['Azure Kubernetes Service RBAC Cluster Admin', 'Contributor', 'Key Vault Secrets Officer'];
    const deployAll = () =>
      deploy('InfraRoles', {
        enablePIM: true,
        approvers: [LINH],
        sre: { subscriptions: [PRD, DEV] },
        mdm: { supportScopeGroups: [SUPPORT], managedScopeGroups: [MANAGED] },
      });

    test.each([
      { group: G.reader, roles: READ, prd: true, dev: true },
      { group: G.nonProdOperator, roles: OPERATE, prd: false, dev: true },
      { group: G.prodOperator, roles: OPERATE, prd: true, dev: false },
      { group: G.platformAdmin, roles: ['Owner'], prd: true, dev: true },
      { group: G.auditReader, roles: ['Reader'], prd: true, dev: true },
    ])('$group — Azure roles', async ({ group, roles, prd, dev }) => {
      const { captured } = await deployAll();
      const { oid } = groupOf(captured, group);

      expect(azureRolesOf(captured, oid, '/subscriptions/prd')).toEqual(prd ? roles : []);
      expect(azureRolesOf(captured, oid, '/subscriptions/dev')).toEqual(dev ? roles : []);
    });

    test.each([
      { group: G.helpdesk, role: 'custom-mdm-help-desk-operator', scope: SUPPORT },
      { group: G.engineer, role: 'custom-mdm-help-desk-operator', scope: SUPPORT },
      { group: G.engineer, role: 'Policy and Profile Manager', scope: MANAGED },
      { group: G.engineer, role: 'Application Manager', scope: MANAGED },
      { group: G.engineer, role: 'Endpoint Security Manager', scope: MANAGED },
    ])('$group — Intune role $role', async ({ group, role, scope }) => {
      const { captured } = await deployAll();
      const roleId =
        role === 'custom-mdm-help-desk-operator'
          ? intuneDefinitionOf(captured, role).id
          : INTUNE_BUILT_IN[role as keyof typeof INTUNE_BUILT_IN];

      const assignment = intuneAssignmentOf(captured, roleId);
      expect(assignment.members).toContain(groupOf(captured, group).oid);
      expect(assignment.resourceScopes).toEqual([scope]);
    });
  });

  // @existing
  describe('Scenario Outline: Infra admin group with PIM on and no approver', () => {
    test.each([
      { component: 'SRE roles' as const, group: G.platformAdmin },
      { component: 'MDM roles' as const, group: G.admin },
      { component: 'Infra roles' as const, group: G.platformAdmin },
    ])('$component', async ({ component, group }) => {
      const { error, captured } = await deployRefused(COMPONENTS[component], argsOf(component, {}));

      expect(error.message.slice(0, group.length)).toBe(group);
      expect(captured.map((c) => c.type)).toEqual([`drunk:azure:${COMPONENTS[component]}`]);
    });
  });

  // @new
  test('Scenario: Infra admin group with approval turned off needs no approver', async () => {
    const { captured } = await deploy(
      'MDMRoles',
      argsOf('MDM roles', { pim: { members: { requireApproval: false } } }),
    );

    const { activationRules } = pimPolicyOf(captured, groupOf(captured, G.admin).oid, 'member');
    expect(activationRules.requireApproval).toBe(false);
    expect(activationRules.approvalStage).toBeUndefined();
  });

  // @existing
  test('Scenario: Infra group approver of its own wins over the component-wide approver', async () => {
    const { captured } = await deploy(
      'AzSRERoles',
      argsOf('SRE roles', { approvers: [LINH], sre: { platformAdmin: { approvers: [QUAN] } } }),
    );

    expect(approversOf(captured, G.platformAdmin, 'member')).toEqual([QUAN]);
  });

  // @new
  describe('Scenario Outline: Infra approvers serve every policy that requires approval', () => {
    test.each([
      {
        component: 'SRE roles' as const,
        extra: { sre: { prodOperator: { approvers: [QUAN], pim: { owners: { requireApproval: true } } } } },
        group: G.prodOperator,
        role: 'owner' as const,
        approver: QUAN,
      },
      {
        component: 'MDM roles' as const,
        extra: { pim: { members: { requireApproval: true } } },
        group: G.engineer,
        role: 'member' as const,
        approver: LINH,
      },
    ])('$component — $group $role', async ({ component, extra, group, role, approver }) => {
      const { captured } = await deploy(COMPONENTS[component], argsOf(component, { approvers: [LINH], ...extra }));

      expect(approversOf(captured, group, role)).toEqual([approver]);
    });
  });
});
