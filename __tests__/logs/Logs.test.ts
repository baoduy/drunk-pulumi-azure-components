import { withStack, restoreStack } from '../testUtils/pulumiMocks';

/**
 * DRK-1073 / D1073-2: Logs.createStorage() forwards `storage.allowSharedKeyAccess` to
 * StorageAccount, which derives `defaultToOAuthAuthentication: !props.allowSharedKeyAccess`
 * (src/storage/StorageAccount.ts:89). The security outcome is that derived flag on the
 * created azure-native storage account, not the input prop echoed back — so every scenario
 * below asserts both `allowSharedKeyAccess` and `defaultToOAuthAuthentication` on the
 * captured `azure-native:storage:StorageAccount` resource.
 */

const baseArgs = {
  rsGroup: { resourceGroupName: 'rg' },
};

function createLogs(Logs: typeof import('../../src/logs/Logs').Logs, props: any = {}) {
  return new Logs('logs1', { ...baseArgs, ...props } as any);
}

function storageAccount(captured: { type: string; name: string; inputs: any }[]) {
  return captured.find((c) => c.type === 'azure-native:storage:StorageAccount');
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('Logs.createStorage — log-archive storage shared-key toggle (DRK-1073)', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  test('storage omitted creates no storage account at all', async () => {
    const { pulumi, Logs, captured } = withStack('dev', (p) => {
      const mod: typeof import('../../src/logs/Logs') = require('../../src/logs/Logs');
      return { pulumi: p, Logs: mod.Logs };
    });

    const logs = createLogs(Logs);
    await pulumi.output(logs.getOutputs()).promise();
    await settle();

    expect(storageAccount(captured)).toBeUndefined();
  });

  test.each([
    ['no allowSharedKeyAccess override stays byte-identical to the pre-change default', { enabled: true }, true, false],
    [
      'explicit allowSharedKeyAccess: true behaves the same as the default',
      { enabled: true, allowSharedKeyAccess: true },
      true,
      false,
    ],
    [
      'explicit allowSharedKeyAccess: false survives to the created storage account and flips OAuth-only default on',
      { enabled: true, allowSharedKeyAccess: false },
      false,
      true,
    ],
  ])('storage enabled: %s', async (_name, storage, expectedSharedKey, expectedOAuth) => {
    const { pulumi, Logs, captured } = withStack('dev', (p) => {
      const mod: typeof import('../../src/logs/Logs') = require('../../src/logs/Logs');
      return { pulumi: p, Logs: mod.Logs };
    });

    const logs = createLogs(Logs, { storage });
    await pulumi.output(logs.getOutputs()).promise();
    await settle();

    const stg = storageAccount(captured);
    expect(stg).toBeDefined();
    expect(stg!.inputs.allowSharedKeyAccess).toBe(expectedSharedKey);
    expect(stg!.inputs.defaultToOAuthAuthentication).toBe(expectedOAuth);
  });
});

// Pre-existing behaviour, untouched by DRK-1073, but Logs.ts is a touched class this
// cycle (createStorage above) so the sibling workspace/appInsight constructor branches
// need coverage too — the coverage gate is per touched class, not per changed line.
describe('Logs — workspace and appInsight outputs (pre-existing behaviour)', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  // Workspace.customerId and Component.instrumentationKey/connectionString are
  // server-assigned outputs, not echoed inputs — the shared withStack mock doesn't
  // fabricate them, so this setup adds them for the two resource types that need them.
  function setup() {
    return withStack(
      'dev',
      (pulumi) => {
        const mod: typeof import('../../src/logs/Logs') = require('../../src/logs/Logs');
        return { pulumi, Logs: mod.Logs };
      },
      (args) =>
        args.type === 'azure-native:operationalinsights:Workspace'
          ? { customerId: `${args.name}-customer-id` }
          : args.type === 'azure-native:applicationinsights:Component'
            ? { instrumentationKey: `${args.name}-ikey`, connectionString: `${args.name}-conn` }
            : {},
    );
  }

  test('workspace enabled exposes workspace outputs and queues the customerId secret', async () => {
    const { pulumi, Logs, captured } = setup();

    const logs = createLogs(Logs, { workspace: { enabled: true } });
    await pulumi.output(logs.getOutputs()).promise();
    await settle();

    expect(captured.find((c) => c.type === 'azure-native:operationalinsights:Workspace')).toBeDefined();
    expect(logs.workspace).toBeDefined();
    const customerId = await pulumi.output(logs.workspace!.customerId).promise();
    expect(customerId).toBe('logs1-wp-customer-id');
  });

  test('workspace + appInsight both enabled exposes appInsight outputs wired to the workspace', async () => {
    const { pulumi, Logs, captured } = setup();

    const logs = createLogs(Logs, { workspace: { enabled: true, appInsightEnabled: true } });
    await pulumi.output(logs.getOutputs()).promise();
    await settle();

    const ais = captured.find((c) => c.type === 'azure-native:applicationinsights:Component');
    expect(ais).toBeDefined();
    expect(logs.appInsight).toBeDefined();
    const key = await pulumi.output(logs.appInsight!.instrumentationKey).promise();
    expect(key).toBe('logs1-ais-ikey');
  });
});

/**
 * DRK-1822 S3 — Log Analytics workspace environment tiering (acceptance tests, DRK-1863).
 *
 * Every env defaults to `PerGB2018` (DRK-2603: Azure no longer accepts new `Free` workspaces).
 * PRD sends an explicit unlimited cap (`-1`), so ingestion never stops mid-day and an existing
 * 0.1 GB/day cap is lifted. Non-PRD keeps the cheap default cap of 0.1 GB/day and 30-day retention.
 * A caller `sku` / `dailyQuotaGb` / top-level `retentionInDays` always wins — a caller `0` is a value;
 * a caller `sku: 'Free'` keeps no capping and 7-day retention.
 */
describe('Logs.createWorkspace — PRD PerGB2018 uncapped, non-PRD cheap defaults (DRK-1822)', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  async function deployWorkspace(
    stackName: string,
    workspace: Record<string, unknown>,
    props: Record<string, unknown> = {},
  ) {
    const { pulumi, Logs, captured } = withStack(
      stackName,
      (p) => {
        const mod: typeof import('../../src/logs/Logs') = require('../../src/logs/Logs');
        return { pulumi: p, Logs: mod.Logs };
      },
      (args) =>
        args.type === 'azure-native:operationalinsights:Workspace' ? { customerId: `${args.name}-customer-id` } : {},
    );

    const logs = createLogs(Logs, { ...props, workspace });
    await pulumi.output(logs.getOutputs()).promise();
    await settle();

    return captured.find((c) => c.type === 'azure-native:operationalinsights:Workspace')!.inputs;
  }

  test('S3: prd workspace with no caller sku is PerGB2018, uncapped (-1), 30-day retention (R3)', async () => {
    const inputs = await deployWorkspace('prd', { enabled: true });

    expect(inputs.sku).toEqual({ name: 'PerGB2018' });
    expect(inputs.workspaceCapping).toEqual({ dailyQuotaGb: -1 });
    expect(inputs.retentionInDays).toBe(30);
  });

  describe('S4: non-PRD keeps the cheap defaults (R3)', () => {
    test.each(['dev', 'sandbox'])(
      'N1: %s workspace with no caller sku is PerGB2018, capped at 0.1 GB/day, 30-day retention (DRK-2603 R1, R2)',
      async (stackName) => {
        const inputs = await deployWorkspace(stackName, { enabled: true });

        expect(inputs.sku).toEqual({ name: 'PerGB2018' });
        expect(inputs.workspaceCapping).toEqual({ dailyQuotaGb: 0.1 });
        expect(inputs.retentionInDays).toBe(30);
      },
    );

    test('N2: dev workspace with no caller sku honours top-level retentionInDays: 60 (DRK-2603 R3)', async () => {
      const inputs = await deployWorkspace('dev', { enabled: true }, { retentionInDays: 60 });

      expect(inputs.retentionInDays).toBe(60);
    });

    test.each([2, 0])(
      'N3: dev workspace with no caller sku and caller dailyQuotaGb: %d is capped at it (DRK-2603 R3)',
      async (dailyQuotaGb) => {
        const inputs = await deployWorkspace('dev', { enabled: true, dailyQuotaGb });

        expect(inputs.workspaceCapping).toEqual({ dailyQuotaGb });
      },
    );

    test('E1: dev workspace with caller sku: Free stays Free, no capping, 7-day retention (DRK-2603 R4)', async () => {
      const inputs = await deployWorkspace('dev', { enabled: true, sku: 'Free' });

      expect(inputs.sku).toEqual({ name: 'Free' });
      expect(inputs.workspaceCapping).toBeUndefined();
      expect(inputs.retentionInDays).toBe(7);
    });

    test('dev PerGB2018 workspace without a quota is capped at 0.1 GB/day', async () => {
      const inputs = await deployWorkspace('dev', { enabled: true, sku: 'PerGB2018' });

      expect(inputs.sku).toEqual({ name: 'PerGB2018' });
      expect(inputs.workspaceCapping).toEqual({ dailyQuotaGb: 0.1 });
    });
  });

  describe('S5: caller sku / dailyQuotaGb win in prd (R1)', () => {
    test('prd workspace with caller dailyQuotaGb: 5 is capped at 5', async () => {
      const inputs = await deployWorkspace('prd', { enabled: true, dailyQuotaGb: 5 });

      expect(inputs.workspaceCapping).toEqual({ dailyQuotaGb: 5 });
    });

    test('prd workspace with caller dailyQuotaGb: 0 is capped at 0', async () => {
      const inputs = await deployWorkspace('prd', { enabled: true, dailyQuotaGb: 0 });

      expect(inputs.workspaceCapping).toEqual({ dailyQuotaGb: 0 });
    });

    test('prd workspace with caller sku: Free stays Free with no capping', async () => {
      const inputs = await deployWorkspace('prd', { enabled: true, sku: 'Free' });

      expect(inputs.sku).toEqual({ name: 'Free' });
      expect(inputs.workspaceCapping).toBeUndefined();
    });
  });
});

/**
 * The log-archive account is also the VNet flow-log sink. Flow logs commit a block blob
 * every minute, so with prd versioning on, an unbounded version history is a real bill —
 * the lifecycle policy must expire versions, not just base blobs. Network Watcher reaches
 * the account as a trusted Azure service, so a firewall here must keep that bypass.
 */
describe('Logs.createStorage — flow-log sink hardening', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  const sinkArgs = {
    retentionInDays: 30,
    storage: {
      enabled: true,
      retentionInDays: 60,
      allowSharedKeyAccess: true,
      network: {
        publicNetworkAccess: true,
        bypass: 'AzureServices',
        defaultAction: 'Deny' as const,
        ipRules: ['135.171.88.2'],
      },
      defender: { enabled: true, malwareScanning: { enabled: true } },
    },
  };

  const buildSink = async () => {
    const { pulumi, Logs, captured } = withStack('prd', (p) => {
      const mod: typeof import('../../src/logs/Logs') = require('../../src/logs/Logs');
      return { pulumi: p, Logs: mod.Logs };
    });

    const logs = createLogs(Logs, sinkArgs);
    await pulumi.output(logs.getOutputs()).promise();
    await settle();
    return captured;
  };

  test('defender reaches the account, public blobs are off, shared key stays on', async () => {
    const captured = await buildSink();
    const stg = storageAccount(captured);

    expect(stg!.inputs.allowBlobPublicAccess).toBe(false);
    expect(stg!.inputs.allowSharedKeyAccess).toBe(true);
    expect(captured.some((c) => c.type === 'azure-native:security:DefenderForStorage')).toBe(true);
  });

  test('the firewall denies by default, allows only the given IP, and keeps the trusted-service bypass', async () => {
    const captured = await buildSink();
    const rules = storageAccount(captured)!.inputs.networkRuleSet;

    expect(rules.defaultAction).toBe('Deny');
    // Without this Network Watcher cannot write and the flow logs are silently empty.
    expect(rules.bypass).toBe('AzureServices');
    expect(rules.ipRules).toEqual([{ iPAddressOrRange: '135.171.88.2', action: 'Allow' }]);
  });

  test('the archive keeps its own retention, and versions expire with the blobs', async () => {
    const captured = await buildSink();
    const policy = captured.find((c) => c.type === 'azure-native:storage:ManagementPolicy');
    const actions = policy!.inputs.policy.rules[0].definition.actions;

    // storage.retentionInDays wins over the workspace's 30, so the archive outlives it.
    expect(actions.baseBlob.delete.daysAfterCreationGreaterThan).toBe(60);
    expect(actions.version.delete.daysAfterCreationGreaterThan).toBe(60);
  });
});

// The Logs ReadOnly group is the only way to query: workspace-permission mode, and
// `Log Analytics Reader` granted to that group on the workspace and App Insights only.
describe('Logs — its own ReadOnly group is the only query access', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  async function deploy(props: any) {
    const { pulumi, Logs, captured } = withStack(
      'dev',
      (p) => ({ pulumi: p, Logs: (require('../../src/logs/Logs') as typeof import('../../src/logs/Logs')).Logs }),
      (args) => (args.type === 'azuread:index/group:Group' ? { objectId: `${args.name}_oid` } : {}),
    );
    const logs = createLogs(Logs, {
      groupRoles: {
        contributor: { objectId: 'env_contributor_oid', displayName: 'c' },
        readOnly: { objectId: 'env_readonly_oid', displayName: 'r' },
      },
      ...props,
    });
    await pulumi.output(logs.getOutputs()).promise();
    await settle();
    return { logs, captured, pulumi };
  }

  test('grants Log Analytics Reader to the group on the workspace and App Insights, in workspace-permission mode', async () => {
    const { logs, captured, pulumi } = await deploy({ workspace: { enabled: true, appInsightEnabled: true } });
    const { getRoleDefinitionByName } = require('../../src/azAd/helpers/rolesBuiltIn');

    const group = captured.find((c) => c.type === 'azuread:index/group:Group');
    expect(group!.inputs.displayName).toBe('ROL DEV LOGS1-LOGS READONLY');
    expect(await pulumi.output(logs.getOutputs().readOnlyGroup!.objectId).promise()).toBe(`${group!.name}_oid`);

    const assignments = captured.filter((c) => c.type === 'azure-native:authorization:RoleAssignment');
    expect(assignments.map((a) => a.inputs.scope).sort()).toEqual(['logs1-ais_id', 'logs1-wp_id']);
    expect(assignments.every((a) => a.inputs.principalId === `${group!.name}_oid`)).toBe(true);
    expect(
      assignments.every((a) => a.inputs.roleDefinitionId === getRoleDefinitionByName('Log Analytics Reader').id),
    ).toBe(true);

    const wp = captured.find((c) => c.type === 'azure-native:operationalinsights:Workspace');
    expect(wp!.inputs.features.enableLogAccessUsingOnlyResourcePermissions).toBe(false);
  });

  test('the env groups never join it; groupMembers.readOnly does', async () => {
    const { captured } = await deploy({ workspace: { enabled: true }, groupMembers: { readOnly: ['reader_oid'] } });
    const members = captured
      .filter((c) => c.type === 'azuread:index/groupMember:GroupMember')
      .map((m) => m.inputs.memberObjectId);
    expect(members).toEqual(['reader_oid']);
  });

  test('no workspace, no group', async () => {
    const { logs, captured } = await deploy({});
    expect(logs.readOnlyGroup).toBeUndefined();
    expect(captured.some((c) => c.type === 'azuread:index/group:Group')).toBe(false);
  });

  test('the resource group no longer grants Reader', () => {
    const { rsRoleDefinitions } = require('../../src/azAd/helpers/rsRoleDefinition');
    expect(rsRoleDefinitions.rsGroup.readOnly).toEqual([]);
  });
});

describe('Logs — privateLink', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  const subnetId = '/subscriptions/s/resourceGroups/rg/providers/Microsoft.Network/virtualNetworks/hub/subnets/pe';
  const spokeId = '/subscriptions/s/resourceGroups/rg/providers/Microsoft.Network/virtualNetworks/spoke';

  async function deploy(props: any) {
    const { pulumi, Logs, captured } = withStack(
      'dev',
      (p) => ({ pulumi: p, Logs: (require('../../src/logs/Logs') as typeof import('../../src/logs/Logs')).Logs }),
      // PrivateEndpoint reads customDnsConfigs[].ipAddresses back off its own resource state.
      (args) =>
        args.type === 'azure-native:network:PrivateEndpoint'
          ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] }
          : {},
    );
    const logs = createLogs(Logs, props);
    await pulumi.output(logs.getOutputs()).promise();
    await settle();
    await settle();
    return captured;
  }
  const of = (captured: any[], type: string) => captured.filter((c) => c.type === type);

  test('privateLinkScopedKind sets the kind of every scoped resource', async () => {
    const captured = await deploy({
      privateLink: { subnetInfo: { subnetId } },
      privateLinkScopedKind: 'platformMetrics',
      workspace: { enabled: true, appInsightEnabled: true },
    });
    const scoped = of(captured, 'azure-native:monitor:PrivateLinkScopedResource');
    expect(scoped.map((r) => r.inputs.kind)).toEqual(['platformMetrics', 'platformMetrics']);
  });

  test('scopes workspace + App Insights into an AMPLS, blocks public query, keeps public ingestion', async () => {
    const captured = await deploy({
      privateLink: { subnetInfo: { subnetId }, vnetLinks: [{ vnetId: spokeId }] },
      workspace: { enabled: true, appInsightEnabled: true },
    });

    const [scope] = of(captured, 'azure-native:monitor:PrivateLinkScope');
    expect(scope.inputs.accessModeSettings).toEqual({ ingestionAccessMode: 'Open', queryAccessMode: 'Open' });
    expect(
      of(captured, 'azure-native:monitor:PrivateLinkScopedResource')
        .map((r) => r.inputs.linkedResourceId)
        .sort(),
    ).toEqual(['logs1-ais_id', 'logs1-wp_id']);
    // Azure's 2023-06-01-preview API rejects a scoped resource without a kind.
    of(captured, 'azure-native:monitor:PrivateLinkScopedResource').forEach((r) =>
      expect(r.inputs.kind).toBe('resource'),
    );

    for (const type of ['azure-native:operationalinsights:Workspace', 'azure-native:applicationinsights:Component']) {
      const [rs] = of(captured, type);
      expect(rs.inputs.publicNetworkAccessForQuery).toBe('Disabled');
      expect(rs.inputs.publicNetworkAccessForIngestion).toBe('Enabled');
    }

    const pe = of(captured, 'azure-native:network:PrivateEndpoint').find((p) => p.name === 'logs1-ampls-pe');
    expect(pe!.inputs.subnet.id).toBe(subnetId);
    expect(pe!.inputs.privateLinkServiceConnections[0].groupIds).toEqual(['azuremonitor']);

    const [group] = of(captured, 'azure-native:network:PrivateDnsZoneGroup');
    expect(group.inputs.privateDnsZoneConfigs).toHaveLength(4);

    // Each Monitor zone links to the subnet's VNet and to every vnetLinks entry.
    const links = of(captured, 'azure-native:privatedns:VirtualNetworkLink').filter((l) =>
      l.name.startsWith('privatelink-monitor-azure-com'),
    );
    expect(links.map((l) => l.inputs.virtualNetwork.id).sort()).toEqual([
      '/subscriptions/s/resourceGroups/rg/providers/Microsoft.Network/virtualNetworks/hub',
      spokeId,
    ]);
  });

  test('explicit public access values still win', async () => {
    const captured = await deploy({
      privateLink: { subnetInfo: { subnetId } },
      workspace: { enabled: true, publicNetworkAccessForQuery: 'Enabled' },
    });
    const [wp] = of(captured, 'azure-native:operationalinsights:Workspace');
    expect(wp.inputs.publicNetworkAccessForQuery).toBe('Enabled');
  });

  test('archive: blob endpoint in the subnet, internet denied, trusted Azure services allowed', async () => {
    const captured = await deploy({
      privateLink: { subnetInfo: { subnetId } },
      // The caller's internet allow-list is dropped once the archive is private-link only.
      storage: { enabled: true, network: { ipRules: ['1.2.3.4'], defaultAction: 'Allow', bypass: 'None' } },
    });
    const stg = storageAccount(captured)!;
    expect(stg.inputs.publicNetworkAccess).toBe('Enabled');
    expect(stg.inputs.networkRuleSet).toMatchObject({ defaultAction: 'Deny', bypass: 'AzureServices' });
    expect(stg.inputs.networkRuleSet.ipRules).toBeUndefined();
    expect(of(captured, 'azure-native:network:PrivateEndpoint').map((p) => p.inputs.subnet.id)).toEqual([subnetId]);
  });

  test('no privateLink, no AMPLS and public access left to Azure defaults', async () => {
    const captured = await deploy({ workspace: { enabled: true } });
    expect(of(captured, 'azure-native:monitor:PrivateLinkScope')).toHaveLength(0);
    const [wp] = of(captured, 'azure-native:operationalinsights:Workspace');
    expect(wp.inputs.publicNetworkAccessForQuery).toBeUndefined();
  });
});
