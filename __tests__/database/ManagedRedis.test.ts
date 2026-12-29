import {
  withStack,
  settle,
  asSecret,
  quietStackHooks,
  dropExitListenerHooks,
  Captured,
} from '../testUtils/pulumiMocks';

/**
 * DRK-2601 — Azure Managed Redis component (`ManagedRedis`, `azure-native:redisenterprise`).
 * Scope: DRK-2601 description + product-owner's "Recorded: all seven guesses…" comment (owner `approved` 2026-12-29),
 * brief DRK-2785 §6 rules R1–R8 and §6a input domain D1–D10.
 *
 * Connection-string formats are `Redis`'s (`src/database/Redis.ts:267-281`) with port 6380 replaced by 10000,
 * as the brief's §3 row 4 asks. `isPrd` is read at module load, so every case reloads the component through
 * `withStack` under an explicit stack name.
 */

const CLUSTER = 'azure-native:redisenterprise:RedisEnterprise';
const DATABASE = 'azure-native:redisenterprise:Database';
const ASSIGNMENT = 'azure-native:redisenterprise:AccessPolicyAssignment';
const LIST_KEYS = 'azure-native:redisenterprise:listDatabaseKeys';
const PRIVATE_ENDPOINT = 'azure-native:network:PrivateEndpoint';
const VAULT_SECRET = 'drunk-pulumi:vault:VaultSecretResourceMock';

// Non-empty on purpose: an empty host would make every host assertion vacuous.
const HOST = 'cache1.eastus.redis.azure.net';
const KEY = 'MR-PRIMARY-KEY';

const SUBNET_ID = '/subscriptions/s/resourceGroups/rg/providers/Microsoft.Network/virtualNetworks/vnet/subnets/snet';
const privateLink = { subnetInfo: { subnetId: SUBNET_ID } };
const vaultInfo = { resourceGroupName: 'rg-vault', resourceName: 'kv1', id: 'kv1_id' };
const defaultUAssignedId = {
  id: 'uid-default-id',
  clientId: 'CLIENT-DEFAULT',
  principalId: 'PRINCIPAL-DEFAULT',
  resourceName: 'uid-default',
  resourceGroupName: 'rg',
};
const baseArgs = { rsGroup: { resourceGroupName: 'rg', location: 'eastus' } };

const GUARD_MESSAGE =
  "ManagedRedis 'cache1' is open to the internet, which is not allowed in prd. " +
  'Use `network.privateLink` without `publicNetworkAccess: true`.';

const SECRET_SIG_KEY = Object.keys(asSecret(undefined))[0];
const unwrap = (v: any) => (v && typeof v === 'object' && SECRET_SIG_KEY in v ? v.value : v);

const state = (args: { type: string }) => ({
  ...(args.type === CLUSTER ? { hostName: HOST } : {}),
  // PrivateEndpoint reads customDnsConfigs[].ipAddresses back off its own resource state.
  ...(args.type === PRIVATE_ENDPOINT ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] } : {}),
});

/** Loads `ManagedRedis` through the `database` barrel under `stack`, recording every `listDatabaseKeys` invoke. */
function load(stack: string) {
  const listKeysCalls: any[] = [];
  const loaded = withStack(
    stack,
    (p) => ({ pulumi: p, ManagedRedis: require('../../src/database').ManagedRedis }),
    state,
    (call) => {
      if (call.token !== LIST_KEYS) return undefined;
      listKeysCalls.push(call.inputs);
      return { primaryKey: KEY, secondaryKey: 'MR-SECONDARY-KEY' };
    },
  );
  return { ...loaded, listKeysCalls };
}

/** Deploys `ManagedRedis('cache1', baseArgs + args)` under `stack` and settles every child registration. */
async function deploy(args: object, stack = 'dev') {
  const { pulumi, ManagedRedis, captured, listKeysCalls } = load(stack);
  const component = new ManagedRedis('cache1', { ...baseArgs, ...args });
  await settle(pulumi, component.id);

  const byType = (type: string) => captured.filter((c: Captured) => c.type === type);
  const [cluster] = byType(CLUSTER);
  expect(byType(CLUSTER)).toHaveLength(1);
  return { pulumi, component, captured, listKeysCalls, byType, cluster };
}

/** Constructs `ManagedRedis` under `stack` and returns what it threw (undefined when it did not) and the captures. */
async function construct(args: object, stack: string) {
  const { ManagedRedis, captured } = load(stack);
  let error: Error | undefined;
  try {
    new ManagedRedis('cache1', { ...baseArgs, ...args });
  } catch (e) {
    error = e as Error;
  } finally {
    // Let pending registrations finish on this case's mock monitor before the next `withStack` swaps it.
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return { error, captured };
}

const resolve = <T>(pulumi: typeof import('@pulumi/pulumi'), value: T) =>
  new Promise<any>((done) => pulumi.output(value).apply(done));

/** The vault secrets written to kv1, by secret name; `raw` keeps the secret envelopes. */
function vaultValues(captured: Captured[], raw = false) {
  const secrets = captured.filter((c) => c.type === VAULT_SECRET);
  secrets.forEach((s) => expect(s.inputs.vaultName).toBe('kv1'));
  return Object.fromEntries(secrets.map((s) => [s.inputs.name, raw ? s.inputs.value : unwrap(s.inputs.value)]));
}

describe('ManagedRedis (DRK-2601)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  describe('S1 — SKU and HA defaults', () => {
    test.each([
      ['no sku → Balanced_B0', undefined, { name: 'Balanced_B0' }],
      ['sku Balanced_B1 → Balanced_B1', { name: 'Balanced_B1' }, { name: 'Balanced_B1' }],
    ])('R1 %s; TLS 1.2', async (_label, sku, expected) => {
      const { cluster } = await deploy({ sku });
      expect(cluster.inputs.sku).toEqual(expected);
      expect(cluster.inputs.minimumTlsVersion).toBe('1.2');
    });

    test.each([
      ['prd', undefined, 'Enabled'],
      ['dev', undefined, 'Disabled'],
      ['dev', true, 'Enabled'],
      ['prd', false, 'Disabled'],
    ])('R2 stack %s, highAvailability %s → %s', async (stack, highAvailability, expected) => {
      const { cluster } = await deploy({ highAvailability, network: { privateLink } }, stack);
      expect(cluster.inputs.highAvailability).toBe(expected);
    });
  });

  describe('S2 — prd refuses an internet-reachable Managed Redis', () => {
    test.each([
      ['no network', undefined],
      ['privateLink + publicNetworkAccess true', { privateLink, publicNetworkAccess: true }],
      ['publicNetworkAccess true only', { publicNetworkAccess: true }],
    ])(
      'R3 prd, %s → throws naming ManagedRedis and the name, before any redisenterprise resource',
      async (_l, network) => {
        const { error, captured } = await construct({ network }, 'prd');
        expect(error).toBeInstanceOf(Error);
        expect(error!.message).toBe(GUARD_MESSAGE);
        expect(captured.filter((c) => c.type.startsWith('azure-native:redisenterprise:'))).toEqual([]);
      },
    );

    test.each([
      ['prd', 'privateLink only', { privateLink }],
      ['dev', 'no network', undefined],
    ])('R3 stack %s, %s → accepted, the cluster is created', async (stack, _l, network) => {
      const { byType } = await deploy({ network }, stack);
      expect(byType(CLUSTER)).toHaveLength(1);
    });
  });

  describe('S3 — public network access mapping', () => {
    test.each([
      ['no network → Enabled', undefined, 'Enabled'],
      ['privateLink → Disabled', { privateLink }, 'Disabled'],
      ['privateLink + publicNetworkAccess true → Enabled', { privateLink, publicNetworkAccess: true }, 'Enabled'],
      ['publicNetworkAccess true → Enabled', { publicNetworkAccess: true }, 'Enabled'],
    ])('R4 %s (cluster publicNetworkAccess)', async (_l, network, expected) => {
      const { cluster } = await deploy({ network });
      expect(cluster.inputs.publicNetworkAccess).toBe(expected);
    });
  });

  describe('S4 — access keys off by default, on by opt-in', () => {
    test.each([
      ['unset', undefined],
      ['false', false],
    ])('R5 enableAccessKeyAuthentication %s → Disabled, no listDatabaseKeys, no password', async (_l, enable) => {
      const { pulumi, component, byType, listKeysCalls } = await deploy({ enableAccessKeyAuthentication: enable });

      expect(byType(DATABASE).map((d) => d.inputs.accessKeysAuthentication)).toEqual(['Disabled']);
      expect(listKeysCalls).toEqual([]);
      expect(component.credentials.password).toBeUndefined();
      expect(await resolve(pulumi, component.getOutputs().credentials)).toEqual({ host: HOST, port: '10000' });
    });

    test('R5 enableAccessKeyAuthentication true → Enabled, key fetched once and secret-marked in the outputs', async () => {
      const { pulumi, component, byType, listKeysCalls, cluster } = await deploy({
        enableAccessKeyAuthentication: true,
      });

      expect(byType(DATABASE).map((d) => d.inputs.accessKeysAuthentication)).toEqual(['Enabled']);
      expect(listKeysCalls).toEqual([{ clusterName: cluster.name, databaseName: 'default', resourceGroupName: 'rg' }]);
      expect(await resolve(pulumi, component.getOutputs().credentials)).toEqual({
        host: HOST,
        port: '10000',
        password: KEY,
      });
      expect(await component.credentials.password.isSecret).toBe(true);
    });
  });

  describe('S5 — vault secrets keep Redis names with port 10000', () => {
    test('R8 no vaultInfo → no vault secret', async () => {
      const { captured } = await deploy({ enableAccessKeyAuthentication: true });
      expect(vaultValues(captured)).toEqual({});
    });

    test('R8 vaultInfo, keys off → the 6 key-less secrets', async () => {
      const { captured } = await deploy({ vaultInfo });
      expect(vaultValues(captured)).toEqual({
        'cache1-redis-host': 'cache1.eastus.redis.azure.net',
        'cache1-redis-port': '10000',
        'cache1-redis-conn-nodejs': 'rediss://cache1.eastus.redis.azure.net:10000',
        'cache1-redis-conn-dotnet': 'cache1.eastus.redis.azure.net:10000,ssl=True,abortConnect=False',
        'cache1-redis-conn-python': 'rediss://cache1.eastus.redis.azure.net:10000',
        'cache1-redis-conn': 'cache1.eastus.redis.azure.net:10000,ssl=True,abortConnect=False',
      });
    });

    test('R8 vaultInfo, keys on → the 7 secrets; the key and every string carrying it are secret-marked', async () => {
      const { captured } = await deploy({ vaultInfo, enableAccessKeyAuthentication: true });
      const keyed = {
        'cache1-redis-pass': 'MR-PRIMARY-KEY',
        'cache1-redis-conn-nodejs': 'rediss://:MR-PRIMARY-KEY@cache1.eastus.redis.azure.net:10000',
        'cache1-redis-conn-dotnet':
          'cache1.eastus.redis.azure.net:10000,password=MR-PRIMARY-KEY,ssl=True,abortConnect=False',
        'cache1-redis-conn-python': 'rediss://:MR-PRIMARY-KEY@cache1.eastus.redis.azure.net:10000',
        'cache1-redis-conn': 'cache1.eastus.redis.azure.net:10000,password=MR-PRIMARY-KEY,ssl=True,abortConnect=False',
      };

      expect(vaultValues(captured)).toEqual({
        'cache1-redis-host': 'cache1.eastus.redis.azure.net',
        'cache1-redis-port': '10000',
        ...keyed,
      });
      const secretMarked = Object.fromEntries(Object.entries(keyed).map(([name, value]) => [name, asSecret(value)]));
      expect(vaultValues(captured, true)).toEqual(expect.objectContaining(secretMarked));
    });
  });

  describe('S6 — identities get the default access policy; identity type mapping', () => {
    const extras = [
      { name: 'app1', principalId: 'PRINCIPAL-APP1' },
      { name: 'app2', principalId: 'PRINCIPAL-APP2' },
    ];

    test.each([
      ['no identity', {}, []],
      ['default only', { defaultUAssignedId }, ['PRINCIPAL-DEFAULT']],
      ['additionalUserAssignedIds []', { additionalUserAssignedIds: [] }, []],
      [
        'default + 2 extra',
        { defaultUAssignedId, additionalUserAssignedIds: extras },
        ['PRINCIPAL-APP1', 'PRINCIPAL-APP2', 'PRINCIPAL-DEFAULT'],
      ],
    ])('R6 %s → one default-policy assignment per identity', async (_l, args, objectIds) => {
      const { byType, cluster } = await deploy(args);
      const assignments = byType(ASSIGNMENT).map((a) => a.inputs);

      expect(assignments.map((a) => a.user.objectId).sort()).toEqual(objectIds);
      assignments.forEach((a) =>
        expect(a).toEqual(
          expect.objectContaining({
            accessPolicyName: 'default',
            databaseName: 'default',
            clusterName: cluster.name,
            resourceGroupName: 'rg',
          }),
        ),
      );
    });

    test.each([
      ['neither → no identity', {}, undefined],
      ['enableResourceIdentity → SystemAssigned', { enableResourceIdentity: true }, { type: 'SystemAssigned' }],
      [
        'defaultUAssignedId → UserAssigned',
        { defaultUAssignedId },
        { type: 'UserAssigned', userAssignedIdentities: ['uid-default-id'] },
      ],
      [
        'both → SystemAssigned, UserAssigned',
        { enableResourceIdentity: true, defaultUAssignedId },
        { type: 'SystemAssigned, UserAssigned', userAssignedIdentities: ['uid-default-id'] },
      ],
    ])('identity from %s', async (_l, args, expected) => {
      const { cluster } = await deploy(args);
      expect(cluster.inputs.identity).toEqual(expected);
    });
  });

  describe('S7 — private endpoint for Managed Redis (component wiring)', () => {
    test('privateLink → one endpoint to the cluster in group redisEnterprise, exposed in getOutputs()', async () => {
      const { pulumi, component, byType, cluster } = await deploy({ network: { privateLink } });

      const endpoints = byType(PRIVATE_ENDPOINT);
      expect(endpoints).toHaveLength(1);
      expect(endpoints[0].inputs.privateLinkServiceConnections).toEqual([
        expect.objectContaining({ groupIds: ['redisEnterprise'], privateLinkServiceId: `${cluster.name}_id` }),
      ]);
      const outputs = await resolve(pulumi, component.getOutputs());
      expect(outputs).toEqual(
        expect.objectContaining({ id: `${cluster.name}_id`, resourceName: cluster.name, resourceGroupName: 'rg' }),
      );
      expect(outputs.privateLink).toBeDefined();
    });

    test('no privateLink → no endpoint, privateLink undefined', async () => {
      const { component, byType } = await deploy({});
      expect(byType(PRIVATE_ENDPOINT)).toEqual([]);
      expect(component.privateLink).toBeUndefined();
    });
  });

  describe('S8 — clustering policy default', () => {
    test.each([
      ['unset → EnterpriseCluster', undefined, 'EnterpriseCluster'],
      ['OSSCluster → OSSCluster', 'OSSCluster', 'OSSCluster'],
    ])('R7 clusteringPolicy %s; database "default", Encrypted, port 10000', async (_l, policy, expected) => {
      const { byType, cluster } = await deploy({ clusteringPolicy: policy });
      expect(byType(DATABASE).map((d) => d.inputs)).toEqual([
        expect.objectContaining({
          clusterName: cluster.name,
          databaseName: 'default',
          clusteringPolicy: expected,
          clientProtocol: 'Encrypted',
          port: 10000,
          resourceGroupName: 'rg',
        }),
      ]);
    });
  });
});
