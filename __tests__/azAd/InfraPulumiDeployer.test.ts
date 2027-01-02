import { withStack, restoreStack, dropExitListenerHooks, settle, Captured } from '../testUtils/pulumiMocks';

/**
 * DRK-2854 §5 — Pulumi deployer identity. One test per acceptance scenario, named after it.
 * Stack "dev" deploys to subscription "sub-a" (PULUMI_CONFIG); every expected value is a literal from the spec.
 */

const APP = 'azuread:index/application:Application';
const APP_PASSWORD = 'azuread:index/applicationPassword:ApplicationPassword';
const SP = 'azuread:index/servicePrincipal:ServicePrincipal';
const SP_PASSWORD = 'azuread:index/servicePrincipalPassword:ServicePrincipalPassword';
const APP_ROLE_ASSIGNMENT = 'azuread:index/appRoleAssignment:AppRoleAssignment';
const DELEGATED_GRANT =
  'azuread:index/servicePrincipalDelegatedPermissionGrant:ServicePrincipalDelegatedPermissionGrant';
const FED = 'azuread:index/applicationFederatedIdentityCredential:ApplicationFederatedIdentityCredential';
const AZ_ROLE_ASSIGNMENT = 'azure-native:authorization:RoleAssignment';
const VAULT_SECRET = 'drunk:azure:VaultSecret';
const DEPLOYER = 'drunk:azure:InfraPulumiDeployer';

const TENANT = 'tenant-dev';
const GRAPH = '00000003-0000-0000-c000-000000000000';
// The built-in Azure `Owner` role definition.
const OWNER_DEFINITION =
  /\/providers\/Microsoft\.Authorization\/roleDefinitions\/8e3af657-a8ff-443c-a75c-2fe8c4bcb635$/;

// DRK-2905 spec §3 Entra option (DRK-2854's Azure option), ids from DRK-2856 §6 R6 (checked against
// learn.microsoft.com/graph/permissions-reference).
const ENTRA_PERMISSIONS = {
  'Application.ReadWrite.All': '1bfefb4e-e0b5-418b-a88f-73c46d2cc8e9',
  'Group.ReadWrite.All': '62a82d76-70ea-41e2-9197-370581804d09',
  'GroupMember.ReadWrite.All': 'dbaae8cf-10b5-4b86-a4a1-f871c94c6695',
  'AppRoleAssignment.ReadWrite.All': '06b708a9-e830-4db3-a914-8e69da51d44f',
  'Directory.Read.All': '7ab1d382-f21e-4acd-a863-ba3e13f7da61',
  'RoleManagement.ReadWrite.Directory': '9e3f62cf-ca93-4989-b6ce-bf83c28f9fe8',
  'RoleManagementPolicy.ReadWrite.AzureADGroup': 'b38dcc4d-a239-4ed6-aa84-6c65b284f97c',
  'PrivilegedEligibilitySchedule.ReadWrite.AzureADGroup': '618b6020-bca8-4de6-99f6-ef445fa4d857',
};

// Spec §3 Intune option.
const INTUNE_PERMISSIONS = {
  'DeviceManagementConfiguration.ReadWrite.All': '9241abd9-d0e6-425a-bd4f-47ba86e767a4',
  'DeviceManagementServiceConfig.ReadWrite.All': '5ac13192-7ace-4fcf-b828-1a26f28068ee',
  'DeviceManagementManagedDevices.ReadWrite.All': '243333ab-4d21-40cb-a475-36241daa0842',
  'DeviceManagementRBAC.ReadWrite.All': 'e330c4f0-4170-414e-a55a-2f022ec2b57b',
};

const ENTRA_IDS = Object.values(ENTRA_PERMISSIONS);
const INTUNE_IDS = Object.values(INTUNE_PERMISSIONS);

// DRK-2905 spec §3: the refusal when all three options resolve to off.
const ALL_OFF_REFUSAL =
  "InfraPulumiDeployer 'empty-deployer': enableAzureDeployment, enableEntraDeployment and enableIntuneDeployment are all off; turn on at least one.";

const kvDevInfra = { resourceGroupName: 'rg-dev-infra', resourceName: 'kv-dev-infra', id: 'kv-dev-infra_id' };

function load() {
  return withStack(
    'dev',
    (pulumi) => ({ pulumi, azAd: require('../../src/azAd') as typeof import('../../src/azAd') }),
    ({ name }) => ({ clientId: `${name}_client`, objectId: `${name}_oid` }),
  );
}

type DeployerArgs = import('../../src/azAd').InfraPulumiDeployerArgs;

/** `args` may be built from the test's own `@pulumi/pulumi` copy, for a deploy-time `Output` input. */
async function deploy(name: string, args: DeployerArgs | ((p: typeof import('@pulumi/pulumi')) => DeployerArgs) = {}) {
  const { pulumi, azAd, captured } = load();
  const deployer = new azAd.InfraPulumiDeployer(name, typeof args === 'function' ? args(pulumi) : args);
  await settle(pulumi, deployer.clientId);
  await new Promise((resolve) => setTimeout(resolve, 50));
  return { pulumi, azAd, deployer, captured };
}

/** Builds the deployer `name` with `args`; returns the error it threw, if any, and what reached the engine. */
async function build(name: string, args: import('../../src/azAd').InfraPulumiDeployerArgs) {
  const { azAd, captured } = load();
  let error: Error | undefined;
  try {
    new azAd.InfraPulumiDeployer(name, args);
  } catch (e) {
    error = e as Error;
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  return { error, captured };
}

const ofType = (captured: Captured[], type: string) => captured.filter((c) => c.type === type);

/** The one Graph entry the application declares: its resource app id and its permission ids, sorted. */
function declaredGraphPermissions(captured: Captured[]) {
  const apps = ofType(captured, APP);
  expect(apps).toHaveLength(1);
  const accesses = apps[0].inputs.requiredResourceAccesses;
  expect(accesses).toHaveLength(1);
  const [{ resourceAppId, resourceAccesses }] = accesses;
  for (const access of resourceAccesses) expect(access.type).toBe('Role');
  return { resourceAppId, ids: resourceAccesses.map((a: { id: string }) => a.id).sort() };
}

/** The application declares no API permission at all: no `requiredResourceAccesses`, not even an empty Graph entry. */
function expectNoApiPermission(captured: Captured[]) {
  const apps = ofType(captured, APP);
  expect(apps).toHaveLength(1);
  expect(apps[0].inputs.requiredResourceAccesses).toBeUndefined();
}

/** Each Azure role assignment the deploy created, as `[name, scope, principalId]`, sorted by name. */
function ownerAssignments(captured: Captured[]) {
  const assignments = ofType(captured, AZ_ROLE_ASSIGNMENT);
  for (const a of assignments) expect(a.inputs.roleDefinitionId).toMatch(OWNER_DEFINITION);
  return assignments.map((a) => [a.name, a.inputs.scope, a.inputs.principalId]).sort(([a], [b]) => a.localeCompare(b));
}

describe('InfraPulumiDeployer — Pulumi deployer identity (DRK-2854)', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  const ORIGINAL_CONFIG = process.env.PULUMI_CONFIG;
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    // azureEnv reads the subscription and tenant at module load; withStack reloads the modules.
    process.env.PULUMI_CONFIG = JSON.stringify({
      'azure-native:config:subscriptionId': 'sub-a',
      'azure-native:config:tenantId': TENANT,
    });
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    logSpy.mockRestore();
    restoreStack(ORIGINAL_STACK);
    if (ORIGINAL_CONFIG === undefined) delete process.env.PULUMI_CONFIG;
    else process.env.PULUMI_CONFIG = ORIGINAL_CONFIG;
  });
  dropExitListenerHooks();

  test("The Azure option is on by default and grants Owner on the stack's subscription", async () => {
    const { captured } = await deploy('infra-deployer');

    // One Owner assignment, on sub-a, to the identity's service principal — and no other Azure role.
    expect(ownerAssignments(captured)).toEqual([
      ['infra-deployer-Owner', '/subscriptions/sub-a', 'infra-deployer-sp_oid'],
    ]);
  });

  test('The default options declare the 8 Entra Graph permissions and no Intune permission', async () => {
    const { azAd, captured } = await deploy('infra-deployer');

    expect(declaredGraphPermissions(captured)).toEqual({ resourceAppId: GRAPH, ids: [...ENTRA_IDS].sort() });
    expect(azAd.AZURE_DEPLOYER_GRAPH_PERMISSIONS).toEqual(ENTRA_PERMISSIONS);
  });

  test.each([
    ['no extra subscription', undefined, [['infra-deployer-Owner', '/subscriptions/sub-a', 'infra-deployer-sp_oid']]],
    ['an empty list', [], [['infra-deployer-Owner', '/subscriptions/sub-a', 'infra-deployer-sp_oid']]],
    [
      'extra subscription "sub-b"',
      ['sub-b'],
      [
        ['infra-deployer-Owner', '/subscriptions/sub-a', 'infra-deployer-sp_oid'],
        ['infra-deployer-Owner-2', '/subscriptions/sub-b', 'infra-deployer-sp_oid'],
      ],
    ],
  ])('Extra subscriptions get Owner too — %s', async (_label, subscriptionIds, expected) => {
    const { captured } = await deploy('infra-deployer', { subscriptionIds });

    // The stack's subscription keeps the first (unsuffixed) name, so adding a subscription recreates nothing.
    expect(ownerAssignments(captured)).toEqual(expected);
  });

  test.each([
    ['no extra subscription', undefined],
    ['extra subscription "sub-b", which the Intune option ignores', ['sub-b']],
  ])('The Intune option alone declares only the Intune permissions — %s', async (_label, subscriptionIds) => {
    const { azAd, captured } = await deploy('mdm-deployer', {
      enableAzureDeployment: false,
      enableIntuneDeployment: true,
      subscriptionIds,
    });

    expect(declaredGraphPermissions(captured)).toEqual({ resourceAppId: GRAPH, ids: [...INTUNE_IDS].sort() });
    expect(ofType(captured, AZ_ROLE_ASSIGNMENT)).toEqual([]);
    expect(azAd.INTUNE_DEPLOYER_GRAPH_PERMISSIONS).toEqual(INTUNE_PERMISSIONS);
  });

  test('Both options declare all 12 permissions', async () => {
    const { captured } = await deploy('all-deployer', { enableAzureDeployment: true, enableIntuneDeployment: true });

    expect(declaredGraphPermissions(captured)).toEqual({
      resourceAppId: GRAPH,
      ids: [...ENTRA_IDS, ...INTUNE_IDS].sort(),
    });
    expect(ownerAssignments(captured)).toEqual([['all-deployer-Owner', '/subscriptions/sub-a', 'all-deployer-sp_oid']]);
  });

  test.each([
    ['the Intune option left out', { enableAzureDeployment: false }],
    ['the Intune option off', { enableAzureDeployment: false, enableIntuneDeployment: false }],
  ])('Both options off stops the deploy — %s', async (_label, args) => {
    const { azAd, captured } = load();

    let error: Error | undefined;
    try {
      new azAd.InfraPulumiDeployer('empty-deployer', args);
    } catch (e) {
      error = e as Error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(error).toBeInstanceOf(Error);
    // The spec fixes no wording, only that the error names both options.
    expect(error!.message).toContain('enableAzureDeployment');
    expect(error!.message).toContain('enableIntuneDeployment');
    // Nothing but the component itself reached the engine.
    expect(captured.filter((c) => c.type !== DEPLOYER)).toEqual([]);
  });

  test("The deployer trusts the pipeline's federated token", async () => {
    const { captured } = await deploy('infra-deployer', {
      federatedCredentials: [
        {
          name: 'github-main',
          issuer: 'https://token.actions.githubusercontent.com',
          subject: 'repo:baoduy/infra:ref:refs/heads/main',
        },
      ],
    });

    const creds = ofType(captured, FED);
    expect(creds).toHaveLength(1);
    expect(creds[0].inputs).toEqual({
      applicationId: 'dev-infra-deployer_id',
      displayName: 'github-main',
      description: 'github-main',
      issuer: 'https://token.actions.githubusercontent.com',
      subject: 'repo:baoduy/infra:ref:refs/heads/main',
      audiences: ['api://AzureADTokenExchange'],
    });
  });

  describe('A client secret exists only on request', () => {
    test('left out → no client secret', async () => {
      const { captured } = await deploy('infra-deployer');

      expect(ofType(captured, APP_PASSWORD)).toEqual([]);
      expect(ofType(captured, SP_PASSWORD)).toEqual([]);
    });

    test('turned on → one client secret with the expiry Mai gives', async () => {
      const { captured } = await deploy('infra-deployer', {
        enableClientSecret: true,
        clientSecretOptions: { endDate: '2027-12-31T00:00:00Z' },
      });

      const secrets = ofType(captured, APP_PASSWORD);
      expect(secrets).toHaveLength(1);
      expect(secrets[0].inputs).toEqual(
        expect.objectContaining({ applicationId: 'dev-infra-deployer_id', endDate: '2027-12-31T00:00:00Z' }),
      );
      expect(ofType(captured, SP_PASSWORD)).toEqual([]);
    });
  });

  test.each([
    ['no vault', undefined, false, []],
    ['the client secret left out', kvDevInfra, false, ['infra-deployer-client-id', 'infra-deployer-principal-id']],
    [
      'the client secret turned on',
      kvDevInfra,
      true,
      ['infra-deployer-client-id', 'infra-deployer-client-secret', 'infra-deployer-principal-id'],
    ],
  ])("The vault stores the identity's ids — %s", async (_label, vaultInfo, enableClientSecret, entries) => {
    const { captured } = await deploy('infra-deployer', { vaultInfo, enableClientSecret });

    expect(
      ofType(captured, VAULT_SECRET)
        .map((s) => s.name)
        .sort(),
    ).toEqual(entries);
  });

  test('The caller sets the owners and display name', async () => {
    const { captured } = await deploy('infra-deployer', {
      owners: ['user-mai'],
      info: { displayName: 'Infra Pulumi Deployer' },
    });

    const [app] = ofType(captured, APP);
    expect(app.inputs.owners).toEqual(['user-mai']);
    expect(app.inputs.displayName).toBe('Infra Pulumi Deployer');
    const sps = ofType(captured, SP);
    expect(sps).toHaveLength(1);
    expect(sps[0].inputs.owners).toEqual(['user-mai']);
  });

  test("The deployer returns the identity's ids", async () => {
    const { pulumi, deployer } = await deploy('infra-deployer');

    const outputs = await pulumi.output(deployer.getOutputs()).promise();
    expect(outputs).toEqual({
      tenantId: TENANT,
      clientId: 'dev-infra-deployer_client',
      applicationId: 'dev-infra-deployer_id',
      servicePrincipalId: 'infra-deployer-sp_id',
      vaultSecrets: {},
    });
    const properties = [deployer.tenantId, deployer.clientId, deployer.applicationId, deployer.servicePrincipalId];
    expect(await pulumi.all(properties).promise()).toEqual([
      TENANT,
      'dev-infra-deployer_client',
      'dev-infra-deployer_id',
      'infra-deployer-sp_id',
    ]);
  });

  test('The deployer grants no admin consent itself', async () => {
    const { captured } = await deploy('infra-deployer', { enableAzureDeployment: true, enableIntuneDeployment: true });

    expect(ofType(captured, APP_ROLE_ASSIGNMENT)).toEqual([]);
    expect(ofType(captured, DELEGATED_GRANT)).toEqual([]);
    expect(ofType(captured, SP_PASSWORD)).toEqual([]);
    // The permissions stay declared, waiting for a Global Administrator's consent.
    expect(declaredGraphPermissions(captured).ids).toEqual([...ENTRA_IDS, ...INTUNE_IDS].sort());
  });

  test('The deployer grants no data-plane role', async () => {
    const { captured } = await deploy('all-deployer', {
      enableAzureDeployment: true,
      enableIntuneDeployment: true,
      subscriptionIds: ['sub-b'],
    });

    // Every Azure role assignment resolves to Owner (checked inside ownerAssignments); there are exactly two.
    expect(ownerAssignments(captured)).toEqual([
      ['all-deployer-Owner', '/subscriptions/sub-a', 'all-deployer-sp_oid'],
      ['all-deployer-Owner-2', '/subscriptions/sub-b', 'all-deployer-sp_oid'],
    ]);
  });

  /**
   * DRK-2905 §5 — the separate Entra deployment option. One test per scenario, named after it; every expected value
   * is a literal from the spec.
   */
  describe('Entra deployment option (DRK-2905)', () => {
    // @existing
    test("Scenario: Default options keep today's access", async () => {
      const { captured } = await deploy('infra-deployer', { subscriptionIds: ['sub-b'] });

      expect(ownerAssignments(captured)).toEqual([
        ['infra-deployer-Owner', '/subscriptions/sub-a', 'infra-deployer-sp_oid'],
        ['infra-deployer-Owner-2', '/subscriptions/sub-b', 'infra-deployer-sp_oid'],
      ]);
      expect(declaredGraphPermissions(captured)).toEqual({ resourceAppId: GRAPH, ids: [...ENTRA_IDS].sort() });
    });

    // brief §6a D4: the Entra option follows the Azure option's given value, not only its default
    test("Scenario: Default options keep today's access — the Azure option given as on turns the Entra option on", async () => {
      const { captured } = await deploy('infra-deployer', { enableAzureDeployment: true });

      expect(ownerAssignments(captured)).toEqual([
        ['infra-deployer-Owner', '/subscriptions/sub-a', 'infra-deployer-sp_oid'],
      ]);
      expect(declaredGraphPermissions(captured)).toEqual({ resourceAppId: GRAPH, ids: [...ENTRA_IDS].sort() });
    });

    // @existing
    test('Scenario: The Intune option alone stays Intune only', async () => {
      const { captured } = await deploy('mdm-deployer', { enableAzureDeployment: false, enableIntuneDeployment: true });

      expect(ofType(captured, AZ_ROLE_ASSIGNMENT)).toEqual([]);
      expect(declaredGraphPermissions(captured)).toEqual({ resourceAppId: GRAPH, ids: [...INTUNE_IDS].sort() });
    });

    // @existing
    test("Scenario: The Intune option on top of the defaults keeps today's access", async () => {
      const { captured } = await deploy('mdm-ops-deployer', { enableIntuneDeployment: true });

      expect(ownerAssignments(captured)).toEqual([
        ['mdm-ops-deployer-Owner', '/subscriptions/sub-a', 'mdm-ops-deployer-sp_oid'],
      ]);
      expect(declaredGraphPermissions(captured)).toEqual({
        resourceAppId: GRAPH,
        ids: [...ENTRA_IDS, ...INTUNE_IDS].sort(),
      });
    });

    // @new
    test('Scenario: Azure only declares no API permission', async () => {
      const { captured } = await deploy('azure-deployer', { enableEntraDeployment: false });

      expect(ownerAssignments(captured)).toEqual([
        ['azure-deployer-Owner', '/subscriptions/sub-a', 'azure-deployer-sp_oid'],
      ]);
      expectNoApiPermission(captured);
    });

    // @new
    test('Scenario: Entra only ignores extra subscriptions', async () => {
      const { captured } = await deploy('entra-deployer', {
        enableAzureDeployment: false,
        enableEntraDeployment: true,
        subscriptionIds: ['sub-b'],
      });

      expect(ofType(captured, AZ_ROLE_ASSIGNMENT)).toEqual([]);
      expect(declaredGraphPermissions(captured)).toEqual({ resourceAppId: GRAPH, ids: [...ENTRA_IDS].sort() });
    });

    // @new
    test('Scenario: Azure and Intune without Entra', async () => {
      const { captured } = await deploy('ops-deployer', { enableEntraDeployment: false, enableIntuneDeployment: true });

      expect(ownerAssignments(captured)).toEqual([
        ['ops-deployer-Owner', '/subscriptions/sub-a', 'ops-deployer-sp_oid'],
      ]);
      expect(declaredGraphPermissions(captured)).toEqual({ resourceAppId: GRAPH, ids: [...INTUNE_IDS].sort() });
    });

    // @new
    test('Scenario: Entra and Intune without Azure', async () => {
      const { captured } = await deploy('identity-deployer', {
        enableAzureDeployment: false,
        enableEntraDeployment: true,
        enableIntuneDeployment: true,
      });

      expect(ofType(captured, AZ_ROLE_ASSIGNMENT)).toEqual([]);
      expect(declaredGraphPermissions(captured)).toEqual({
        resourceAppId: GRAPH,
        ids: [...ENTRA_IDS, ...INTUNE_IDS].sort(),
      });
    });

    // @changed
    test.each([
      ['unset', 'unset', { enableAzureDeployment: false }],
      ['unset', 'off', { enableAzureDeployment: false, enableIntuneDeployment: false }],
      ['off', 'off', { enableAzureDeployment: false, enableEntraDeployment: false, enableIntuneDeployment: false }],
    ])('Scenario Outline: All options off is refused — Entra %s, Intune %s', async (_entra, _intune, args) => {
      const { error, captured } = await build('empty-deployer', args);

      expect(error?.message).toBe(ALL_OFF_REFUSAL);
      // Nothing but the component itself reached the engine.
      expect(captured.map((c) => c.type)).toEqual([DEPLOYER]);
    });

    // @new
    test('Scenario: The old permission list name still works', () => {
      const { azAd } = load();

      expect(azAd.ENTRA_DEPLOYER_GRAPH_PERMISSIONS).toEqual(ENTRA_PERMISSIONS);
      expect(azAd.AZURE_DEPLOYER_GRAPH_PERMISSIONS).toEqual(ENTRA_PERMISSIONS);
    });
  });

  /**
   * DRK-2978 §5 — extra role assignments on the Pulumi deployer. One test per scenario, named after it. The stack's
   * subscription is "sub-a"; a resource group "rg-x" is `/subscriptions/sub-a/resourceGroups/rg-x`. Role definitions
   * are the built-in ids, as literals.
   */
  describe('Extra role assignments (DRK-2978)', () => {
    const OWNER = '8e3af657-a8ff-443c-a75c-2fe8c4bcb635';
    const READER = 'acdd72a7-3385-48ef-bd42-f606fba81ae7';
    const CONTRIBUTOR = 'b24988ac-6180-42a0-ab88-20f7382dd24c';
    const SUB_A = '/subscriptions/sub-a';
    const SUB_B = '/subscriptions/sub-b';
    const RG_SHARED = '/subscriptions/sub-a/resourceGroups/rg-shared';
    const RG_APPS = '/subscriptions/sub-a/resourceGroups/rg-apps';
    const SP = 'pulumi-deployer-sp_oid';
    const readerOnShared = [{ roleName: 'Reader', scope: RG_SHARED }];

    /** Each Azure role assignment as `[name, role definition id, scope, principal id]`, sorted by name, ordinally. */
    const assignments = (captured: Captured[]) =>
      ofType(captured, AZ_ROLE_ASSIGNMENT)
        .map((a) => [a.name, a.inputs.roleDefinitionId.split('/').pop(), a.inputs.scope, a.inputs.principalId])
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

    // @new
    test('Scenario: A listed role is assigned on its scope next to the default Owner', async () => {
      const { captured } = await deploy('pulumi-deployer', {
        enableAzureDeployment: true,
        roleAssignments: readerOnShared,
      });

      expect(assignments(captured)).toEqual([
        ['pulumi-deployer-Owner', OWNER, SUB_A, SP],
        ['pulumi-deployer-Reader', READER, RG_SHARED, SP],
      ]);
    });

    // @new — brief §6a D9: a deploy-time scope reaches the assignment as its value
    test('Scenario: A listed role is assigned on its scope next to the default Owner — a deploy-time scope', async () => {
      const { captured } = await deploy('pulumi-deployer', (pulumi) => ({
        enableAzureDeployment: true,
        roleAssignments: [{ roleName: 'Reader', scope: pulumi.output(Promise.resolve(RG_SHARED)) }],
      }));

      expect(assignments(captured)).toEqual([
        ['pulumi-deployer-Owner', OWNER, SUB_A, SP],
        ['pulumi-deployer-Reader', READER, RG_SHARED, SP],
      ]);
    });

    // @new — brief R2: the extra subscriptions stay ignored while the Azure option is off
    test.each([
      ['no extra subscription', undefined],
      ['extra subscription "sub-b", which the Azure option off ignores', ['sub-b']],
    ])('Scenario: Listed roles are assigned when the Azure option is off — %s', async (_label, subscriptionIds) => {
      const { captured } = await deploy('pulumi-deployer', {
        enableAzureDeployment: false,
        enableEntraDeployment: true,
        subscriptionIds,
        roleAssignments: [{ roleName: 'Contributor', scope: RG_APPS }],
      });

      // Exactly one assignment: the listed Contributor, and no Owner.
      expect(assignments(captured)).toEqual([['pulumi-deployer-Contributor', CONTRIBUTOR, RG_APPS, SP]]);
    });

    // @new
    test('Scenario: A role name matches without regard to letter case', async () => {
      const { captured } = await deploy('pulumi-deployer', {
        roleAssignments: [{ roleName: 'reader', scope: RG_SHARED }],
      });

      // The built-in Reader role; the assignment name keeps the role name as written (brief §6a D4).
      expect(assignments(captured)).toEqual([
        ['pulumi-deployer-Owner', OWNER, SUB_A, SP],
        ['pulumi-deployer-reader', READER, RG_SHARED, SP],
      ]);
    });

    // @new
    test('Scenario: An unknown role name stops the run', async () => {
      const { error } = await build('pulumi-deployer', {
        roleAssignments: [{ roleName: 'Super Admin', scope: RG_SHARED }],
      });

      expect(error).toBeInstanceOf(Error);
      // The spec fixes no wording, only that the error names the role.
      expect(error!.message).toContain('Super Admin');
    });

    // @new
    test('Scenario: A second assignment of one role gets a numbered name', async () => {
      const { captured } = await deploy('pulumi-deployer', {
        enableAzureDeployment: true,
        roleAssignments: [{ roleName: 'Owner', scope: SUB_B }],
      });

      expect(assignments(captured)).toEqual([
        ['pulumi-deployer-Owner', OWNER, SUB_A, SP],
        ['pulumi-deployer-Owner-2', OWNER, SUB_B, SP],
      ]);
    });

    // @new — brief R3 / §9 Q1: numbering goes by the role name as written, so "owner" is not the default's second
    test('Scenario: A second assignment of one role gets a numbered name — a name differing only in case', async () => {
      const { captured } = await deploy('pulumi-deployer', {
        enableAzureDeployment: true,
        roleAssignments: [{ roleName: 'owner', scope: SUB_B }],
      });

      expect(assignments(captured)).toEqual([
        ['pulumi-deployer-Owner', OWNER, SUB_A, SP],
        ['pulumi-deployer-owner', OWNER, SUB_B, SP],
      ]);
    });

    // @existing — brief §6a D1 (no list) and D2 (an empty list)
    test.each([
      ['no list', undefined],
      ['an empty list', []],
    ])('Scenario: A deployer with no list is unchanged — %s', async (_label, roleAssignments) => {
      const { captured } = await deploy('pulumi-deployer', { enableAzureDeployment: true, roleAssignments });

      expect(assignments(captured)).toEqual([['pulumi-deployer-Owner', OWNER, SUB_A, SP]]);
      // The resources this deployer creates at cdf042d, before this change.
      expect(captured.map((c) => `${c.type} ${c.name}`).sort()).toEqual([
        'azure-native:authorization:RoleAssignment pulumi-deployer-Owner',
        'azuread:index/application:Application dev-pulumi-deployer',
        'azuread:index/servicePrincipal:ServicePrincipal pulumi-deployer-sp',
        'drunk:azure:AppRegistration pulumi-deployer',
        'drunk:azure:InfraPulumiDeployer pulumi-deployer',
        'drunk:azure:RoleAssignment pulumi-deployer-Owner',
      ]);
    });

    // @existing
    test('Scenario: All options off is still refused even with a list', async () => {
      const { error, captured } = await build('pulumi-deployer', {
        enableAzureDeployment: false,
        enableEntraDeployment: false,
        enableIntuneDeployment: false,
        roleAssignments: readerOnShared,
      });

      // DRK-2905 spec §3 refusal, unchanged.
      expect(error?.message).toBe(
        "InfraPulumiDeployer 'pulumi-deployer': enableAzureDeployment, enableEntraDeployment and enableIntuneDeployment are all off; turn on at least one.",
      );
      // Nothing but the component itself reached the engine.
      expect(captured.map((c) => c.type)).toEqual([DEPLOYER]);
    });

    // @existing
    test('Scenario: The list adds no Graph permission', async () => {
      const { captured } = await deploy('pulumi-deployer', {
        enableAzureDeployment: true,
        enableEntraDeployment: false,
        roleAssignments: readerOnShared,
      });

      expectNoApiPermission(captured);
    });

    // @existing — presence sibling: with the Entra option on, the same list leaves exactly the 8 Entra permissions
    test('Scenario: The list adds no Graph permission — the Entra option on', async () => {
      const { captured } = await deploy('pulumi-deployer', {
        enableAzureDeployment: true,
        enableEntraDeployment: true,
        roleAssignments: readerOnShared,
      });

      expect(declaredGraphPermissions(captured)).toEqual({ resourceAppId: GRAPH, ids: [...ENTRA_IDS].sort() });
    });
  });

  /** DRK-2985 §5 (spec revision 13) — the deployer's access review option. One test per scenario, named after it. */
  describe('Access review option (DRK-2985)', () => {
    // Spec §3: the Graph application permission `AccessReview.ReadWrite.All`, id checked against
    // learn.microsoft.com/graph/permissions-reference (Application).
    const ACCESS_REVIEW_ID = 'ef5f7d5c-338f-44b0-86c3-351f46c8bb5f';

    // @new
    test("Scenario: The deployer's access review option declares the permission", async () => {
      const { captured } = await deploy('dev-deployer', { enableAccessReviewDeployment: true });

      // The default Entra option stays on: its 8 permissions plus "AccessReview.ReadWrite.All", in one Graph entry (D8).
      expect(declaredGraphPermissions(captured)).toEqual({
        resourceAppId: GRAPH,
        ids: [...ENTRA_IDS, ACCESS_REVIEW_ID].sort(),
      });
    });

    // @existing
    test('Scenario: A deployer without the option asks for no new permission', async () => {
      const { captured } = await deploy('dev-deployer', { enableEntraDeployment: true });

      // Exactly the 8 Entra Graph permissions it declares today (R4).
      expect(declaredGraphPermissions(captured)).toEqual({ resourceAppId: GRAPH, ids: [...ENTRA_IDS].sort() });
    });

    // @new
    test('Scenario: A deployer with only the access review option builds', async () => {
      const { error, captured } = await build('review-deployer', {
        enableAzureDeployment: false,
        enableEntraDeployment: false,
        enableIntuneDeployment: false,
        enableAccessReviewDeployment: true,
      });

      // The preview passes, and its app declares only "AccessReview.ReadWrite.All".
      expect(error).toBeUndefined();
      expect(declaredGraphPermissions(captured)).toEqual({ resourceAppId: GRAPH, ids: [ACCESS_REVIEW_ID] });
      // No Owner assignment: the Azure option is off.
      expect(ofType(captured, AZ_ROLE_ASSIGNMENT)).toEqual([]);
    });

    // @existing
    test('Scenario: A deployer with every option off is still refused', async () => {
      const { error, captured } = await build('empty-deployer', {
        enableAzureDeployment: false,
        enableEntraDeployment: false,
        enableIntuneDeployment: false,
        enableAccessReviewDeployment: false,
      });

      // The preview fails as it does today: the same message (brief Q1 default), nothing but the component created.
      expect(error?.message).toBe(ALL_OFF_REFUSAL);
      expect(captured.map((c) => c.type)).toEqual([DEPLOYER]);
    });
  });
});
