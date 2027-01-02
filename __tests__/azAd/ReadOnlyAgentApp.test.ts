import { asSecret } from '../testUtils/pulumiMocks';
import {
  AGENT,
  APP,
  APP_PASSWORD,
  AZ_ROLE_ASSIGNMENT,
  DELEGATED_GRANT,
  DIRECTORY_ROLE,
  FED,
  GRAPH,
  GROUP_MEMBER,
  KV_DRUNK_PROD,
  LA_DATA_READER,
  READER,
  READ_SET,
  READ_SET_IDS,
  SECRET_READS,
  SP,
  SP_PASSWORD,
  VAULT_SECRET,
  azureRolesOf,
  declaredGraphIds,
  deployStack,
  deployed,
  expectedGrants,
  graphGrantsOf,
  idsOf,
  ofType,
  readOnlyAgentHooks,
  vaultSecretsOf,
} from './readOnlyAgentHarness';

/**
 * DRK-3045 spec §5 (revision 5) — read-only Entra ID app for a monitoring AI agent. One test per scenario, named
 * after it; every expected value is a literal from the spec or the brief (DRK-3049 §6 R1–R5, §6a D1–D5).
 */

type AgentArgs = import('../../src/azAd').ReadOnlyAgentAppArgs;

const NAME = 'agent-readonly';
const AKS_MONITOR = {
  name: 'aks-monitor',
  issuer: 'https://oidc.aks.example.com/tenant-dev/',
  subject: 'system:serviceaccount:monitoring:agent-readonly',
};

/** Deploys the read-only agent app "agent-readonly" with `args`; fails the test if it is refused. */
const deployAgent = (args: AgentArgs = {}) => deployed(({ azAd }) => new azAd.ReadOnlyAgentApp(NAME, args));

// Brief R3 / §6a D5: option keys outside the allowed six, each with a value that would widen or change the app.
const GROUP_READ_WRITE_ALL = '62a82d76-70ea-41e2-9197-370581804d09';
const WIDENING_OPTIONS: Array<[string, object]> = [
  [
    'requiredResourceAccesses',
    { resourceAppId: GRAPH, resourceAccesses: [{ id: GROUP_READ_WRITE_ALL, type: 'Role' }] },
  ],
  ['roleAssignments', [{ roleName: 'Contributor', scope: '/subscriptions/sub-a' }]],
  [
    'appRoles',
    [
      {
        id: '11111111-2222-3333-4444-555555555555',
        allowedMemberTypes: ['Application'],
        value: 'Agent.Write',
        displayName: 'Agent.Write',
        description: 'Agent.Write',
      },
    ],
  ],
  ['memberof', [{ objectId: 'grp-admins_oid', displayName: 'ROL ADMINS' }]],
  ['servicePrincipal', { enable: true }],
  ['info', { displayName: 'Monitor' }],
];
const refusal = (key: string) =>
  `ReadOnlyAgentApp '${NAME}': option '${key}' is not allowed; the permission set is fixed.`;

describe('ReadOnlyAgentApp — read-only Entra ID app for a monitoring AI agent (DRK-3045)', () => {
  readOnlyAgentHooks();

  // @new
  test('Scenario: The app gets exactly the Graph read set, granted in the deployment', async () => {
    const { modules, captured } = await deployAgent();

    // Granted: one app role assignment per permission, on Microsoft Graph's service principal, to the app's own one.
    expect(graphGrantsOf(captured, NAME)).toEqual(expectedGrants(NAME));
    // No admin consent step is left open: every declared permission is granted, and nothing else is declared.
    expect(declaredGraphIds(captured, NAME)).toEqual(READ_SET_IDS);
    expect(ofType(captured, DELEGATED_GRANT)).toEqual([]);
    // Microsoft Graph's service principal is read, never managed: the only service principal is the app's.
    expect(ofType(captured, SP).map((c) => c.name)).toEqual([`${NAME}-sp`]);
    expect(modules.azAd.READ_ONLY_AGENT_GRAPH_PERMISSIONS).toEqual(READ_SET);
  });

  // @new
  test('Scenario: The app never holds a write or secret-reading permission', async () => {
    // Every option that adds an access path is on, so every grant the app can ever hold is in this stack.
    const { captured } = await deployAgent({
      subscriptionIds: ['sub-b'],
      logAnalyticsWorkspaceIds: ['law-prod'],
      enableClientSecret: true,
      vaultInfo: KV_DRUNK_PROD,
    });

    const granted = graphGrantsOf(captured, NAME);
    expect(granted).toHaveLength(11);
    // No ReadWrite Graph permission: every grant is named after a read permission and carries its id.
    for (const [name, id] of granted) {
      expect(name).not.toMatch(/ReadWrite/);
      expect(READ_SET_IDS).toContain(id);
    }
    // Neither BitLocker key, LAPS password, Intune scripts nor authentication method read — granted or declared.
    const held = [...granted.map(([, id]) => id), ...declaredGraphIds(captured, NAME)];
    for (const secretRead of Object.values(SECRET_READS)) expect(held).not.toContain(secretRead);
    expect(ofType(captured, DELEGATED_GRANT)).toEqual([]);

    // No write Azure role: every role assignment in the stack is Reader or Log Analytics Data Reader
    // (so no Key Vault role either).
    const assignments = ofType(captured, AZ_ROLE_ASSIGNMENT);
    expect(assignments).toHaveLength(3);
    for (const a of assignments) expect([READER, LA_DATA_READER]).toContain(a.inputs.roleDefinitionId.split('/').pop());
    // No Entra ID directory role (Global Reader, Security Reader) and no group membership that could carry one.
    expect(ofType(captured, DIRECTORY_ROLE)).toEqual([]);
    expect(ofType(captured, GROUP_MEMBER)).toEqual([]);
    expect(ofType(captured, SP_PASSWORD)).toEqual([]);
  });

  describe('Scenario: The permission set cannot be widened', () => {
    // @new
    test('Group.ReadWrite.All added through requiredResourceAccesses is refused before deployment', async () => {
      const { error, captured } = await deployStack(
        ({ azAd }) =>
          new azAd.ReadOnlyAgentApp(NAME, {
            requiredResourceAccesses: [
              { resourceAppId: GRAPH, resourceAccesses: [{ id: GROUP_READ_WRITE_ALL, type: 'Role' }] },
            ],
          } as AgentArgs),
      );

      expect(error?.message).toBe(refusal('requiredResourceAccesses'));
      // The app is not created: nothing but the component itself reached the engine.
      expect(captured.filter((c) => c.type !== AGENT)).toEqual([]);
      expect(ofType(captured, APP)).toEqual([]);
    });

    // brief §6a D5: each option outside the allowed six
    test.each(WIDENING_OPTIONS)('option "%s" is refused before anything is created', async (key, value) => {
      const { error, captured } = await deployStack(
        ({ azAd }) => new azAd.ReadOnlyAgentApp(NAME, { [key]: value } as AgentArgs),
      );

      expect(error?.message).toBe(refusal(key));
      expect(captured.filter((c) => c.type !== AGENT)).toEqual([]);
    });

    // brief §5 row 5: the guard on its own throws the same error and creates nothing
    test.each(WIDENING_OPTIONS)('assertReadOnlyAgentAppArgs refuses option "%s"', async (key, value) => {
      const { error, captured } = await deployStack(({ azAd }) =>
        azAd.assertReadOnlyAgentAppArgs(NAME, { [key]: value } as AgentArgs),
      );

      expect(error?.message).toBe(refusal(key));
      expect(captured).toEqual([]);
    });

    // brief §6a D5: an allowed option given as undefined is accepted
    test('allowed options left undefined are accepted', async () => {
      const { captured } = await deployAgent({
        federatedCredentials: undefined,
        enableClientSecret: undefined,
        owners: undefined,
        vaultInfo: undefined,
        subscriptionIds: undefined,
        logAnalyticsWorkspaceIds: undefined,
      });

      expect(graphGrantsOf(captured, NAME)).toEqual(expectedGrants(NAME));
    });
  });

  // @new — spec Examples plus brief §6a D1 (an empty list)
  describe("Scenario Outline: Reader on the stack's subscription and on extra subscriptions", () => {
    test.each([
      { extra: 'none', subscriptionIds: undefined, readerOn: [[`${NAME}-Reader`, READER, '/subscriptions/sub-a']] },
      { extra: 'an empty list', subscriptionIds: [], readerOn: [[`${NAME}-Reader`, READER, '/subscriptions/sub-a']] },
      {
        extra: 'sub-b',
        subscriptionIds: ['sub-b'],
        readerOn: [
          [`${NAME}-Reader`, READER, '/subscriptions/sub-a'],
          [`${NAME}-Reader-2`, READER, '/subscriptions/sub-b'],
        ],
      },
    ])('extra $extra', async ({ subscriptionIds, readerOn }) => {
      const { captured } = await deployAgent({ subscriptionIds });

      // The stack's subscription keeps the unsuffixed name; with no workspace, Reader is the only Azure role.
      expect(azureRolesOf(captured, NAME)).toEqual(readerOn);
    });
  });

  // @new — spec Examples plus brief §6a D2 (an empty list)
  describe('Scenario Outline: Log Analytics Data Reader only on given workspaces', () => {
    test.each([
      { workspaces: 'law-prod', logAnalyticsWorkspaceIds: ['law-prod'], granted: [[LA_DATA_READER, 'law-prod']] },
      { workspaces: 'none', logAnalyticsWorkspaceIds: undefined, granted: [] },
      { workspaces: 'an empty list', logAnalyticsWorkspaceIds: [], granted: [] },
    ])('workspaces $workspaces', async ({ logAnalyticsWorkspaceIds, granted }) => {
      const { captured } = await deployAgent({ logAnalyticsWorkspaceIds });

      const roles = azureRolesOf(captured, NAME);
      expect(roles.filter(([, role]) => role === LA_DATA_READER).map(([, role, scope]) => [role, scope])).toEqual(
        granted,
      );
      // Reader on the stack's subscription is there either way.
      expect(roles.filter(([, role]) => role === READER).map(([, , scope]) => scope)).toEqual(['/subscriptions/sub-a']);
    });
  });

  // @new — brief §6a D3 (left out, false)
  test.each([
    ['the client secret left out', undefined],
    ['the client secret off', false],
  ])(
    'Scenario: The app signs in with a federated credential and no secret by default — %s',
    async (_label, enableClientSecret) => {
      const { captured } = await deployAgent({ federatedCredentials: [AKS_MONITOR], enableClientSecret });

      const creds = ofType(captured, FED);
      expect(creds.map((c) => c.name)).toEqual([`${NAME}-federated-aks-monitor`]);
      expect(creds[0].inputs).toEqual({
        applicationId: `dev-${NAME}_id`,
        displayName: 'aks-monitor',
        description: 'aks-monitor',
        issuer: 'https://oidc.aks.example.com/tenant-dev/',
        subject: 'system:serviceaccount:monitoring:agent-readonly',
        audiences: ['api://AzureADTokenExchange'],
      });
      expect(ofType(captured, APP_PASSWORD)).toEqual([]);
      expect(ofType(captured, SP_PASSWORD)).toEqual([]);
    },
  );

  // @new — brief §6a D3 (true)
  test('Scenario: The client secret is created when turned on', async () => {
    const { captured } = await deployAgent({ enableClientSecret: true, vaultInfo: KV_DRUNK_PROD });

    const secrets = ofType(captured, APP_PASSWORD);
    expect(secrets.map((s) => [s.name, s.inputs.applicationId])).toEqual([[`${NAME}-client-secret`, `dev-${NAME}_id`]]);
    expect(vaultSecretsOf(captured)).toEqual([
      [`${NAME}-client-id`, 'kv-drunk-prod'],
      [`${NAME}-client-secret`, 'kv-drunk-prod'],
      [`${NAME}-principal-id`, 'kv-drunk-prod'],
    ]);
    expect(ofType(captured, SP_PASSWORD)).toEqual([]);
  });

  // @new — brief §6a D4 (given)
  test("Scenario: The app's ids are saved to Key Vault and reported", async () => {
    const { pulumi, result, captured } = await deployAgent({ vaultInfo: KV_DRUNK_PROD });

    expect(await pulumi.output(result.getOutputs()).promise()).toEqual(idsOf(NAME));
    const properties = [result.tenantId, result.clientId, result.applicationId, result.servicePrincipalId];
    expect(await pulumi.all(properties).promise()).toEqual([
      'tenant-dev',
      `dev-${NAME}_client`,
      `dev-${NAME}_id`,
      `${NAME}-sp_id`,
    ]);
    expect(
      ofType(captured, VAULT_SECRET)
        .map((s) => [s.name, s.inputs.vaultInfo.resourceName, s.inputs.value])
        .sort(([a], [b]) => a.localeCompare(b)),
    ).toEqual([
      [`${NAME}-client-id`, 'kv-drunk-prod', asSecret(`dev-${NAME}_client`)],
      [`${NAME}-principal-id`, 'kv-drunk-prod', asSecret(`${NAME}-sp_id`)],
    ]);
  });

  // @new — brief §6a D4 (absent)
  test("Scenario: The app's ids are saved to Key Vault and reported — no vault, nothing saved", async () => {
    const { pulumi, result, captured } = await deployAgent();

    expect(ofType(captured, VAULT_SECRET)).toEqual([]);
    expect(await pulumi.output(result.getOutputs()).promise()).toEqual(idsOf(NAME));
  });

  // @new
  test('Scenario: The app accepts owners', async () => {
    const { captured } = await deployAgent({ owners: ['break-glass-admin'] });

    const apps = ofType(captured, APP);
    expect(apps.map((a) => [a.name, a.inputs.owners])).toEqual([[`dev-${NAME}`, ['break-glass-admin']]]);
    expect(ofType(captured, SP).map((s) => [s.name, s.inputs.owners])).toEqual([[`${NAME}-sp`, ['break-glass-admin']]]);
  });
});
