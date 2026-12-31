import { dropExitListenerHooks, quietStackHooks, withStack } from '../testUtils/pulumiMocks';
import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';
import { drain, groupOidState } from '../testUtils/roleHarness';
import {
  deployRefused,
  GROUP,
  infraArgs,
  LINH,
  mdmArgs,
  MEMBER,
  MINH,
  PIM_POLICY,
  QUAN,
  sreArgs,
  TUAN,
} from './infraRolesHarness';

/**
 * DRK-2838 Build — the resource options and tree of the Infra roles component that the spec scenarios do not reach:
 * every child sits under the component, names are unique, groups survive membership drift, and eligible members can
 * be permanent.
 */

async function deployInfra() {
  let spy!: ReturnType<typeof captureResourceParents>;
  const { azAd, captured } = withStack(
    'dev',
    () => {
      spy = captureResourceParents();
      return { azAd: require('../../src/azAd') };
    },
    groupOidState,
  );
  const roles = new azAd.InfraRoles(
    'roles',
    infraArgs({
      enablePIM: true,
      approvers: [LINH],
      sre: { subscriptions: [{ id: 'sub-1', isPrd: true }], reader: { members: [TUAN] } },
      mdm: { supportScopeGroups: ['s'], managedScopeGroups: ['m'], engineer: { eligibleMembers: [MINH] } },
    }),
  );
  let seen = -1;
  while (seen !== captured.length) {
    seen = captured.length;
    await drain();
  }
  spy.restore();
  return { roles, registered: spy.captured, captured };
}

const ancestors = (r: RegisteredResource, all: RegisteredResource[]) => {
  const chain: string[] = [];
  for (let p = r.parent; p; p = all.find((x) => x.res === p)?.parent) chain.push(all.find((x) => x.res === p)!.type);
  return chain;
};

describe('InfraRoles — resource options', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test('the SRE and MDM components sit under InfraRoles, and every other resource under one of them', async () => {
    const { registered } = await deployInfra();
    const types = registered.map((r) => r.type);

    expect(types).toEqual(
      expect.arrayContaining(['drunk:azure:InfraRoles', 'drunk:azure:AzSRERoles', 'drunk:azure:MDMRoles']),
    );
    registered
      .filter((r) => r.type !== 'drunk:azure:InfraRoles')
      .forEach((r) => expect([r.type, ancestors(r, registered).pop()]).toEqual([r.type, 'drunk:azure:InfraRoles']));
    registered
      .filter((r) => !r.type.startsWith('drunk:azure:') || r.type === 'drunk:azure:RoleAssignment')
      .forEach((r) =>
        expect(ancestors(r, registered)).toEqual(
          expect.arrayContaining([expect.stringMatching(/^drunk:azure:(AzSRERoles|MDMRoles)$/)]),
        ),
      );
  });

  test('no two resources share a type and name', async () => {
    const { registered } = await deployInfra();
    const keys = registered.map((r) => `${r.type}::${r.name}`);

    expect(keys.length).toBeGreaterThan(40);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test('groups refuse duplicate names, ignore membership drift and are replaced delete-first', async () => {
    const { registered, captured } = await deployInfra();
    const groups = registered.filter((r) => r.type === GROUP);

    expect(groups).toHaveLength(8);
    groups.forEach((g) => {
      expect(g.opts).toEqual(expect.objectContaining({ ignoreChanges: ['members'], deleteBeforeReplace: true }));
      expect(g.props.preventDuplicateNames).toBe(true);
    });
    const members = registered.filter((r) => r.type === MEMBER);
    expect(members).toHaveLength(1);
    expect(members[0].opts.deleteBeforeReplace).toBe(true);
    expect(captured.filter((c) => c.type === PIM_POLICY)).toHaveLength(4);
    captured
      .filter((c) => c.type === PIM_POLICY)
      .forEach((p) => expect(p.inputs.eligibleAssignmentRules).toEqual({ expirationRequired: false }));
  });

  test('getOutputs returns both sets of groups', async () => {
    const { roles } = await deployInfra();

    expect(roles.getOutputs()).toEqual({ sre: roles.sre, mdm: roles.mdm });
    expect(Object.keys(roles.sre)).toEqual([
      'reader',
      'nonProdOperator',
      'prodOperator',
      'platformAdmin',
      'auditReader',
    ]);
    expect(Object.keys(roles.mdm)).toEqual(['helpdesk', 'engineer', 'admin']);
  });

  // R7, rework round 1: the MDM admin approver check must not wait until the SRE groups are registered.
  test('PIM on with only an SRE own approver refuses before either child registers', async () => {
    const { error, captured } = await deployRefused(
      'InfraRoles',
      infraArgs({ enablePIM: true, sre: sreArgs({ platformAdmin: { approvers: [QUAN] } }), mdm: mdmArgs() }),
    );

    expect(error.message).toContain('ROL INFRA MDM-ADMIN');
    expect(captured.map((c) => c.type)).toEqual(['drunk:azure:InfraRoles']);
  });
});
