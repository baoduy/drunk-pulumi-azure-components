import { Captured, dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { ofType } from '../testUtils/roleHarness';
import {
  deploy,
  deployRefused,
  DIRECTORY_ROLE,
  expectNoChildResource,
  expectScopedTo,
  expectScopeRefusal,
  expectTenantWide,
  GROUP,
  HELP_DESK_ROLE,
  infraArgs,
  intuneAssignmentsOf,
  intuneDefinitionOf,
  LINH,
  mdmArgs,
  mdmAssignmentsOf,
  PIM_ELIGIBILITY,
  PIM_POLICY,
  ScopeField,
  SG_ALL_STAFF,
  SG_INTUNE_DEVICES,
} from './infraRolesHarness';

/**
 * DRK-2967 §5 — MDM roles without scope groups: a scope group list left out makes its Intune role assignments cover
 * all devices and all licensed users; an empty one is refused, naming its field. One test per scenario (row), named
 * after it. Brief DRK-2969 rules R1–R4, input domain D1–D9. The Entra ID resources rows are in
 * `__tests__/EntraIDResources.infra.test.ts`.
 */

const BOTH_LISTS = { supportScopeGroups: [SG_ALL_STAFF], managedScopeGroups: [SG_INTUNE_DEVICES] };

/** Each registration of `type` as `{ name, inputs }`, by resource name. */
const registrationsOf = (captured: Captured[], ...types: string[]) =>
  captured
    .filter((c) => types.includes(c.type))
    .map(({ type, name, inputs }) => ({ type, name, inputs }))
    .sort((a, b) => `${a.type} ${a.name}`.localeCompare(`${b.type} ${b.name}`));

/** Each Intune role assignment's resource name with its role and members: what a replace would be keyed on. */
const assignmentIdentities = (captured: Captured[]) =>
  intuneAssignmentsOf(captured)
    .map((c) => ({ name: c.name, roleDefinitionId: c.inputs.roleDefinitionId, members: c.inputs.members }))
    .sort((a, b) => a.name.localeCompare(b.name));

describe('MDMRoles — scope group lists left out (DRK-2967)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new
  test('Scenario: Both lists left out make every MDM assignment tenant-wide', async () => {
    const { captured } = await deploy('MDMRoles', {});

    const { helpdesk, builtIn } = mdmAssignmentsOf(captured);
    expectTenantWide(helpdesk);
    expect(builtIn).toHaveLength(3);
    builtIn.forEach(expectTenantWide);
  });

  // @new
  test('Scenario: Support groups given, managed groups left out', async () => {
    const { captured } = await deploy('MDMRoles', { supportScopeGroups: [SG_ALL_STAFF] });

    const { helpdesk, builtIn } = mdmAssignmentsOf(captured);
    expectScopedTo(helpdesk, [SG_ALL_STAFF]);
    builtIn.forEach(expectTenantWide);
  });

  // @new
  test('Scenario: Managed groups given, support groups left out', async () => {
    const { captured } = await deploy('MDMRoles', { managedScopeGroups: [SG_INTUNE_DEVICES] });

    const { helpdesk, builtIn } = mdmAssignmentsOf(captured);
    expectTenantWide(helpdesk);
    builtIn.forEach((a) => expectScopedTo(a, [SG_INTUNE_DEVICES]));
  });

  // @new
  describe('Scenario Outline: An empty scope group list is refused and names its field', () => {
    test.each([
      { entryPoint: 'the MDM roles', list: 'support', field: 'supportScopeGroups' },
      { entryPoint: 'the MDM roles', list: 'managed', field: 'managedScopeGroups' },
      { entryPoint: 'the infra roles', list: 'support', field: 'supportScopeGroups' },
      { entryPoint: 'the infra roles', list: 'managed', field: 'managedScopeGroups' },
    ] as const)('$entryPoint — $list', async ({ entryPoint, field }) => {
      const mdm = mdmArgs({ [field]: [] });
      const { error, captured } =
        entryPoint === 'the MDM roles'
          ? await deployRefused('MDMRoles', mdm)
          : await deployRefused('InfraRoles', infraArgs({ mdm }));

      expectScopeRefusal(error, field);
      // refused at construction, before any child registers — never tenant-wide
      expectNoChildResource(captured);
    });
  });

  // D3, D7: a JavaScript caller's `null` list is refused like an empty one — never tenant-wide (R3).
  test.each(['supportScopeGroups', 'managedScopeGroups'] as ScopeField[])(
    'a null %s is refused and names its field',
    async (field) => {
      const { error, captured } = await deployRefused('MDMRoles', mdmArgs({ [field]: null }));

      expectScopeRefusal(error, field);
      expectNoChildResource(captured);
    },
  );

  // @new — the infra roles row; the Entra ID resources row is in EntraIDResources.infra.test.ts.
  test('Scenario Outline: Lists left out work through every entry point — the infra roles', async () => {
    const { captured } = await deploy('InfraRoles', infraArgs({ mdm: {} }));

    const { helpdesk, builtIn } = mdmAssignmentsOf(captured);
    [helpdesk, ...builtIn].forEach(expectTenantWide);
  });

  // @new — the spec's 2 managed rows plus the spec-gate's 2 support rows. The mock engine keeps no state, so "one
  // deploy, nothing recreated" is proven by deploying the before and the after settings: the same resource names, roles
  // and members for the 4 assignments (the provider replaces an assignment only on a new role), and identical groups
  // and Entra role assignments.
  describe('Scenario Outline: An existing stack switches scope in one deploy', () => {
    const LEFT_OUT = 'the list left out';
    test.each([
      { list: 'managed', before: 'the group "SG Intune Devices"', after: LEFT_OUT, group: SG_INTUNE_DEVICES },
      { list: 'managed', before: LEFT_OUT, after: 'the group "SG Intune Devices"', group: SG_INTUNE_DEVICES },
      { list: 'support', before: 'the group "SG All Staff"', after: LEFT_OUT, group: SG_ALL_STAFF },
      { list: 'support', before: LEFT_OUT, after: 'the group "SG All Staff"', group: SG_ALL_STAFF },
    ] as const)('$list: $before → $after', async ({ list, before, after, group }) => {
      // the other list stays given, so only this list's assignments may move
      const settings = (state: string) =>
        list === 'managed'
          ? { supportScopeGroups: [SG_ALL_STAFF], ...(state === LEFT_OUT ? {} : { managedScopeGroups: [group] }) }
          : { managedScopeGroups: [SG_INTUNE_DEVICES], ...(state === LEFT_OUT ? {} : { supportScopeGroups: [group] }) };
      const first = (await deploy('MDMRoles', settings(before))).captured;
      const second = (await deploy('MDMRoles', settings(after))).captured;

      // this list's assignments: before, and after the deploy
      const split = (c: Captured[]) => {
        const { helpdesk, builtIn } = mdmAssignmentsOf(c);
        return list === 'managed' ? { switched: builtIn, kept: [helpdesk] } : { switched: [helpdesk], kept: builtIn };
      };
      const expectCovers = (assignments: unknown[], state: string) =>
        assignments.forEach((a) => (state === LEFT_OUT ? expectTenantWide(a) : expectScopedTo(a, [group])));
      expectCovers(split(first).switched, before);
      expectCovers(split(second).switched, after);
      // the other list's assignments do not move (R1)
      expect(split(second).kept).toEqual(split(first).kept);

      // updated in place: same names, roles and members (R4)
      expect(assignmentIdentities(second)).toEqual(assignmentIdentities(first));
      // no MDM group and no Entra role assignment is deleted or recreated: 3 groups, 10 Entra role assignments
      const groupsAndRoles = (c: Captured[]) => registrationsOf(c, GROUP, DIRECTORY_ROLE);
      expect(groupsAndRoles(first)).toHaveLength(13);
      expect(groupsAndRoles(second)).toEqual(groupsAndRoles(first));
    });
  });

  // @existing — green before the change: given lists keep today's inputs, with no scope type key (R2).
  test('Scenario: A caller who gives both lists sees no change', async () => {
    const { captured } = await deploy('MDMRoles', BOTH_LISTS);

    const assignments = intuneAssignmentsOf(captured).map(({ name, inputs }) => ({
      name,
      keys: Object.keys(inputs).sort(),
      resourceScopes: inputs.resourceScopes,
    }));
    const todays = ['__provider', 'displayName', 'members', 'resourceScopes', 'roleDefinitionId'];
    expect(assignments.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      {
        name: 'csp:IntuneRoleAssignments:roles-mdmroles-custom-mdm-application-manager',
        keys: todays,
        resourceScopes: [SG_INTUNE_DEVICES],
      },
      {
        name: 'csp:IntuneRoleAssignments:roles-mdmroles-custom-mdm-endpoint-security-manager',
        keys: todays,
        resourceScopes: [SG_INTUNE_DEVICES],
      },
      {
        name: 'csp:IntuneRoleAssignments:roles-mdmroles-custom-mdm-help-desk-operator',
        keys: todays,
        resourceScopes: [SG_ALL_STAFF],
      },
      {
        name: 'csp:IntuneRoleAssignments:roles-mdmroles-custom-mdm-policy-and-profile-manager',
        keys: todays,
        resourceScopes: [SG_INTUNE_DEVICES],
      },
    ]);
  });

  // @existing — "as today" is the same component deployed with both lists in the same harness.
  test('Scenario: Groups, Entra roles, the helpdesk role and PIM do not change', async () => {
    const pimOn = { enablePIM: true, approvers: [LINH] };
    const withoutScopes = (await deploy('MDMRoles', pimOn)).captured;
    const today = (await deploy('MDMRoles', { ...pimOn, ...BOTH_LISTS })).captured;

    const unchanged = (c: Captured[]) => registrationsOf(c, GROUP, DIRECTORY_ROLE, PIM_POLICY, PIM_ELIGIBILITY);
    // 3 groups, 10 Entra role assignments, member and owner PIM policies of the 2 PIM groups
    expect(ofType(today, PIM_POLICY)).toHaveLength(4);
    expect(unchanged(withoutScopes)).toEqual(unchanged(today));
    expect(intuneDefinitionOf(withoutScopes, HELP_DESK_ROLE).inputs).toEqual(
      intuneDefinitionOf(today, HELP_DESK_ROLE).inputs,
    );
  });
});
