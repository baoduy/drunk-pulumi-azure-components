import { settle, withStack, restoreStack } from '../testUtils/pulumiMocks';

/**
 * One invariant, pinned per component: when local auth is switched off, no credential
 * for it reaches Key Vault. Each case also pins the flag conflicts that Azure rejects.
 */

const VAULT_SECRETS = 'drunk:azure:VaultSecrets';
const vaultInfo = { resourceGroupName: 'rg-vault', resourceName: 'kv1', id: 'kv1_id' };
const rsGroup = { resourceGroupName: 'rg', location: 'eastus' };

const secretNames = (captured: { type: string; inputs: any }[]) =>
  captured
    .filter((c) => c.type === VAULT_SECRETS)
    .flatMap((c) => Object.keys(c.inputs.secrets?.value ?? c.inputs.secrets ?? {}));

describe('SignalR — access keys follow disableLocalAuth', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  let logSpy: jest.SpyInstance;
  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(async () => {
    // A constructor that throws leaves a half-registered component behind; drain it before the
    // next withStack() swaps the mock monitor, or its late callback lands on the wrong one.
    for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
    logSpy.mockRestore();
    restoreStack(ORIGINAL_STACK);
  });

  async function deploy(extra: Record<string, unknown>) {
    const listKeyCalls: any[] = [];
    const { pulumi, SignalR, captured } = withStack(
      'dev',
      (p) => ({ pulumi: p, SignalR: require('../../src/app/SignalR').SignalR }),
      undefined,
      (args) => {
        if (args.token !== 'azure-native:signalrservice:listSignalRKeys') return undefined;
        listKeyCalls.push(args.inputs);
        return { primaryConnectionString: 'prim', secondaryConnectionString: 'sec' };
      },
    );
    const sr = new SignalR('sig1', { rsGroup, sku: { name: 'Standard_S1' }, vaultInfo, ...extra });
    await settle(pulumi, sr.id);
    return { captured, listKeyCalls };
  }

  test('local auth on: the key-based connection strings are written', async () => {
    const { captured, listKeyCalls } = await deploy({});

    expect(listKeyCalls).toHaveLength(1);
    expect(secretNames(captured)).toEqual(
      expect.arrayContaining(['sig1-signalR-primary-conn', 'sig1-signalR-secondary-conn']),
    );
  });

  test('disableLocalAuth: no keys are read and none reach the vault, the AAD string still does', async () => {
    const { captured, listKeyCalls } = await deploy({ disableLocalAuth: true });

    expect(listKeyCalls).toHaveLength(0);
    const names = secretNames(captured);
    expect(names).not.toContain('sig1-signalR-primary-conn');
    expect(names).not.toContain('sig1-signalR-secondary-conn');
    expect(names).toContain('sig1-signalR-default-system-id');
  });

  test('disableAadAuth and disableLocalAuth together are refused', async () => {
    await expect(deploy({ disableAadAuth: true, disableLocalAuth: true })).rejects.toThrow(/cannot both be true/);
  });
});

describe('AzSearch — authOptions cannot be combined with disableLocalAuth', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  test('the pair Azure rejects is refused at construction', () => {
    const { AzSearch } = withStack('dev', () => ({ AzSearch: require('../../src/services/AzSearch').AzSearch }));

    expect(
      () =>
        new AzSearch('srch1', {
          rsGroup,
          sku: 'standard',
          disableLocalAuth: true,
          authOptions: { apiKeyOnly: {} },
        }),
    ).toThrow(/authOptions cannot be set together with disableLocalAuth/);
  });
});

describe('Logs — App Insights key and archive storage follow disableLocalAuth', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  let logSpy: jest.SpyInstance;
  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    logSpy.mockRestore();
    restoreStack(ORIGINAL_STACK);
  });

  async function deploy(disableLocalAuth?: boolean) {
    const listKeyCalls: any[] = [];
    const { pulumi, Logs, captured } = withStack(
      'dev',
      (p) => ({ pulumi: p, Logs: require('../../src/logs/Logs').Logs }),
      undefined,
      (args) => {
        if (args.token !== 'azure-native:storage:listStorageAccountKeys') return undefined;
        listKeyCalls.push(args.inputs);
        return { keys: [{ keyName: 'key1', value: 'k1' }] };
      },
    );
    const logs = new Logs('logs1', {
      rsGroup,
      vaultInfo,
      workspace: { enabled: true, appInsightEnabled: true, disableLocalAuth },
      storage: { enabled: true },
    });
    await settle(pulumi, pulumi.output(logs.workspace!.id));
    for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
    const storage = captured.find((c) => c.type === 'azure-native:storage:StorageAccount');
    return { captured, storage, listKeyCalls };
  }

  test('local auth on: the instrumentation key is written and the archive keeps shared keys', async () => {
    const { captured, storage, listKeyCalls } = await deploy(undefined);

    expect(secretNames(captured)).toContain('logs1-appInsight-key');
    expect(storage?.inputs.allowSharedKeyAccess).toBe(true);
    expect(listKeyCalls.length).toBeGreaterThan(0);
  });

  test('disableLocalAuth: no instrumentation key, and the archive keys stay out of the vault', async () => {
    const { captured, storage, listKeyCalls } = await deploy(true);

    expect(secretNames(captured)).not.toContain('logs1-appInsight-key');
    expect(storage?.inputs.allowSharedKeyAccess).toBe(false);
    expect(listKeyCalls).toHaveLength(0);
  });
});

describe('Postgres — password-bearing connection strings follow passwordAuth', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  let logSpy: jest.SpyInstance;
  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    logSpy.mockRestore();
    restoreStack(ORIGINAL_STACK);
  });

  async function deploy(enablePasswordAuth?: boolean) {
    const { pulumi, Postgres, captured } = withStack('dev', (p) => ({
      pulumi: p,
      Postgres: require('../../src/database/Postgres').Postgres,
    }));
    const pg = new Postgres('pg1', {
      rsGroup,
      vaultInfo,
      version: '16',
      sku: { name: 'Standard_B1ms', tier: 'Burstable' },
      enableAzureADAdmin: true,
      enablePasswordAuth,
      databases: [{ name: 'appdb' }],
    });
    await settle(pulumi, pg.id);
    return secretNames(captured);
  }

  test('password auth on: the connection strings are written', async () => {
    const names = await deploy(true);

    expect(names).toContain('pg1-appdb-postgres-conn');
  });

  test('password auth off: no connection string carrying the password reaches the vault', async () => {
    const names = await deploy(undefined);

    expect(names.filter((n) => n.includes('-conn'))).toHaveLength(0);
  });
});

describe('ServiceBus — the root SAS key follows disableLocalAuth', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  let logSpy: jest.SpyInstance;
  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    logSpy.mockRestore();
    restoreStack(ORIGINAL_STACK);
  });

  async function deploy(disableLocalAuth: boolean) {
    const listKeyCalls: any[] = [];
    const { pulumi, sb, captured } = withStack(
      'dev',
      (p) => {
        const { ServiceBus } = require('../../src/services/ServiceBus');
        const sb = new ServiceBus('sb1', {
          rsGroup: { resourceGroupName: 'rg' },
          sku: { name: 'Basic' },
          disableLocalAuth,
          vaultInfo,
        });
        return { pulumi: p, sb };
      },
      undefined,
      (args) => {
        if (args.token !== 'azure-native:servicebus:listNamespaceKeys') return undefined;
        listKeyCalls.push(args.inputs);
        return { primaryConnectionString: 'prim', secondaryConnectionString: 'sec' };
      },
    );
    await settle(pulumi, sb.id);
    return { captured, listKeyCalls };
  }

  test('local auth on: the root, listen and send connection strings are written', async () => {
    const { captured, listKeyCalls } = await deploy(false);

    expect(listKeyCalls).toHaveLength(3);
    expect(secretNames(captured)).toEqual(
      expect.arrayContaining(['sb1-RootManageSharedAccessKey-primary-conn', 'sb1-sb1-send-primary-conn']),
    );
  });

  test('disableLocalAuth: not even the root key is read or written', async () => {
    const { captured, listKeyCalls } = await deploy(true);

    expect(listKeyCalls).toHaveLength(0);
    // Only the credential-free `sb://` endpoint is left behind for callers to authenticate against.
    expect(secretNames(captured).filter((n) => n.includes('-conn'))).toEqual(['bus-default-conn']);
  });
});

describe('IoTHub — disableLocalAuth is a first-class arg', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  async function deploy(args: Record<string, unknown>) {
    const { pulumi, IoTHub, captured } = withStack('dev', (p) => ({
      pulumi: p,
      IoTHub: require('../../src/app/IoTHub').IoTHub,
    }));
    const hub = new IoTHub('iot1', { rsGroup, sku: { name: 'S1', capacity: 1 }, ...args });
    await settle(pulumi, hub.id);
    return captured.find((c) => c.type === 'azure-native:iothub:IotHubResource');
  }

  test('the arg reaches properties.disableLocalAuth', async () => {
    const hub = await deploy({ disableLocalAuth: true });

    expect(hub?.inputs.properties.disableLocalAuth).toBe(true);
  });

  test('unset leaves the caller properties untouched', async () => {
    const hub = await deploy({ properties: { disableLocalAuth: false } });

    expect(hub?.inputs.properties.disableLocalAuth).toBe(false);
  });
});

describe('VirtualMachine — the local admin credentials follow jitAccess.disableLocalAccount', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  async function deploy(disableLocalAccount: boolean) {
    const { pulumi, VirtualMachine, captured } = withStack('dev', (p) => ({
      pulumi: p,
      VirtualMachine: require('../../src/vm/VirtualMachine').VirtualMachine,
    }));
    const vm = new VirtualMachine('vm1', {
      rsGroup,
      vaultInfo,
      network: { subnetId: 'subnet_id' },
      osProfile: { windowsConfiguration: {} },
      enableResourceIdentity: true,
      jitAccess: { entraLogin: true, disableLocalAccount },
    });
    await settle(pulumi, vm.id);
    return captured;
  }

  test('local account on: login and password reach the vault, not retained', async () => {
    const captured = await deploy(false);

    expect(secretNames(captured)).toEqual(expect.arrayContaining(['login', 'pass']));
  });

  test('disableLocalAccount: neither reaches the vault', async () => {
    const captured = await deploy(true);

    expect(captured.filter((c) => c.type === VAULT_SECRETS)).toHaveLength(0);
  });
});
