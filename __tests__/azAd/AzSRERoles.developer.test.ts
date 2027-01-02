import { Captured, dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { ofType, roleAssignmentsOf } from '../testUtils/roleHarness';
import {
  AZURE_ASSIGNMENT,
  azureRolesOf,
  azureRolesWithKeyReadOf,
  deploy,
  deployWith,
  eligibilitiesOf,
  entraIds,
  entraRolesOf,
  G,
  GROUP,
  groupOf,
  KEY_READ_ROLE,
  keyReadRoleOf,
  LAN,
  LINH,
  mdmArgs,
  membersOf,
  MINH,
  pimPoliciesOf,
  ROLE_DEFINITION,
  scopeOf,
  TUAN,
} from './infraRolesHarness';

/**
 * DRK-3005 §5 — the opt-in infrastructure-as-code developer group of the SRE roles (`AzSRERoles`), on its own and
 * through the Infra roles and Entra ID resources components. One test per scenario, named after it.
 * Brief DRK-3007 rules R1–R4, input domain D1–D6. Groups are found by display name; the custom key-read role is the
 * one `RoleDefinition` these components register.
 */

const DEVELOPER = 'ROL INFRA AS CODE AZ-DEVELOPER';
const IAC_DEV_1 = 'iac-dev-1';
const SUB_DEV = { id: 'sub-dev', isPrd: false };
const SUB_TEST = { id: 'sub-test', isPrd: false };
const SUB_PRD = { id: 'sub-prd', isPrd: true };

/** Spec §3: the 5 roles the group holds on each non-prod subscription, sorted as the harness returns them. */
const DEVELOPER_ROLES = [
  'Reader',
  KEY_READ_ROLE,
  'Key Vault Secrets User',
  'Azure Kubernetes Service Cluster User Role',
  'Azure Kubernetes Service RBAC Reader',
].sort();

/** Brief R3: the one key-read action of each service the custom role covers. */
const KEY_READ_ACTIONS: Record<string, string> = {
  Redis: 'Microsoft.Cache/redis/listKeys/action',
  'Managed Redis': 'Microsoft.Cache/redisEnterprise/databases/listKeys/action',
  'App Configuration': 'Microsoft.AppConfiguration/configurationStores/ListKeys/action',
  SignalR: 'Microsoft.SignalRService/SignalR/listkeys/action',
  Storage: 'Microsoft.Storage/storageAccounts/listkeys/action',
  'Service Bus': 'Microsoft.ServiceBus/namespaces/authorizationRules/listkeys/action',
  'AI Search': 'Microsoft.Search/searchServices/listQueryKeys/action',
};

/** Built-in roles that let a holder change resources or get a cluster's admin credentials. */
const ADMIN_ROLES = ['Owner', 'Contributor', 'Azure Kubernetes Service Cluster Admin Role'];

const READ_SET = ['Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Reader', 'Reader'];
const OPERATE_SET = ['Azure Kubernetes Service RBAC Cluster Admin', 'Contributor', 'Key Vault Secrets Officer'];

const developer = (members?: string[]) => ({ infraAsCodeDeveloper: members ? { members } : {} });
const sre = (subscriptions: object[], args: object = {}) => ({ subscriptions, ...args });

/** The group holds the 5 developer roles on "sub-dev", with "iac-dev-1" as its only standing member. */
function expectDeveloperGroupOnDev(captured: Captured[]) {
  const { oid } = groupOf(captured, DEVELOPER);
  expect(membersOf(captured, oid)).toEqual([IAC_DEV_1]);
  expect(azureRolesWithKeyReadOf(captured, oid, scopeOf(SUB_DEV))).toEqual(DEVELOPER_ROLES);
  ofType(captured, AZURE_ASSIGNMENT)
    .filter((c) => c.inputs.principalId === oid)
    .forEach((c) => expect(c.inputs.principalType).toBe('Group'));
  return oid;
}

/** Every action of the custom key-read role's permission blocks, sorted. */
function keyReadActionsOf(captured: Captured[]) {
  const { permissions } = keyReadRoleOf(captured).inputs;
  expect(permissions).toHaveLength(1);
  return [...permissions[0].actions].sort();
}

/** Each cloud resource (not the package's components, whose inputs echo their args) as one comparable string. */
const registrationsOf = (captured: Captured[]) =>
  captured
    .filter((c) => !c.type.startsWith('drunk:'))
    .map(({ type, name, inputs }) => JSON.stringify({ type, name, inputs }));

describe('AzSRERoles — infrastructure-as-code developer group (DRK-3005)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new
  test('Scenario: Developer group gets preview roles on the non-prod subscription', async () => {
    // D6: PIM on for the component still leaves the developer group with standing members and no PIM
    const { captured } = await deploy(
      'AzSRERoles',
      sre([SUB_DEV, SUB_PRD], { enablePIM: true, approvers: [LINH], ...developer([IAC_DEV_1]) }),
    );

    const oid = expectDeveloperGroupOnDev(captured);
    expect(eligibilitiesOf(captured, oid)).toEqual([]);
    expect(pimPoliciesOf(captured, oid)).toEqual([]);
    expect(entraRolesOf(captured, oid)).toEqual([]);
  });

  // @new
  test('Scenario: Developer group gets nothing on production', async () => {
    const { captured } = await deploy('AzSRERoles', sre([SUB_DEV, SUB_PRD], developer([IAC_DEV_1])));
    const { oid } = groupOf(captured, DEVELOPER);

    expect(azureRolesWithKeyReadOf(captured, oid, scopeOf(SUB_PRD))).toEqual([]);
    // presence sibling: the same group does hold its roles on the non-prod subscription
    expect(azureRolesWithKeyReadOf(captured, oid, scopeOf(SUB_DEV))).toEqual(DEVELOPER_ROLES);
    // the custom role cannot even be assigned on production
    expect(keyReadRoleOf(captured).inputs.assignableScopes).toEqual([scopeOf(SUB_DEV)]);
  });

  // @new
  describe('Scenario Outline: Custom key-read role allows reading keys only', () => {
    test.each(Object.keys(KEY_READ_ACTIONS))('%s', async (service) => {
      const { captured } = await deploy('AzSRERoles', sre([SUB_DEV], developer([IAC_DEV_1])));
      const { permissions } = keyReadRoleOf(captured).inputs;

      expect(keyReadActionsOf(captured)).toContain(KEY_READ_ACTIONS[service]);
      // no create, change or delete action: exactly the 7 key-read actions, no wildcard, no data action
      expect(keyReadActionsOf(captured)).toEqual(Object.values(KEY_READ_ACTIONS).sort());
      keyReadActionsOf(captured).forEach((action) => expect(action).not.toMatch(/\*|\/write$|\/delete$/i));
      expect(permissions[0].notActions ?? []).toEqual([]);
      expect(permissions[0].dataActions ?? []).toEqual([]);
      expect(permissions[0].notDataActions ?? []).toEqual([]);
    });
  });

  // @new
  test('Scenario: Developer group holds no write right', async () => {
    const { captured } = await deploy('AzSRERoles', sre([SUB_DEV], developer([IAC_DEV_1])));
    const { oid } = groupOf(captured, DEVELOPER);

    expect(azureRolesWithKeyReadOf(captured, oid, scopeOf(SUB_DEV))).toEqual(DEVELOPER_ROLES);
    // on any scope at all
    azureRolesWithKeyReadOf(captured, oid).forEach((role) => expect(DEVELOPER_ROLES).toContain(role));
    ADMIN_ROLES.forEach((role) => expect(azureRolesWithKeyReadOf(captured, oid)).not.toContain(role));
    keyReadActionsOf(captured).forEach((action) => expect(action).not.toMatch(/listClusterAdminCredential/i));
  });

  // @new
  describe('Scenario: Only production subscriptions', () => {
    // D2: an entry with no member list and one with an empty list both mean "no members"
    test.each([
      { entry: 'no members given', infraAsCodeDeveloper: {} },
      { entry: 'an empty member list', infraAsCodeDeveloper: { members: [] } },
    ])('developer entry with $entry', async ({ infraAsCodeDeveloper }) => {
      const { captured } = await deploy('AzSRERoles', sre([SUB_PRD], { infraAsCodeDeveloper }));
      const { oid } = groupOf(captured, DEVELOPER);

      expect(membersOf(captured, oid)).toEqual([]);
      expect(azureRolesWithKeyReadOf(captured, oid)).toEqual([]);
      expect(ofType(captured, ROLE_DEFINITION)).toEqual([]);
    });
  });

  // @new
  test('Scenario: Subscription removed from the list', async () => {
    const first = await deploy('AzSRERoles', sre([SUB_DEV, SUB_TEST], developer([IAC_DEV_1])));
    const firstOid = groupOf(first.captured, DEVELOPER).oid;
    // presence sibling: the first deploy does grant the roles on "sub-test"
    expect(azureRolesWithKeyReadOf(first.captured, firstOid, scopeOf(SUB_TEST))).toEqual(DEVELOPER_ROLES);
    expect([...keyReadRoleOf(first.captured).inputs.assignableScopes].sort()).toEqual(
      [scopeOf(SUB_DEV), scopeOf(SUB_TEST)].sort(),
    );

    const again = await deploy('AzSRERoles', sre([SUB_DEV], developer([IAC_DEV_1])));
    const { oid } = groupOf(again.captured, DEVELOPER);

    expect(azureRolesWithKeyReadOf(again.captured, oid, scopeOf(SUB_TEST))).toEqual([]);
    expect(keyReadRoleOf(again.captured).inputs.assignableScopes).toEqual([scopeOf(SUB_DEV)]);
    // "sub-dev" keeps its roles under the same resources, so nothing there is replaced
    expect(azureRolesWithKeyReadOf(again.captured, oid, scopeOf(SUB_DEV))).toEqual(DEVELOPER_ROLES);
    const onDev = (captured: Captured[], groupOid: string) =>
      ofType(captured, AZURE_ASSIGNMENT)
        .filter((c) => c.inputs.principalId === groupOid && c.inputs.scope === scopeOf(SUB_DEV))
        .map((c) => c.name)
        .sort();
    expect(onDev(again.captured, oid)).toEqual(onDev(first.captured, firstOid));
  });

  // @existing
  test('Scenario: Developer entry left out', async () => {
    const { pulumi, result, captured } = await deploy('AzSRERoles', sre([SUB_DEV]));

    expect(
      ofType(captured, GROUP)
        .map((c) => c.inputs.displayName)
        .sort(),
    ).toEqual([G.reader, G.nonProdOperator, G.prodOperator, G.platformAdmin, G.auditReader].sort());
    expect(ofType(captured, ROLE_DEFINITION)).toEqual([]);
    // no new assignment: reader 3, non-prod operator 3, platform admin 1 and audit reader 1 on "sub-dev"
    expect(roleAssignmentsOf(captured)).toHaveLength(8);
    expect(ofType(captured, AZURE_ASSIGNMENT)).toHaveLength(8);
    expect(result.infraAsCodeDeveloper).toBeUndefined();
    const outputs = await pulumi.output(result.getOutputs()).promise();
    expect(outputs.infraAsCodeDeveloper).toBeUndefined();
  });

  // @new
  test('Scenario: Developer group is returned with the other SRE groups', async () => {
    const { pulumi, result, captured } = await deploy('AzSRERoles', sre([SUB_DEV], developer([IAC_DEV_1])));
    const out = (group: string) => ({ objectId: groupOf(captured, group).oid, displayName: group });

    const outputs = await pulumi.output(result.getOutputs()).promise();
    expect(outputs).toEqual({
      reader: out(G.reader),
      nonProdOperator: out(G.nonProdOperator),
      prodOperator: out(G.prodOperator),
      platformAdmin: out(G.platformAdmin),
      auditReader: out(G.auditReader),
      infraAsCodeDeveloper: out(DEVELOPER),
    });
    expect(await pulumi.output(result.infraAsCodeDeveloper).promise()).toEqual(out(DEVELOPER));
  });

  // @new
  describe('Scenario Outline: Same group through the wrapping components', () => {
    const sreWithDeveloper = sre([SUB_DEV], developer([IAC_DEV_1]));
    test.each([
      {
        component: 'the Infra roles',
        build: (azAd: any) => new azAd.InfraRoles('roles-infraroles', { sre: sreWithDeveloper }),
        sreOutputs: (outputs: any) => outputs.sre,
      },
      {
        component: 'the Entra ID resources',
        build: () =>
          new (require('../../src/EntraIDResources').EntraIDResources)('infra-entra', {
            infraRoles: { sre: sreWithDeveloper },
          }),
        sreOutputs: (outputs: any) => outputs.infraRoles.sre,
      },
    ])('$component', async ({ build, sreOutputs }) => {
      const { pulumi, result, captured, error } = await deployWith(build);
      if (error) throw error;

      const oid = expectDeveloperGroupOnDev(captured);
      const outputs = await pulumi.output(result.getOutputs()).promise();
      expect(sreOutputs(outputs).infraAsCodeDeveloper).toEqual({ objectId: oid, displayName: DEVELOPER });
    });
  });

  // @existing
  describe('Scenario Outline: Existing Infra groups are unchanged', () => {
    const infra = (entry: object) => ({
      sre: sre([SUB_DEV, SUB_PRD], { reader: { members: [TUAN] }, nonProdOperator: { members: [MINH] }, ...entry }),
      mdm: mdmArgs({ helpdesk: { members: [LAN] } }),
    });
    // The 8 groups as they are before this change: members, Entra roles, Azure roles on "sub-dev" and on "sub-prd".
    const BEFORE = [
      { group: G.reader, members: [TUAN], entra: entraIds('Security Reader'), dev: READ_SET, prd: READ_SET },
      { group: G.nonProdOperator, members: [MINH], entra: [], dev: OPERATE_SET, prd: [] },
      { group: G.prodOperator, members: [], entra: entraIds('Security Operator'), dev: [], prd: OPERATE_SET },
      {
        group: G.platformAdmin,
        members: [],
        entra: entraIds('Security Administrator'),
        dev: ['Owner'],
        prd: ['Owner'],
      },
      { group: G.auditReader, members: [], entra: entraIds('Global Reader'), dev: ['Reader'], prd: ['Reader'] },
      {
        group: G.helpdesk,
        members: [LAN],
        entra: entraIds('Helpdesk Administrator', 'Authentication Administrator'),
        dev: [],
        prd: [],
      },
      {
        group: G.engineer,
        members: [],
        entra: entraIds('Cloud Device Administrator', 'Authentication Administrator', 'Security Reader'),
        dev: [],
        prd: [],
      },
      {
        group: G.admin,
        members: [],
        entra: entraIds(
          'Intune Administrator',
          'Cloud Device Administrator',
          'Security Reader',
          'User Administrator',
          'Authentication Administrator',
        ),
        dev: [],
        prd: [],
      },
    ];

    test.each([
      { entry: 'given', args: developer([IAC_DEV_1]) },
      { entry: 'left out', args: {} },
    ])('$entry', async ({ args }) => {
      const { captured } = await deploy('InfraRoles', infra(args));

      BEFORE.forEach(({ group, members, entra, dev, prd }) => {
        const { oid } = groupOf(captured, group);
        expect({ group, members: membersOf(captured, oid) }).toEqual({ group, members });
        expect({ group, entra: entraRolesOf(captured, oid) }).toEqual({ group, entra });
        expect({ group, dev: azureRolesOf(captured, oid, scopeOf(SUB_DEV)) }).toEqual({ group, dev });
        expect({ group, prd: azureRolesOf(captured, oid, scopeOf(SUB_PRD)) }).toEqual({ group, prd });
        expect({ group, all: azureRolesOf(captured, oid) }).toEqual({ group, all: [...dev, ...prd].sort() });
      });

      // every cloud resource of the deploy without the entry is registered unchanged, and nothing added touches the 8 groups
      const without = await deploy('InfraRoles', infra({}));
      const registered = registrationsOf(captured);
      registrationsOf(without.captured).forEach((r) => expect(registered).toContain(r));
      const before = new Set(registrationsOf(without.captured));
      const oids = BEFORE.map(({ group }) => groupOf(captured, group).oid);
      registered
        .filter((r) => !before.has(r))
        .forEach((r) => oids.forEach((oid) => expect(r).not.toContain(`"${oid}"`)));
    });
  });
});
