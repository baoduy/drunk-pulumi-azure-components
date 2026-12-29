import { withStack, settle, quietStackHooks, dropExitListenerHooks } from '../testUtils/pulumiMocks';
import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';

/**
 * DRK-2601 — the resource options `ManagedRedis` gives its children: parent chain, teardown order and the
 * replace-on-objectId rule for access policy assignments (mirrors `Redis.AccessPolicyAssignments`).
 */
describe('ManagedRedis — child resource options (DRK-2601)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  let spy: ReturnType<typeof captureResourceParents> | undefined;
  afterEach(() => spy?.restore());

  async function deploy(args: object) {
    const { pulumi, ManagedRedis } = withStack(
      'dev',
      (p) => {
        spy = captureResourceParents();
        return { pulumi: p, ManagedRedis: require('../../src/database').ManagedRedis };
      },
      (a) =>
        a.type === 'azure-native:network:PrivateEndpoint' ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] } : {},
    );
    const component = new ManagedRedis('cache1', { rsGroup: { resourceGroupName: 'rg' }, ...args });
    await settle(pulumi, component.id);
    const of = (type: string) => spy!.captured.filter((c: RegisteredResource) => c.type === type);
    return { component, of };
  }

  test('the component is drunk:azure:ManagedRedis and parents the cluster, database and private endpoint', async () => {
    const { component, of } = await deploy({
      network: { privateLink: { subnetInfo: { subnetId: '/subscriptions/s/resourceGroups/rg/x/subnets/s' } } },
    });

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
});
