import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';
import {
  AGENT,
  APP_ROLE_ASSIGNMENT,
  KV_DRUNK_PROD,
  VAULT_SECRET,
  deployed,
  expectedGrants,
  graphGrantsOf,
  ofType,
  readOnlyAgentHooks,
} from './readOnlyAgentHarness';

const NAME = 'agent-readonly';
const APP_REGISTRATION = 'drunk:azure:AppRegistration';
const VAULT_SECRETS = 'drunk:azure:VaultSecrets';

/** Deploys `build` with the parent spy on; returns every registration with its parent and options. */
async function deployWithParents(build: Parameters<typeof deployed>[0]) {
  let spy: ReturnType<typeof captureResourceParents> | undefined;
  try {
    const d = await deployed((m) => {
      spy = captureResourceParents();
      return build(m);
    });
    return { ...d, registered: spy!.captured };
  } finally {
    spy?.restore();
  }
}

const one = (registered: RegisteredResource[], type: string) => {
  const found = registered.filter((r) => r.type === type);
  expect(found).toHaveLength(1);
  return found[0];
};

describe('ReadOnlyAgentApp — defaults and resource tree', () => {
  readOnlyAgentHooks();

  test('constructed with no args, it is granted exactly the Graph read set', async () => {
    const { captured } = await deployed(({ azAd }) => new azAd.ReadOnlyAgentApp(NAME));

    expect(graphGrantsOf(captured, NAME)).toEqual(expectedGrants(NAME));
  });

  test('its app registration, Graph grants and own vault secrets sit under it; the grants go with the app', async () => {
    const { registered } = await deployWithParents(
      ({ azAd }) => new azAd.ReadOnlyAgentApp(NAME, { vaultInfo: KV_DRUNK_PROD }),
    );

    const agent = one(registered, AGENT).res;
    const app = one(registered, APP_REGISTRATION);
    expect(app.parent).toBe(agent);

    const grants = registered.filter((r) => r.type === APP_ROLE_ASSIGNMENT);
    expect(grants).toHaveLength(11);
    for (const g of grants) {
      expect(g.parent).toBe(agent);
      expect(g.opts.deletedWith).toBe(app.res);
    }

    // AppRegistration's vault secrets (client id, principal id) and the agent's own (tenant id, application id).
    const parents = registered.filter((r) => r.type === VAULT_SECRETS).map((r) => r.parent);
    expect(parents).toHaveLength(2);
    expect(parents).toContain(agent);
    expect(parents).toContain(app.res);
  });

  test('the tenant id and application id secrets are labelled with the agent', async () => {
    const { captured } = await deployed(({ azAd }) => new azAd.ReadOnlyAgentApp(NAME, { vaultInfo: KV_DRUNK_PROD }));

    const labels = ofType(captured, VAULT_SECRET)
      .filter((s) => [`${NAME}-tenant-id`, `${NAME}-application-id`].includes(s.name))
      .map((s) => [s.name, s.inputs.contentType])
      .sort(([a], [b]) => a.localeCompare(b));
    expect(labels).toEqual([
      [`${NAME}-application-id`, `ReadOnlyAgentApp:${NAME}`],
      [`${NAME}-tenant-id`, `ReadOnlyAgentApp:${NAME}`],
    ]);
  });

  test('in the entry component, each agent sits under the component', async () => {
    const { registered } = await deployWithParents(
      ({ EntraIDResources }) => new EntraIDResources('drunk-entra', { readOnlyAgents: { monitor: {} } }),
    );

    expect(one(registered, AGENT).parent).toBe(one(registered, 'drunk:azure:EntraIDResources').res);
  });
});
