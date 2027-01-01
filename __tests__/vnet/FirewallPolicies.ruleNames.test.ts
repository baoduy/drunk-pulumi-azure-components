/** DRK-2955 §4: the AKS group keeps its default name, Allow action, priority and existing rule names. */
import * as pulumi from '@pulumi/pulumi';
import { allowsAksPolicies } from '../../src/vnet/FirewallPolicies';

type Collection = { action?: { type: string }; rules?: { name: string }[] };

describe('allowsAksPolicies rule identity', () => {
  test('the default group is "aks", Allow, at the given priority, with the existing rule names', async () => {
    const policy = allowsAksPolicies({
      priority: 200,
      subnetAddressSpaces: ['10.20.0.0/22'],
      dnsServers: ['10.10.0.4'],
    }).build();
    const collections = await new Promise<Collection[]>((resolve) =>
      pulumi.output(policy.ruleCollections).apply((c) => resolve((c ?? []) as unknown as Collection[])),
    );

    expect(policy.name).toBe('aks');
    expect(policy.priority).toBe(200);
    expect(collections.map((c) => c.action)).toEqual([{ type: 'Allow' }, { type: 'Allow' }]);
    expect(collections.flatMap((c) => (c.rules ?? []).map((r) => r.name))).toEqual([
      'aks-dns-net',
      'aks-aks-monitor-net',
      'aks-azure-resources-app',
    ]);
  });
});
