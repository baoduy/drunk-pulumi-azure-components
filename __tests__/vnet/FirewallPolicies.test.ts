/**
 * Acceptance tests for DRK-2952 §5 — firewall rules for public AKS, private AKS and Cloudflare tunnels.
 * One test per Gherkin scenario / example row; expected values are literals copied from the spec.
 */
import * as pulumi from '@pulumi/pulumi';
import * as fp from '../../src/vnet/FirewallPolicies';
import { allowsAksPolicies, allowsCloudflareTunnels, defaultDeniedPolicies } from '../../src/vnet/FirewallPolicies';
import { RulePolicyArgs } from '../../src/vnet/Firewall';

type Rule = {
  name: string;
  ruleType: string;
  sourceAddresses?: string[];
  destinationAddresses?: string[];
  destinationPorts?: string[];
  ipProtocols?: string[];
  targetFqdns?: string[];
  protocols?: { protocolType: string; port: number }[];
};
type Collection = { action?: { type: string }; rules?: Rule[] };

/** Unwraps every Pulumi Input in the built group and returns its collections. */
const collectionsOf = (policy: RulePolicyArgs) =>
  new Promise<Collection[]>((resolve) =>
    pulumi.output(policy).apply((p) => resolve((p.ruleCollections ?? []) as unknown as Collection[])),
  );
const rulesOf = async (policy: RulePolicyArgs) => (await collectionsOf(policy)).flatMap((c) => c.rules ?? []);

const isHttps443 = (r: Rule) => (r.protocols ?? []).some((p) => p.protocolType === 'Https' && p.port === 443);
/** Hosts the source may reach on HTTPS 443 through application rules. */
const hostsOn443 = (rules: Rule[], source: string) =>
  rules
    .filter((r) => r.ruleType === 'ApplicationRule' && isHttps443(r) && (r.sourceAddresses ?? []).includes(source))
    .flatMap((r) => r.targetFqdns ?? []);
const allFqdns = (rules: Rule[]) => rules.flatMap((r) => r.targetFqdns ?? []);
const netRulesOnPort = (rules: Rule[], port: string) =>
  rules.filter((r) => r.ruleType === 'NetworkRule' && (r.destinationPorts ?? []).includes(port));

const subnet = '10.20.0.0/22';
const aks = (setup: 'public' | 'private', extra: Partial<Parameters<typeof allowsAksPolicies>[0]> = {}) =>
  rulesOf(
    allowsAksPolicies({
      name: 'aks-sea',
      priority: 200,
      privateCluster: setup === 'private',
      subnetAddressSpaces: [subnet],
      ...extra,
    }).build(),
  );

const cfSubnet = '10.30.0.0/24';
const cf = (extra: Partial<Parameters<typeof allowsCloudflareTunnels>[0]> = {}) =>
  rulesOf(allowsCloudflareTunnels({ priority: 300, sourceAddresses: [cfSubnet], ...extra }));

const setups: Array<'public' | 'private'> = ['public', 'private'];

describe('Feature: Firewall rules for public AKS, private AKS and Cloudflare tunnels', () => {
  describe('Scenario Outline: Old helpers are gone', () => {
    test.each([
      ['general allow-list helper', 'defaultAllowedPolicies'],
      ['list of common Azure ports', 'allAzurePorts'],
    ])('the package does not offer the %s', (_helper, exportName) => {
      expect(exportName in fp).toBe(false);
    });
  });

  describe('Scenario Outline: Both AKS setups reach the core AKS hosts', () => {
    test.each(setups)('%s cluster: the subnet may reach the core hosts on HTTPS 443', async (setup) => {
      const hosts = hostsOn443(await aks(setup), subnet);
      expect(hosts).toEqual(
        expect.arrayContaining([
          'mcr.microsoft.com',
          '*.data.mcr.microsoft.com',
          'mcr-0001.mcr-msedge.net',
          'management.azure.com',
          'login.microsoftonline.com',
          'packages.microsoft.com',
          'acs-mirror.azureedge.net',
          'packages.aks.azure.com',
        ]),
      );
    });
  });

  describe('Scenario Outline: Both AKS setups reach monitoring, Defender and Azure Policy', () => {
    test.each(setups)('%s cluster: the subnet may reach the AzureMonitor service tag on TCP 443', async (setup) => {
      const monitor = netRulesOnPort(await aks(setup), '443').filter(
        (r) =>
          (r.destinationAddresses ?? []).includes('AzureMonitor') &&
          (r.ipProtocols ?? []).includes('TCP') &&
          (r.sourceAddresses ?? []).includes(subnet),
      );
      expect(monitor).toHaveLength(1);
    });

    test.each(setups)(
      '%s cluster: the subnet may reach the monitoring and policy hosts on HTTPS 443',
      async (setup) => {
        const hosts = hostsOn443(await aks(setup), subnet);
        expect(hosts).toEqual(
          expect.arrayContaining([
            '*.ods.opinsights.azure.com',
            '*.oms.opinsights.azure.com',
            'dc.services.visualstudio.com',
            '*.in.applicationinsights.azure.com',
            '*.monitoring.azure.com',
            'global.handler.control.monitor.azure.com',
            'southeastasia.handler.control.monitor.azure.com',
            '*.ingest.monitor.azure.com',
            '*.metrics.ingest.monitor.azure.com',
            '*.cloud.defender.microsoft.com',
            'data.policy.core.windows.net',
            'store.policy.core.windows.net',
          ]),
        );
      },
    );
  });

  describe('Scenario: A public cluster reaches its API server address', () => {
    test('the nodes may reach "*.hcp.southeastasia.azmk8s.io" on HTTPS 443', async () => {
      expect(hostsOn443(await aks('public'), subnet)).toContain('*.hcp.southeastasia.azmk8s.io');
    });

    test('privateCluster left undefined counts as public', async () => {
      const rules = await rulesOf(allowsAksPolicies({ priority: 200, subnetAddressSpaces: [subnet] }).build());
      expect(hostsOn443(rules, subnet)).toContain('*.hcp.southeastasia.azmk8s.io');
    });
  });

  describe('Scenario: A private cluster gets no public API server address', () => {
    test('no rule allows "*.hcp.southeastasia.azmk8s.io"', async () => {
      expect(allFqdns(await aks('private'))).not.toContain('*.hcp.southeastasia.azmk8s.io');
    });
  });

  describe('Scenario Outline: No legacy tunnel or time sync ports', () => {
    test.each([
      ['public', 'UDP', '1194'],
      ['public', 'TCP', '9000'],
      ['public', 'UDP', '123'],
      ['private', 'UDP', '1194'],
      ['private', 'TCP', '9000'],
      ['private', 'UDP', '123'],
    ] as const)('%s cluster: no rule allows %s port %s', async (setup, protocol, port) => {
      const rules = netRulesOnPort(await aks(setup), port).filter((r) => (r.ipProtocols ?? []).includes(protocol));
      expect(rules).toEqual([]);
    });
  });

  describe('Scenario Outline: DNS goes only to the named DNS server', () => {
    test.each(setups)(
      '%s cluster: the subnet may reach "10.10.0.4" on TCP 53 and UDP 53, nothing else on 53',
      async (setup) => {
        const dns = netRulesOnPort(await aks(setup, { dnsServers: ['10.10.0.4'] }), '53');
        expect(dns).toHaveLength(1);
        expect(dns[0].sourceAddresses).toEqual([subnet]);
        expect(dns[0].destinationAddresses).toEqual(['10.10.0.4']);
        expect(dns[0].destinationPorts).toEqual(['53']);
        expect([...(dns[0].ipProtocols ?? [])].sort()).toEqual(['TCP', 'UDP']);
      },
    );
  });

  describe('Scenario Outline: No DNS server named means no DNS rule', () => {
    test.each(setups)('%s cluster with no DNS server named: no rule allows port 53', async (setup) => {
      expect(netRulesOnPort(await aks(setup), '53')).toEqual([]);
    });

    test.each(setups)('%s cluster with an empty DNS server list: no rule allows port 53', async (setup) => {
      expect(netRulesOnPort(await aks(setup, { dnsServers: [] }), '53')).toEqual([]);
    });
  });

  describe('Scenario: Only the named storage account is reachable', () => {
    test('the nodes may reach "drunkstg01.blob.core.windows.net" and no rule allows "*.blob.core.windows.net"', async () => {
      const rules = await aks('private', { allowsStorageAccounts: ['drunkstg01'] });
      expect(hostsOn443(rules, subnet)).toContain('drunkstg01.blob.core.windows.net');
      expect(allFqdns(rules)).not.toContain('*.blob.core.windows.net');
    });

    test.each([
      ['undefined', undefined],
      ['an empty list', []],
    ])('with %s storage accounts no ".blob." host is allowed', async (_label, allowsStorageAccounts) => {
      const rules = await aks('private', { allowsStorageAccounts });
      expect(allFqdns(rules).filter((h) => h.includes('.blob.'))).toEqual([]);
    });
  });

  describe('Scenario: The named container registry stays reachable', () => {
    test('the nodes may reach "drunkacr.azurecr.io" on HTTPS 443', async () => {
      expect(hostsOn443(await aks('private', { allowsAcrs: ['drunkacr'] }), subnet)).toContain('drunkacr.azurecr.io');
    });
  });

  describe('Scenario: Microsoft Graph is not reachable from AKS', () => {
    test('no rule allows "graph.microsoft.com"', async () => {
      expect(allFqdns(await aks('public'))).not.toContain('graph.microsoft.com');
    });
  });

  describe('Scenario: Every AKS rule applies only to the named subnets', () => {
    test('every rule applies only to "10.20.0.0/22" and "10.20.4.0/22"', async () => {
      const rules = await rulesOf(
        allowsAksPolicies({
          name: 'aks-sea',
          priority: 200,
          subnetAddressSpaces: ['10.20.0.0/22', '10.20.4.0/22'],
        }).build(),
      );
      expect(rules.length).toBeGreaterThan(0);
      rules.forEach((r) => expect(r.sourceAddresses).toEqual(['10.20.0.0/22', '10.20.4.0/22']));
    });
  });

  describe('Rule R2: no allow rule has a "*" destination address or host', () => {
    test.each(setups)('%s cluster with DNS and storage named', async (setup) => {
      const rules = await aks(setup, { dnsServers: ['10.10.0.4'], allowsStorageAccounts: ['drunkstg01'] });
      expect(rules.flatMap((r) => r.destinationAddresses ?? [])).not.toContain('*');
      expect(allFqdns(rules)).not.toContain('*');
    });

    test('Cloudflare tunnel with the internal rule', async () => {
      const rules = await cf({ internalDestinationAddresses: ['10.20.8.10'], internalDestinationPorts: ['443'] });
      expect(rules.flatMap((r) => r.destinationAddresses ?? [])).not.toContain('*');
      expect(allFqdns(rules)).not.toContain('*');
    });
  });

  describe('Scenario: The tunnel reaches the 20 Cloudflare edge addresses', () => {
    test('"10.30.0.0/24" may reach the 20 region1 and region2 IPv4 addresses on TCP 7844 and UDP 7844', async () => {
      const edge = netRulesOnPort(await cf(), '7844');
      expect(edge).toHaveLength(1);
      expect(edge[0].sourceAddresses).toEqual([cfSubnet]);
      expect(edge[0].destinationPorts).toEqual(['7844']);
      expect([...(edge[0].ipProtocols ?? [])].sort()).toEqual(['TCP', 'UDP']);
      expect([...(edge[0].destinationAddresses ?? [])].sort()).toEqual(
        [
          '198.41.192.167',
          '198.41.192.67',
          '198.41.192.57',
          '198.41.192.107',
          '198.41.192.27',
          '198.41.192.7',
          '198.41.192.227',
          '198.41.192.47',
          '198.41.192.37',
          '198.41.192.77',
          '198.41.200.13',
          '198.41.200.193',
          '198.41.200.33',
          '198.41.200.233',
          '198.41.200.53',
          '198.41.200.63',
          '198.41.200.113',
          '198.41.200.73',
          '198.41.200.43',
          '198.41.200.23',
        ].sort(),
      );
    });
  });

  describe('Scenario: The tunnel reaches exactly the Cloudflare service hosts on 443', () => {
    test('the subnet may reach exactly the five service hosts on HTTPS 443', async () => {
      const rules = await cf();
      expect([...hostsOn443(rules, cfSubnet)].sort()).toEqual(
        [
          'api.cloudflare.com',
          'update.argotunnel.com',
          'api.cftunnel.com',
          'pqtunnels.cloudflareresearch.com',
          '*.cloudflareaccess.com',
        ].sort(),
      );
    });

    test('no web rule allows any host on port 7844', async () => {
      const appPorts = (await cf())
        .filter((r) => r.ruleType === 'ApplicationRule')
        .flatMap((r) => (r.protocols ?? []).map((p) => p.port));
      expect(appPorts).not.toContain(7844);
    });
  });

  describe('Scenario: Every Cloudflare rule applies only to the named sources', () => {
    test('every rule applies only to "10.30.0.0/24"', async () => {
      const rules = await cf();
      expect(rules.length).toBeGreaterThan(0);
      rules.forEach((r) => expect(r.sourceAddresses).toEqual([cfSubnet]));
    });
  });

  describe('Scenario Outline: The internal rule needs both addresses and ports', () => {
    const internalRules = (rules: Rule[]) => rules.filter((r) => r.name === 'cf-tunnels-internal-net');

    test('addresses "10.20.8.10", ports "443": the subnet may reach "10.20.8.10" on TCP 443', async () => {
      const internal = internalRules(
        await cf({ internalDestinationAddresses: ['10.20.8.10'], internalDestinationPorts: ['443'] }),
      );
      expect(internal).toHaveLength(1);
      expect(internal[0].sourceAddresses).toEqual([cfSubnet]);
      expect(internal[0].destinationAddresses).toEqual(['10.20.8.10']);
      expect(internal[0].destinationPorts).toEqual(['443']);
      expect(internal[0].ipProtocols).toEqual(['TCP']);
    });

    test.each([
      ['"10.20.8.10"', 'none', ['10.20.8.10'], undefined],
      ['none', '"443"', undefined, ['443']],
      ['"10.20.8.10"', 'an empty list', ['10.20.8.10'], []],
      ['an empty list', '"443"', [], ['443']],
    ])(
      'addresses %s, ports %s: there is no internal rule',
      async (_a, _p, internalDestinationAddresses, internalDestinationPorts) => {
        expect(internalRules(await cf({ internalDestinationAddresses, internalDestinationPorts }))).toEqual([]);
      },
    );
  });

  describe('Scenario: The deny-all group still blocks everything else', () => {
    test('every host is denied on HTTP 80, HTTPS 443 and MSSQL 1433', async () => {
      const collections = await collectionsOf(defaultDeniedPolicies());
      expect(collections).toHaveLength(1);
      expect(collections[0].action).toEqual({ type: 'Deny' });
      const rules = collections[0].rules ?? [];
      expect(rules).toHaveLength(1);
      expect(rules[0].sourceAddresses).toEqual(['*']);
      expect(rules[0].targetFqdns).toEqual(['*']);
      expect(rules[0].protocols).toEqual([
        { protocolType: 'Http', port: 80 },
        { protocolType: 'Https', port: 443 },
        { protocolType: 'Mssql', port: 1433 },
      ]);
    });
  });
});
