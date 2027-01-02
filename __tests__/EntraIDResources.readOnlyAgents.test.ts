import {
  AGENT,
  APP_ROLE_ASSIGNMENT,
  ENTRA_RESOURCES,
  KV_DRUNK_PROD,
  KV_MONITOR,
  READER,
  azureRolesOf,
  deployStack,
  deployed,
  expectedGrants,
  graphGrantsOf,
  idsOf,
  ofType,
  readOnlyAgentHooks,
  vault,
  vaultSecretsOf,
} from './azAd/readOnlyAgentHarness';

/**
 * DRK-3045 spec §5 (revision 5) — read-only agent apps on the Entra ID entry component. One test per scenario, named
 * after it; every expected value is a literal from the spec or the brief (DRK-3049 §6a D6). The map key names the
 * app (spec-review gate note).
 */

type EntraArgs = import('../src/EntraIDResources').EntraIDResourcesArgs;

const deployEntra = (name: string, args: EntraArgs) =>
  deployed(({ EntraIDResources }) => new EntraIDResources(name, args));

describe('EntraIDResources — read-only agent apps (DRK-3045)', () => {
  readOnlyAgentHooks();

  // @new
  test('Scenario: The Entra ID entry component creates keyed read-only agent apps', async () => {
    const { pulumi, result, captured } = await deployEntra('drunk-entra', {
      vaultInfo: KV_DRUNK_PROD,
      readOnlyAgents: { monitor: {} },
    });

    // The read-only agent app "monitor" is created with the 11 Graph read permissions.
    expect(ofType(captured, AGENT).map((c) => c.name)).toEqual(['monitor']);
    expect(graphGrantsOf(captured, 'monitor')).toEqual(expectedGrants('monitor'));
    expect(azureRolesOf(captured, 'monitor')).toEqual([['monitor-Reader', READER, '/subscriptions/sub-a']]);
    // Its ids are reported under "monitor" and saved in "kv-drunk-prod".
    const outputs = await pulumi.output(result.getOutputs()).promise();
    expect(outputs.readOnlyAgents).toEqual({ monitor: idsOf('monitor') });
    expect(vaultSecretsOf(captured)).toEqual([
      ['monitor-client-id', 'kv-drunk-prod'],
      ['monitor-principal-id', 'kv-drunk-prod'],
    ]);
  });

  // @new
  test("Scenario: A read-only agent's own vault wins in the entry component", async () => {
    const { captured } = await deployEntra('drunk-entra', {
      vaultInfo: KV_DRUNK_PROD,
      readOnlyAgents: { monitor: { vaultInfo: KV_MONITOR } },
    });

    expect(vaultSecretsOf(captured)).toEqual([
      ['monitor-client-id', 'kv-monitor'],
      ['monitor-principal-id', 'kv-monitor'],
    ]);
  });

  // @new — Scenario: The permission set cannot be widened, through the entry component (brief §3 row 8, §6a D5)
  test('Scenario: The permission set cannot be widened — a widened agent refuses the component before any child', async () => {
    const { error, captured } = await deployStack(
      ({ EntraIDResources }) =>
        new EntraIDResources('drunk-entra', {
          groups: { ops: {} },
          readOnlyAgents: {
            monitor: { roleAssignments: [{ roleName: 'Contributor', scope: '/subscriptions/sub-a' }] },
          } as unknown as EntraArgs['readOnlyAgents'],
        }),
    );

    expect(error?.message).toBe(
      "ReadOnlyAgentApp 'monitor': option 'roleAssignments' is not allowed; the permission set is fixed.",
    );
    // Nothing but the Entra ID resources component itself reached the engine: not even the "ops" group.
    expect(captured.map((c) => c.type)).toEqual([ENTRA_RESOURCES]);
  });

  // @new — brief §6a D6 (absent, `{}`)
  test('Scenario: Existing components keep working unchanged', async () => {
    const today: EntraArgs = {
      vaultInfo: vault('kv-dev-orders', 'rg-dev-orders'),
      groups: { ops: {} },
      appRegistrations: { 'orders-api': {} },
      pulumiDeployers: { 'infra-deployer': {} },
    };
    // Each deploy's outputs are read before the next deploy swaps the mock monitor.
    const deploy = async (args: EntraArgs) => {
      const d = await deployEntra('orders-entra', args);
      return { ...d, outputs: await d.pulumi.output(d.result.getOutputs()).promise() };
    };
    const before = await deploy(today);
    const after = await deploy({ ...today, readOnlyAgents: {} });

    // The same resources are created, with or without an empty read-only agents map.
    const resources = (d: typeof before) => d.captured.map((c) => `${c.type} ${c.name}`).sort();
    expect(resources(after)).toEqual(resources(before));
    for (const d of [before, after]) {
      expect(ofType(d.captured, AGENT)).toEqual([]);
      expect(ofType(d.captured, APP_ROLE_ASSIGNMENT)).toEqual([]);
    }

    // The outputs are the same too, plus an empty read-only agents map.
    expect(before.outputs.readOnlyAgents).toEqual({});
    expect(after.outputs).toEqual(before.outputs);
  });
});
