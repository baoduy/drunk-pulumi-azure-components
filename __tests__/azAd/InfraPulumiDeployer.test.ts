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

// Spec §3 Azure option, ids from DRK-2856 §6 R6 (checked against learn.microsoft.com/graph/permissions-reference).
const AZURE_PERMISSIONS = {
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

const AZURE_IDS = Object.values(AZURE_PERMISSIONS);
const INTUNE_IDS = Object.values(INTUNE_PERMISSIONS);

const kvDevInfra = { resourceGroupName: 'rg-dev-infra', resourceName: 'kv-dev-infra', id: 'kv-dev-infra_id' };

function load() {
  return withStack(
    'dev',
    (pulumi) => ({ pulumi, azAd: require('../../src/azAd') as typeof import('../../src/azAd') }),
    ({ name }) => ({ clientId: `${name}_client`, objectId: `${name}_oid` }),
  );
}

async function deploy(name: string, args: import('../../src/azAd').InfraPulumiDeployerArgs = {}) {
  const { pulumi, azAd, captured } = load();
  const deployer = new azAd.InfraPulumiDeployer(name, args);
  await settle(pulumi, deployer.clientId);
  await new Promise((resolve) => setTimeout(resolve, 50));
  return { pulumi, azAd, deployer, captured };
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

  test('The Azure option declares the 8 Azure Graph permissions and no Intune permission', async () => {
    const { azAd, captured } = await deploy('infra-deployer');

    expect(declaredGraphPermissions(captured)).toEqual({ resourceAppId: GRAPH, ids: [...AZURE_IDS].sort() });
    expect(azAd.AZURE_DEPLOYER_GRAPH_PERMISSIONS).toEqual(AZURE_PERMISSIONS);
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
      ids: [...AZURE_IDS, ...INTUNE_IDS].sort(),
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
    expect(declaredGraphPermissions(captured).ids).toEqual([...AZURE_IDS, ...INTUNE_IDS].sort());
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
});
