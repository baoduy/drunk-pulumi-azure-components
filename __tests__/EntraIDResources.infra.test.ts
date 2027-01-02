import { asSecret, Captured, dropExitListenerHooks, quietStackHooks } from './testUtils/pulumiMocks';
import { ofType } from './testUtils/roleHarness';
import {
  deployWith,
  entraIds,
  entraRolesOf,
  expectScopeRefusal,
  expectTenantWide,
  G,
  groupOf,
  infraArgs,
  mdmArgs,
  mdmAssignmentsOf,
  pimPolicyOf,
} from './azAd/infraRolesHarness';

/**
 * DRK-2863 §5 — infra roles and Pulumi deployers on the Entra ID resources component. One test per scenario,
 * named after it. Stack "dev" deploys to subscription "sub-a" in tenant "tenant-dev"; the mocks give every resource
 * the object id `<resource name>_oid`, the client id `<resource name>_client` and the id `<resource name>_id`.
 * "The same as on their own" is checked against the standalone component deployed in the same harness (brief R3).
 */

const ENTRA_RESOURCES = 'drunk:azure:EntraIDResources';
const APP = 'azuread:index/application:Application';
const APP_PASSWORD = 'azuread:index/applicationPassword:ApplicationPassword';
const SP_PASSWORD = 'azuread:index/servicePrincipalPassword:ServicePrincipalPassword';
const FED = 'azuread:index/applicationFederatedIdentityCredential:ApplicationFederatedIdentityCredential';
const AZ_ROLE_ASSIGNMENT = 'azure-native:authorization:RoleAssignment';
const VAULT_SECRET = 'drunk:azure:VaultSecret';

const GRAPH = '00000003-0000-0000-c000-000000000000';
// The built-in Azure `Owner` role definition.
const OWNER_DEFINITION =
  /\/providers\/Microsoft\.Authorization\/roleDefinitions\/8e3af657-a8ff-443c-a75c-2fe8c4bcb635$/;
// DRK-2905 spec §3: the 8 Graph permissions of the Entra option (DRK-2850's Azure option) and the 4 of the Intune
// option, by app role id.
const ENTRA_IDS = [
  '1bfefb4e-e0b5-418b-a88f-73c46d2cc8e9',
  '62a82d76-70ea-41e2-9197-370581804d09',
  'dbaae8cf-10b5-4b86-a4a1-f871c94c6695',
  '06b708a9-e830-4db3-a914-8e69da51d44f',
  '7ab1d382-f21e-4acd-a863-ba3e13f7da61',
  '9e3f62cf-ca93-4989-b6ce-bf83c28f9fe8',
  'b38dcc4d-a239-4ed6-aa84-6c65b284f97c',
  '618b6020-bca8-4de6-99f6-ef445fa4d857',
].sort();
const INTUNE_IDS = [
  '9241abd9-d0e6-425a-bd4f-47ba86e767a4',
  '5ac13192-7ace-4fcf-b828-1a26f28068ee',
  '243333ab-4d21-40cb-a475-36241daa0842',
  'e330c4f0-4170-414e-a55a-2f022ec2b57b',
].sort();

const PLATFORM_LEADS = 'grp-platform-leads';
const PIM_REFUSAL =
  'ROL INFRA AZ-SRE-PLATFORM-ADMIN: PIM is on but no approver is given. Set its own approvers or the global approvers.';
// DRK-2905 spec §3: the refusal when all three deployer options resolve to off.
const ALL_OFF_REFUSAL =
  "InfraPulumiDeployer 'empty-deployer': enableAzureDeployment, enableEntraDeployment and enableIntuneDeployment are all off; turn on at least one.";

const vault = (name: string, rg: string) => ({ resourceGroupName: rg, resourceName: name, id: `${name}_id` });
const KV_DEV_INFRA = vault('kv-dev-infra', 'rg-dev-infra');
const KV_CI = vault('kv-ci', 'rg-ci');
const GITHUB_MAIN = {
  name: 'github-main',
  issuer: 'https://token.actions.githubusercontent.com',
  subject: 'repo:baoduy/infra:ref:refs/heads/main',
};

/** Mai's infra roles: PIM on, approved by "grp-platform-leads". */
const infraRolesWithApprover = () => infraArgs({ enablePIM: true, approvers: [PLATFORM_LEADS] });
const AZURE_DEPLOYER = {};
const INTUNE_DEPLOYER = { enableAzureDeployment: false, enableIntuneDeployment: true };

const mockIds = ({ name }: { name: string }) => ({ clientId: `${name}_client`, objectId: `${name}_oid` });
const KINDS = { [PLATFORM_LEADS]: 'Group' };

/** Deploys the Entra ID resources component `name` with `args`; returns the error that refused it, if any. */
const deployEntra = (name: string, args: import('../src/EntraIDResources').EntraIDResourcesArgs) =>
  deployWith((_azAd) => new (require('../src/EntraIDResources').EntraIDResources)(name, args), KINDS, mockIds);

/** Deploys standalone components through `build` in the same harness; fails the test if it throws. */
async function deployAlone(build: (azAd: typeof import('../src/azAd')) => unknown) {
  const d = await deployWith(build, KINDS, mockIds);
  if (d.error) throw d.error;
  return d;
}

/** Deploys the component and fails the test if it was refused. */
async function deployed(name: string, args: import('../src/EntraIDResources').EntraIDResourcesArgs) {
  const d = await deployEntra(name, args);
  if (d.error) throw d.error;
  return d;
}

/** Every registration but the Entra ID resources component itself, in a stable order. */
const childrenOf = (captured: Captured[]) =>
  captured
    .filter((c) => c.type !== ENTRA_RESOURCES)
    .map(({ type, name, inputs }) => ({ type, name, inputs }))
    .sort((a, b) => `${a.type} ${a.name}`.localeCompare(`${b.type} ${b.name}`));

/** Nothing but the Entra ID resources component itself reached the engine. */
const expectNothingCreated = (captured: Captured[]) => expect(captured.map((c) => c.type)).toEqual([ENTRA_RESOURCES]);

/** The Graph permission ids the deployer `key`'s application declares, sorted. */
function graphPermissionsOf(captured: Captured[], key: string) {
  const apps = ofType(captured, APP).filter((c) => c.name === `dev-${key}`);
  expect(apps).toHaveLength(1);
  const accesses = apps[0].inputs.requiredResourceAccesses;
  expect(accesses).toHaveLength(1);
  expect(accesses[0].resourceAppId).toBe(GRAPH);
  return accesses[0].resourceAccesses.map((a: { id: string; type: string }) => `${a.type}:${a.id}`).sort();
}

/** The deployer `key`'s application declares no API permission at all: not even an empty Graph entry. */
function expectNoApiPermission(captured: Captured[], key: string) {
  const apps = ofType(captured, APP).filter((c) => c.name === `dev-${key}`);
  expect(apps).toHaveLength(1);
  expect(apps[0].inputs.requiredResourceAccesses).toBeUndefined();
}

/** The Azure role assignments of the deployer `key`'s service principal, as `[name, scope]`; each must be Owner. */
function azureRolesOfDeployer(captured: Captured[], key: string) {
  const assignments = ofType(captured, AZ_ROLE_ASSIGNMENT).filter((c) => c.inputs.principalId === `${key}-sp_oid`);
  assignments.forEach((a) => expect(a.inputs.roleDefinitionId).toMatch(OWNER_DEFINITION));
  return assignments.map((a) => [a.name, a.inputs.scope]);
}

/** Each vault secret as `[name, vault name, value]`, sorted by name. */
const vaultSecretsOf = (captured: Captured[]) =>
  ofType(captured, VAULT_SECRET)
    .map((s) => [s.name, s.inputs.vaultInfo.resourceName, s.inputs.value])
    .sort(([a], [b]) => a.localeCompare(b));

const roles = (...ids: string[]) => ids.map((id) => `Role:${id}`).sort();

describe('EntraIDResources — infra roles and Pulumi deployers (DRK-2863)', () => {
  const ORIGINAL_CONFIG = process.env.PULUMI_CONFIG;
  beforeEach(() => {
    // azureEnv reads the subscription and tenant at module load; each deploy reloads the modules.
    process.env.PULUMI_CONFIG = JSON.stringify({
      'azure-native:config:subscriptionId': 'sub-a',
      'azure-native:config:tenantId': 'tenant-dev',
    });
  });
  afterEach(() => {
    if (ORIGINAL_CONFIG === undefined) delete process.env.PULUMI_CONFIG;
    else process.env.PULUMI_CONFIG = ORIGINAL_CONFIG;
  });
  quietStackHooks();
  dropExitListenerHooks();

  // @new
  test('Scenario: Infra roles declared on the component create the same groups as on their own', async () => {
    const { captured } = await deployed('infra-entra', { infraRoles: infraRolesWithApprover() });

    const entraRolesOfGroup = (group: string) => entraRolesOf(captured, groupOf(captured, group).oid);
    expect(entraRolesOfGroup(G.prodOperator)).toEqual(entraIds('Security Operator'));
    expect(entraRolesOfGroup(G.platformAdmin)).toEqual(entraIds('Security Administrator'));
    expect(entraRolesOfGroup(G.engineer)).toEqual(
      entraIds('Cloud Device Administrator', 'Authentication Administrator', 'Security Reader'),
    );
    expect(entraRolesOfGroup(G.admin)).toEqual(
      entraIds(
        'Intune Administrator',
        'Cloud Device Administrator',
        'Security Reader',
        'User Administrator',
        'Authentication Administrator',
      ),
    );
    // The member PIM policy of each PIM group: activation hours, and approval by "grp-platform-leads" where required.
    const memberPolicy = (group: string) => {
      const { maximumDuration, requireApproval, approvalStage } = pimPolicyOf(
        captured,
        groupOf(captured, group).oid,
        'member',
      ).activationRules;
      return {
        maximumDuration,
        requireApproval,
        approvers: approvalStage?.primaryApprovers?.map((a: any) => a.objectId),
      };
    };
    expect(memberPolicy(G.prodOperator)).toEqual({ maximumDuration: 'PT4H', requireApproval: false });
    expect(memberPolicy(G.platformAdmin)).toEqual({
      maximumDuration: 'PT2H',
      requireApproval: true,
      approvers: [PLATFORM_LEADS],
    });
    expect(memberPolicy(G.engineer)).toEqual({ maximumDuration: 'PT8H', requireApproval: false });
    expect(memberPolicy(G.admin)).toEqual({
      maximumDuration: 'PT2H',
      requireApproval: true,
      approvers: [PLATFORM_LEADS],
    });

    // Every group, role, policy and eligibility matches the infra roles component given the same options.
    const alone = await deployAlone((azAd) => new azAd.InfraRoles('infra-entra', infraRolesWithApprover()));
    expect(childrenOf(captured)).toEqual(childrenOf(alone.captured));
  });

  // @new
  test('Scenario: Infra roles refused on their own are refused on the component', async () => {
    const { error, captured } = await deployEntra('infra-entra', {
      groups: { ops: {} },
      infraRoles: infraArgs({ enablePIM: true }),
    });

    expect(error?.message).toBe(PIM_REFUSAL);
    expectNothingCreated(captured);

    // presence sibling: with an approver, the same declaration creates the group "ops" and the infra groups
    const accepted = await deployed('infra-entra', { groups: { ops: {} }, infraRoles: infraRolesWithApprover() });
    groupOf(accepted.captured, 'ROL DEV OPS');
    groupOf(accepted.captured, G.platformAdmin);
  });

  // @new
  test('Scenario: Two deployers keyed by name get their own permissions', async () => {
    const deployers = { 'infra-deployer': AZURE_DEPLOYER, 'mdm-deployer': INTUNE_DEPLOYER };
    const { captured } = await deployed('infra-entra', { pulumiDeployers: deployers });

    expect(azureRolesOfDeployer(captured, 'infra-deployer')).toEqual([
      ['infra-deployer-Owner', '/subscriptions/sub-a'],
    ]);
    expect(graphPermissionsOf(captured, 'infra-deployer')).toEqual(roles(...ENTRA_IDS));
    expect(azureRolesOfDeployer(captured, 'mdm-deployer')).toEqual([]);
    expect(graphPermissionsOf(captured, 'mdm-deployer')).toEqual(roles(...INTUNE_IDS));
    // Only the infra deployer holds an Azure role at all.
    expect(ofType(captured, AZ_ROLE_ASSIGNMENT)).toHaveLength(1);

    // Each deployer matches the deployer component given the same options.
    const alone = await deployAlone((azAd) => [
      new azAd.InfraPulumiDeployer('infra-deployer', AZURE_DEPLOYER),
      new azAd.InfraPulumiDeployer('mdm-deployer', INTUNE_DEPLOYER),
    ]);
    expect(childrenOf(captured)).toEqual(childrenOf(alone.captured));
  });

  // @new
  test('Scenario: A deployer refused on its own is refused on the component', async () => {
    const declaration = (deployers: Record<string, object>) => ({
      groups: { ops: {} },
      infraRoles: infraRolesWithApprover(),
      pulumiDeployers: deployers,
    });
    const { error, captured } = await deployEntra(
      'infra-entra',
      declaration({
        'infra-deployer': AZURE_DEPLOYER,
        'empty-deployer': { enableAzureDeployment: false, enableIntuneDeployment: false },
      }),
    );

    expect(error?.message).toBe(ALL_OFF_REFUSAL);
    // No group "ops", no infra group and no deployer identity, though they come before or beside the refused one.
    expectNothingCreated(captured);

    // presence sibling: without the refused deployer, the same declaration creates all three
    const accepted = await deployed('infra-entra', declaration({ 'infra-deployer': AZURE_DEPLOYER }));
    groupOf(accepted.captured, 'ROL DEV OPS');
    groupOf(accepted.captured, G.platformAdmin);
    expect(graphPermissionsOf(accepted.captured, 'infra-deployer')).toEqual(roles(...ENTRA_IDS));
  });

  // @new
  describe("Scenario Outline: A deployer's vault", () => {
    test.each([
      { vault: 'no vault of its own', own: {}, stored: 'kv-dev-infra' },
      { vault: 'its own vault "kv-ci"', own: { vaultInfo: KV_CI }, stored: 'kv-ci' },
    ])('$vault', async ({ own, stored }) => {
      const { captured } = await deployed('infra-entra', {
        vaultInfo: KV_DEV_INFRA,
        pulumiDeployers: { 'infra-deployer': { federatedCredentials: [GITHUB_MAIN], ...own } },
      });

      expect(vaultSecretsOf(captured)).toEqual([
        ['infra-deployer-client-id', stored, asSecret('dev-infra-deployer_client')],
        ['infra-deployer-principal-id', stored, asSecret('infra-deployer-sp_id')],
      ]);
      expect(ofType(captured, APP_PASSWORD)).toEqual([]);
      expect(ofType(captured, SP_PASSWORD)).toEqual([]);
      // presence sibling: the deployer signs in with its federated credential instead
      expect(ofType(captured, FED).map((c) => c.inputs.subject)).toEqual([GITHUB_MAIN.subject]);
    });
  });

  // @new
  test('Scenario: The component returns the infra roles groups', async () => {
    const { pulumi, result } = await deployed('infra-entra', { infraRoles: infraRolesWithApprover() });

    const outputs = await pulumi.output(result.getOutputs()).promise();
    // An infra group's resource name comes from its fixed display name, so its object id is `rol-<display name>_oid`.
    const group = (resource: string, displayName: string) => ({ objectId: `${resource}_oid`, displayName });
    expect(outputs.infraRoles).toEqual({
      sre: {
        reader: group('rol-infra-az-sre-reader', G.reader),
        nonProdOperator: group('rol-infra-az-sre-nonprod-operator', G.nonProdOperator),
        prodOperator: group('rol-infra-az-sre-prod-operator', G.prodOperator),
        platformAdmin: group('rol-infra-az-sre-platform-admin', G.platformAdmin),
        auditReader: group('rol-infra-sec-audit-reader', G.auditReader),
      },
      mdm: {
        helpdesk: group('rol-infra-mdm-helpdesk', G.helpdesk),
        engineer: group('rol-infra-mdm-engineer', G.engineer),
        admin: group('rol-infra-mdm-admin', G.admin),
      },
    });
  });

  // @new
  test('Scenario: Infra roles with only the SRE team create only the SRE groups', async () => {
    const { pulumi, result, captured } = await deployed('infra-entra', { infraRoles: infraArgs({ mdm: undefined }) });

    expect(captured.map((c) => c.type)).not.toContain('drunk:azure:MDMRoles');
    [G.helpdesk, G.engineer, G.admin].forEach((name) =>
      expect(ofType(captured, 'azuread:index/group:Group').map((c) => c.inputs.displayName)).not.toContain(name),
    );
    const outputs = await pulumi.output(result.getOutputs()).promise();
    expect(outputs.infraRoles.mdm).toBeUndefined();
    expect(outputs.infraRoles.sre.reader).toEqual({ objectId: 'rol-infra-az-sre-reader_oid', displayName: G.reader });
  });

  // @new
  test('Scenario: Infra roles with neither team are refused before anything is created', async () => {
    const { error, captured } = await deployEntra('infra-entra', { groups: { ops: {} }, infraRoles: {} });

    expect(error?.message).toBe('InfraRoles: sre and mdm are both left out; give at least one.');
    expectNothingCreated(captured);
  });

  // @new
  test("Scenario: The component returns each deployer's ids", async () => {
    const { pulumi, result } = await deployed('infra-entra', {
      vaultInfo: KV_DEV_INFRA,
      pulumiDeployers: { 'infra-deployer': AZURE_DEPLOYER, 'mdm-deployer': INTUNE_DEPLOYER },
    });

    const outputs = await pulumi.output(result.getOutputs()).promise();
    const idsOf = (key: string) => ({
      tenantId: 'tenant-dev',
      clientId: `dev-${key}_client`,
      applicationId: `dev-${key}_id`,
      servicePrincipalId: `${key}-sp_id`,
      vaultSecrets: { 'client-id': { id: `${key}-client-id_id` }, 'principal-id': { id: `${key}-principal-id_id` } },
    });
    expect(outputs.pulumiDeployers).toEqual({
      'infra-deployer': idsOf('infra-deployer'),
      'mdm-deployer': idsOf('mdm-deployer'),
    });
  });

  // @new
  test('Scenario: A component declared as today is unchanged', async () => {
    const { pulumi, result, captured } = await deployed('orders-entra', {
      vaultInfo: vault('kv-dev-orders', 'rg-dev-orders'),
      groups: { ops: {} },
      groupRoles: { orders: {} },
      appRegistrations: { 'orders-api': {} },
    });

    // The resources this declaration creates at 1990565, before this change.
    expect(captured.map((c) => `${c.type} ${c.name}`).sort()).toEqual([
      'azuread:index/application:Application dev-orders-api',
      'azuread:index/group:Group rol-ops',
      'azuread:index/group:Group rol-orders-contributor',
      'azuread:index/group:Group rol-orders-readonly',
      'azuread:index/groupMember:GroupMember orders-contributor2readOnly',
      'azuread:index/servicePrincipal:ServicePrincipal orders-api-sp',
      'drunk-pulumi:vault:VaultSecretResourceMock orders-api-client-id',
      'drunk-pulumi:vault:VaultSecretResourceMock orders-api-principal-id',
      'drunk:azure:AppRegistration orders-api',
      'drunk:azure:AzRole rol-ops',
      'drunk:azure:AzRole rol-orders-contributor',
      'drunk:azure:AzRole rol-orders-readonly',
      'drunk:azure:EntraIDResources orders-entra',
      'drunk:azure:GroupRole orders',
      'drunk:azure:VaultSecret orders-api-client-id',
      'drunk:azure:VaultSecret orders-api-principal-id',
      'drunk:azure:VaultSecrets orders-api',
    ]);

    // Today's outputs at 1990565, plus empty deployers and read-only agents maps and no infra roles.
    const outputs = await pulumi.output(result.getOutputs()).promise();
    expect(outputs).toEqual({
      groups: { ops: { objectId: 'rol-ops_oid', displayName: 'ROL DEV OPS' } },
      groupRoles: {
        orders: {
          contributor: { objectId: 'rol-orders-contributor_oid', displayName: 'ROL DEV ORDERS CONTRIBUTOR' },
          readOnly: { objectId: 'rol-orders-readonly_oid', displayName: 'ROL DEV ORDERS READONLY' },
        },
      },
      appRegistrations: {
        'orders-api': {
          tenantId: 'tenant-dev',
          clientId: 'dev-orders-api_client',
          applicationId: 'dev-orders-api_id',
          servicePrincipalId: 'orders-api-sp_id',
          vaultSecrets: {
            'client-id': { id: 'orders-api-client-id_id' },
            'principal-id': { id: 'orders-api-principal-id_id' },
          },
          roleGroups: {},
        },
      },
      pulumiDeployers: {},
      // DRK-3045: the new read-only agents map, empty when not given.
      readOnlyAgents: {},
    });
    expect(Object.keys(outputs)).toContain('pulumiDeployers');
    expect(outputs.infraRoles).toBeUndefined();

    // The app registration with no vault of its own still uses the component's vault.
    expect(vaultSecretsOf(captured)).toEqual([
      ['orders-api-client-id', 'kv-dev-orders', asSecret('dev-orders-api_client')],
      ['orders-api-principal-id', 'kv-dev-orders', asSecret('orders-api-sp_id')],
    ]);
  });

  /** DRK-2905 §5 — the separate Entra deployment option on the component. One test per scenario, named after it. */
  describe('Entra deployment option (DRK-2905)', () => {
    const AZURE_ONLY_DEPLOYER = { enableEntraDeployment: false };

    // @changed
    test('Scenario: The Entra ID resources component refuses an all-off deployer first', async () => {
      const declaration = (deployers: Record<string, object>) => ({
        groups: { [PLATFORM_LEADS]: {} },
        pulumiDeployers: deployers,
      });
      const { error, captured } = await deployEntra(
        'identity',
        declaration({ 'empty-deployer': { enableAzureDeployment: false, enableEntraDeployment: false } }),
      );

      expect(error?.message).toBe(ALL_OFF_REFUSAL);
      // Group "grp-platform-leads" is not created: nothing but the component itself reached the engine.
      expectNothingCreated(captured);

      // presence sibling: without the refused deployer, the same declaration creates the group
      const accepted = await deployed('identity', declaration({}));
      groupOf(accepted.captured, 'ROL DEV GRP-PLATFORM-LEADS');
    });

    // @new
    test('Scenario: The Entra ID resources component passes the Entra option through', async () => {
      const { captured } = await deployed('identity', { pulumiDeployers: { 'azure-deployer': AZURE_ONLY_DEPLOYER } });

      expect(azureRolesOfDeployer(captured, 'azure-deployer')).toEqual([
        ['azure-deployer-Owner', '/subscriptions/sub-a'],
      ]);
      expectNoApiPermission(captured, 'azure-deployer');

      // It matches a standalone deployer with the same options.
      const alone = await deployAlone((azAd) => new azAd.InfraPulumiDeployer('azure-deployer', AZURE_ONLY_DEPLOYER));
      expect(childrenOf(captured)).toEqual(childrenOf(alone.captured));
    });
  });

  // DRK-2967 §5 — the Entra ID resources rows of the MDM roles scope group scenarios; the MDM roles and infra roles
  // rows are in __tests__/azAd/MDMRoles.scopes.test.ts.
  describe('MDM roles without scope groups (DRK-2967)', () => {
    // @new
    test.each([
      { list: 'support', field: 'supportScopeGroups' },
      { list: 'managed', field: 'managedScopeGroups' },
    ] as const)(
      'Scenario Outline: An empty scope group list is refused and names its field — the Entra ID resources, $list',
      async ({ field }) => {
        const { error, captured } = await deployEntra('infra-entra', {
          groups: { ops: {} },
          infraRoles: infraArgs({ mdm: mdmArgs({ [field]: [] }) }),
        });

        expectScopeRefusal(error, field);
        // group "ops" is not created either: nothing but the component itself reached the engine
        expectNothingCreated(captured);
      },
    );

    // @new
    test('Scenario Outline: Lists left out work through every entry point — the Entra ID resources', async () => {
      const { captured } = await deployed('infra-entra', { infraRoles: infraArgs({ mdm: {} }) });

      const { helpdesk, builtIn } = mdmAssignmentsOf(captured);
      [helpdesk, ...builtIn].forEach(expectTenantWide);
    });
  });

  // DRK-2978 §5 — the Entra ID resources row of the extra role assignments scenarios; the deployer's own rows are in
  // __tests__/azAd/InfraPulumiDeployer.test.ts.
  describe('Extra role assignments on the deployers (DRK-2978)', () => {
    const OWNER = '8e3af657-a8ff-443c-a75c-2fe8c4bcb635';
    const READER = 'acdd72a7-3385-48ef-bd42-f606fba81ae7';
    const RG_SHARED = '/subscriptions/sub-a/resourceGroups/rg-shared';
    const DEPLOYER = { roleAssignments: [{ roleName: 'Reader', scope: RG_SHARED }] };

    // @new
    test('Scenario: The list reaches each deployer of the Entra ID resources component', async () => {
      const { captured } = await deployed('my-stack', { pulumiDeployers: { deployer: DEPLOYER } });

      // The Azure role assignments of the service principal of "deployer", as `[name, role definition id, scope]`.
      const rolesOfDeployer = ofType(captured, AZ_ROLE_ASSIGNMENT)
        .filter((a) => a.inputs.principalId === 'deployer-sp_oid')
        .map((a) => [a.name, a.inputs.roleDefinitionId.split('/').pop(), a.inputs.scope])
        .sort(([a], [b]) => a.localeCompare(b));
      expect(rolesOfDeployer).toEqual([
        ['deployer-Owner', OWNER, '/subscriptions/sub-a'],
        ['deployer-Reader', READER, RG_SHARED],
      ]);

      // It matches a standalone deployer with the same list.
      const alone = await deployAlone((azAd) => new azAd.InfraPulumiDeployer('deployer', DEPLOYER));
      expect(childrenOf(captured)).toEqual(childrenOf(alone.captured));
    });
  });

  /** DRK-2985 §5 (spec revision 13) — the deployer's access review option on the component. */
  describe('Access review option on the deployers (DRK-2985)', () => {
    // Spec §3: the Graph application permission `AccessReview.ReadWrite.All` (Application id).
    const ACCESS_REVIEW_ID = 'ef5f7d5c-338f-44b0-86c3-351f46c8bb5f';

    // @new
    test('Scenario: The Entra ID resources component passes the option on', async () => {
      const { captured } = await deployed('identity', {
        pulumiDeployers: { 'dev-deployer': { enableAccessReviewDeployment: true } },
      });

      // "dev-deployer" declares "AccessReview.ReadWrite.All", next to the 8 permissions of its default Entra option.
      expect(graphPermissionsOf(captured, 'dev-deployer')).toEqual(roles(...ENTRA_IDS, ACCESS_REVIEW_ID));
    });
  });
});
