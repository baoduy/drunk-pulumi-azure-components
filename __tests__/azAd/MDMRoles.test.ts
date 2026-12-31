import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { ofType } from '../testUtils/roleHarness';
import {
  deploy,
  deployRefused,
  EXCLUDED_ACTIONS,
  expectEligibleOnly,
  expectFixedGroup,
  G,
  groupOf,
  HELP_DESK_OPERATOR_ACTIONS,
  INTUNE_BUILT_IN,
  intuneAssignmentOf,
  intuneAssignmentsOf,
  intuneDefinitionOf,
  intuneDefinitionsOf,
  LAN,
  LINH,
  MANAGED_ALL,
  mdmArgs,
  membersOf,
  MINH,
  PIM_ELIGIBILITY,
  PIM_POLICY,
  STAFF_SG,
  TUAN,
} from './infraRolesHarness';

/**
 * DRK-2829 §5 — the MDM roles component (`MDMRoles`): groups 5, 6 and 7, the Intune custom role
 * `custom-mdm-help-desk-operator`, the 4 Intune role assignments, PIM, members and owners.
 * Brief DRK-2837 rules R1, R4–R9; input domain D3, D6, D7.
 */

const CUSTOM_ROLE = 'custom-mdm-help-desk-operator';

describe('MDMRoles', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new
  describe('Scenario Outline: Every group is created role-assignable with its fixed name', () => {
    test.each([G.helpdesk, G.engineer, G.admin])('MDM — %s', async (group) => {
      const { captured } = await deploy('MDMRoles', mdmArgs());

      expectFixedGroup(captured, group);
    });
  });

  // @new
  test('Scenario: The helpdesk Intune role has no destructive action', async () => {
    const { captured } = await deploy('MDMRoles', mdmArgs());
    const actions: string[] = intuneDefinitionOf(captured, CUSTOM_ROLE).inputs.allowedResourceActions;

    // every Help Desk Operator permission (96) but the 4 it holds of the 5 excluded ones
    expect(HELP_DESK_OPERATOR_ACTIONS).toHaveLength(96);
    expect([...actions].sort()).toEqual(HELP_DESK_OPERATOR_ACTIONS.filter((a) => !EXCLUDED_ACTIONS.includes(a)).sort());
    expect(actions).toHaveLength(92);
    // not remote Wipe, remote Retire, Clean PC, managed app Wipe — nor managed device Delete
    EXCLUDED_ACTIONS.forEach((a) => expect(actions).not.toContain(a));
    expect(actions).not.toContain('Microsoft.Intune_ManagedDevices_Delete');
  });

  // @new
  describe('Scenario Outline: Intune roles are assigned to the right groups and scopes', () => {
    test.each([
      { role: CUSTOM_ROLE, admins: [G.helpdesk, G.engineer], scope: 'Staff-SG', scopeIds: [STAFF_SG] },
      { role: 'Policy and Profile Manager', admins: [G.engineer], scope: 'Managed-All', scopeIds: [MANAGED_ALL] },
      { role: 'Application Manager', admins: [G.engineer], scope: 'Managed-All', scopeIds: [MANAGED_ALL] },
      { role: 'Endpoint Security Manager', admins: [G.engineer], scope: 'Managed-All', scopeIds: [MANAGED_ALL] },
    ])('$role over $scope', async ({ role, admins, scopeIds }) => {
      const { captured } = await deploy('MDMRoles', mdmArgs());
      const roleId =
        role === CUSTOM_ROLE
          ? intuneDefinitionOf(captured, CUSTOM_ROLE).id
          : INTUNE_BUILT_IN[role as keyof typeof INTUNE_BUILT_IN];

      const assignment = intuneAssignmentOf(captured, roleId);
      expect([...assignment.members].sort()).toEqual(admins.map((g) => groupOf(captured, g).oid).sort());
      expect(assignment.resourceScopes).toEqual(scopeIds);
      expect(assignment.displayName).toMatch(/^custom-/);
      expect(intuneAssignmentsOf(captured)).toHaveLength(4);
    });
  });

  // D7: two scope groups are both in the assignment's scope.
  test('two scope groups are both covered', async () => {
    const { captured } = await deploy(
      'MDMRoles',
      mdmArgs({ supportScopeGroups: [STAFF_SG, 'staff-2-oid'], managedScopeGroups: [MANAGED_ALL, 'managed-2-oid'] }),
    );

    expect(intuneAssignmentOf(captured, intuneDefinitionOf(captured, CUSTOM_ROLE).id).resourceScopes).toEqual([
      STAFF_SG,
      'staff-2-oid',
    ]);
    Object.values(INTUNE_BUILT_IN).forEach((id) =>
      expect(intuneAssignmentOf(captured, id).resourceScopes).toEqual([MANAGED_ALL, 'managed-2-oid']),
    );
  });

  // @new
  test('Scenario: The Graph token never reaches Pulumi state', async () => {
    const { captured } = await deploy('MDMRoles', mdmArgs());
    const intune = [...intuneDefinitionsOf(captured), ...intuneAssignmentsOf(captured)];
    const keysOf = (value: unknown): string[] =>
      value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => [k, ...keysOf(v)]) : [];

    // the role definition and its 4 assignments
    expect(intune).toHaveLength(5);
    intune.forEach((r) => expect(keysOf(r.inputs).filter((k) => /token|secret|credential/i.test(k))).toEqual([]));
  });

  // @new
  test('Scenario Outline: A privileged group with no approver is refused — MDM, ROL INFRA MDM-ADMIN', async () => {
    const { error, captured } = await deployRefused('MDMRoles', mdmArgs({ enablePIM: true }));

    expect(error.message).toContain('ROL INFRA MDM-ADMIN');
    // refused at construction, before any child registers
    expect(captured.filter((c) => c.type.startsWith('azuread:') || c.type.startsWith('pulumi-nodejs:'))).toEqual([]);
  });

  // @new
  describe('Scenario Outline: Eligible members join through PIM', () => {
    test.each([
      { group: G.engineer, args: { engineer: { eligibleMembers: [MINH] } } },
      { group: G.admin, args: { admin: { eligibleMembers: [MINH] } } },
    ])('MDM — $group', async ({ group, args }) => {
      const { captured } = await deploy('MDMRoles', mdmArgs({ enablePIM: true, approvers: [LINH], ...args }));
      expectEligibleOnly(captured, group, MINH);
    });
  });

  // @new
  describe('Scenario Outline: With PIM off, privileged groups get no members and no PIM settings', () => {
    test.each([
      { group: G.engineer, args: { engineer: { eligibleMembers: [MINH] } } },
      { group: G.admin, args: { admin: { eligibleMembers: [MINH] } } },
    ])('MDM — $group', async ({ group, args }) => {
      const { captured } = await deploy('MDMRoles', mdmArgs({ enablePIM: false, approvers: [LINH], ...args }));

      expect(membersOf(captured, groupOf(captured, group).oid)).toEqual([]);
      expect(ofType(captured, PIM_POLICY)).toEqual([]);
      expect(ofType(captured, PIM_ELIGIBILITY)).toEqual([]);
    });
  });

  // D3 (undefined = false, R8) and D4 "neither" with PIM off.
  test('enablePIM omitted: no PIM setting, no member on the privileged groups, and no approver is required', async () => {
    const { captured } = await deploy(
      'MDMRoles',
      mdmArgs({ engineer: { eligibleMembers: [MINH] }, admin: { eligibleMembers: [MINH] } }),
    );

    expect(membersOf(captured, groupOf(captured, G.engineer).oid)).toEqual([]);
    expect(membersOf(captured, groupOf(captured, G.admin).oid)).toEqual([]);
    expect(ofType(captured, PIM_POLICY)).toEqual([]);
    expect(ofType(captured, PIM_ELIGIBILITY)).toEqual([]);
  });

  // @new
  test('Scenario Outline: Standing members are added as named — MDM, ROL INFRA MDM-HELPDESK', async () => {
    const { captured } = await deploy('MDMRoles', mdmArgs({ helpdesk: { members: [TUAN] } }));

    expect(membersOf(captured, groupOf(captured, G.helpdesk).oid)).toEqual([TUAN]);
  });

  // @new
  describe('Scenario Outline: Owners are added to every group of the component', () => {
    test.each([G.helpdesk, G.engineer, G.admin])('MDM — %s', async (group) => {
      const { captured } = await deploy('MDMRoles', mdmArgs({ owners: [LAN] }));

      expect(groupOf(captured, group).inputs.owners).toEqual([LAN]);
    });
  });
});
