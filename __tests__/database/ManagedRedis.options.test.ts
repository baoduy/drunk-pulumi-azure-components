import { withStack, settle, quietStackHooks, dropExitListenerHooks } from '../testUtils/pulumiMocks';
import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';

/**
 * DRK-2601 — the resource options `ManagedRedis` gives its children: parent chain, teardown order and the
 * replace-on-objectId rule for access policy assignments (mirrors `Redis.AccessPolicyAssignments`); the private
 * DNS zone named after the cluster host; and assignment names Azure accepts (rework round 1, DRK-2787).
 */
const CLUSTER = 'azure-native:redisenterprise:RedisEnterprise';
const subnetInfo = { subnetId: '/subscriptions/s/resourceGroups/rg/x/subnets/s' };
describe('ManagedRedis — child resource options (DRK-2601)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  let spy: ReturnType<typeof captureResourceParents> | undefined;
  afterEach(() => spy?.restore());

  function load() {
    return withStack(
      'dev',
      (p) => {
        spy = captureResourceParents();
        return { pulumi: p, ManagedRedis: require('../../src/database').ManagedRedis };
      },
      (a) => ({
        ...(a.type === CLUSTER ? { hostName: 'cache1.westeurope.redis.azure.net', location: 'westeurope' } : {}),
        ...(a.type === 'azure-native:network:PrivateEndpoint'
          ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] }
          : {}),
      }),
    );
  }

  async function deploy(args: object) {
    const { pulumi, ManagedRedis, captured } = load();
    const component = new ManagedRedis('cache1', { rsGroup: { resourceGroupName: 'rg' }, ...args });
    await settle(pulumi, component.id);
    const of = (type: string) => spy!.captured.filter((c: RegisteredResource) => c.type === type);
    const inputsOf = (type: string) => captured.filter((c) => c.type === type).map((c) => c.inputs);
    return { component, of, inputsOf };
  }

  test('the component is drunk:azure:ManagedRedis and parents the cluster, database and private endpoint', async () => {
    const { component, of } = await deploy({ network: { privateLink: { subnetInfo } } });

    expect(of('drunk:azure:ManagedRedis').map((c) => c.res)).toEqual([component]);
    const [cluster] = of('azure-native:redisenterprise:RedisEnterprise');
    const [database] = of('azure-native:redisenterprise:Database');
    const [endpoint] = of('drunk:azure:PrivateEndpoint');
    [cluster, database, endpoint].forEach((c) => expect(c.parent).toBe(component));
    expect(database.opts.deletedWith).toBe(cluster.res);
    expect(endpoint.opts.dependsOn).toBe(cluster.res);
  });

  test('each identity gets an assignment named after it, replaced when its objectId changes', async () => {
    const { component, of } = await deploy({
      defaultUAssignedId: { id: 'uid-id', clientId: 'c', principalId: 'PRINCIPAL-DEFAULT', resourceName: 'uid' },
      additionalUserAssignedIds: [
        { name: 'app-1', principalId: 'PRINCIPAL-APP1' },
        { name: 'a'.repeat(61), principalId: 'PRINCIPAL-LONG' },
      ],
    });
    const [cluster] = of('azure-native:redisenterprise:RedisEnterprise');
    const [database] = of('azure-native:redisenterprise:Database');
    const assignments = of('azure-native:redisenterprise:AccessPolicyAssignment');

    expect(assignments.map((a) => a.name)).toEqual([
      'cache1-default-uid-policy',
      'cache1-app-1-policy',
      `cache1-${'a'.repeat(61)}-policy`,
    ]);
    // Azure's pattern for the assignment name is ^[A-Za-z0-9]{1,60}$: dashes dropped, cut at 60.
    expect(assignments.map((a) => a.props.accessPolicyAssignmentName)).toEqual(['defaultuid', 'app1', 'a'.repeat(60)]);
    assignments.forEach((a) => {
      expect(a.parent).toBe(component);
      expect(a.opts.dependsOn).toHaveLength(1);
      expect((a.opts.dependsOn as unknown[])[0]).toBe(database.res);
      expect(a.opts.deletedWith).toBe(cluster.res);
      expect(a.opts.replaceOnChanges).toEqual(['user.objectId']);
      expect(a.opts.deleteBeforeReplace).toBe(true);
    });
  });

  test('no identity → no assignment at all', async () => {
    const { of } = await deploy({});
    expect(of('azure-native:redisenterprise:AccessPolicyAssignment')).toHaveLength(0);
  });

  test('privateLink → the DNS zone is the private name of the cluster host, answered by an @ record', async () => {
    const { inputsOf } = await deploy({ network: { privateLink: { subnetInfo } } });

    expect(inputsOf('azure-native:privatedns:PrivateZone').map((z) => z.privateZoneName)).toEqual([
      'cache1.westeurope.privatelink.redis.azure.net',
    ]);
    const records = inputsOf('azure-native:privatedns:PrivateRecordSet');
    expect(records.find((r) => r.relativeRecordSetName === '@')).toEqual(
      expect.objectContaining({ recordType: 'A', aRecords: [{ ipv4Address: '10.0.0.4' }] }),
    );
  });

  const DEFAULT_UID = { id: 'uid-id', clientId: 'c', principalId: 'PRINCIPAL-DEFAULT', resourceName: 'uid' };
  const sameName = (a: string, b: string, n: string) =>
    `ManagedRedis 'cache1': '${a}' and '${b}' give the same access policy assignment name '${n}'. Rename one of them.`;

  test.each([
    [
      'app-1 and app1',
      {
        additionalUserAssignedIds: [
          { name: 'app-1', principalId: 'P1' },
          { name: 'app1', principalId: 'P2' },
        ],
      },
      sameName('app-1', 'app1', 'app1'),
    ],
    [
      'App1 and app1 (Azure names ignore case)',
      {
        additionalUserAssignedIds: [
          { name: 'App1', principalId: 'P1' },
          { name: 'app1', principalId: 'P2' },
        ],
      },
      sameName('App1', 'app1', 'app1'),
    ],
    [
      'an extra default-uid and the default identity',
      { defaultUAssignedId: DEFAULT_UID, additionalUserAssignedIds: [{ name: 'default-uid', principalId: 'P1' }] },
      sameName('defaultUAssignedId', 'default-uid', 'defaultuid'),
    ],
    [
      'two names sharing their first 60 characters',
      {
        additionalUserAssignedIds: [
          { name: `${'a'.repeat(60)}b`, principalId: 'P1' },
          { name: `${'a'.repeat(60)}c`, principalId: 'P2' },
        ],
      },
      sameName(`${'a'.repeat(60)}b`, `${'a'.repeat(60)}c`, 'a'.repeat(60)),
    ],
    [
      'a name with no letter or digit',
      { additionalUserAssignedIds: [{ name: '---', principalId: 'P1' }] },
      "ManagedRedis 'cache1': identity '---' has no letter or digit for its access policy assignment name.",
    ],
  ])(
    '%s → throws at construction naming the identity, before any redisenterprise resource',
    async (_l, args, message) => {
      const { pulumi, ManagedRedis, captured } = load();
      let error: unknown;
      try {
        await settle(pulumi, new ManagedRedis('cache1', { rsGroup: { resourceGroupName: 'rg' }, ...args }).id);
      } catch (e) {
        error = e;
      } finally {
        // Let pending registrations land on this case's mock monitor before the next case swaps it.
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(error).toEqual(new Error(message));
      expect(captured.filter((c) => c.type.startsWith('azure-native:redisenterprise:'))).toEqual([]);
    },
  );
});
