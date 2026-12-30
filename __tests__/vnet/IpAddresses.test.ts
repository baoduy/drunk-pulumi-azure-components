import * as path from 'path';
import * as ts from 'typescript';
import { Captured, dropExitListenerHooks, restoreStack, withStack } from '../testUtils/pulumiMocks';

/**
 * DRK-2605 acceptance tests: `IpAddresses` creates only `Standard` public IPs and prefixes, in the type (D8, compile
 * time) and at construction (N1, N2); E1 pins the `Standard` path. Spec: DRK-2605 design decisions; brief DRK-2794
 * §6, §6a.
 */

jest.setTimeout(30_000);

const PUBLIC_IP = 'azure-native:network:PublicIPAddress';
const PREFIX = 'azure-native:network:PublicIPPrefix';
const RS_GROUP = { resourceGroupName: 'rg-net', location: 'southeastasia' };

/** The rejection message: names the component, the rejected value and `Standard`. */
const rejection = (name: string, value: string) => new RegExp(`^IpAddresses '${name}': .*'${value}'.*Standard`);

/** Lets registrations already in flight reach this case's mocks before the next `withStack` swaps them. */
const drain = () => new Promise((resolve) => setTimeout(resolve, 200));

function load() {
  return withStack('dev', (p) => ({ pulumi: p, IpAddresses: require('../../src/vnet/IpAddresses').IpAddresses }));
}

/** Constructs the component and drains its registrations; returns the construction error, if any. */
function construct(IpAddresses: any, name: string, args: unknown): Promise<unknown> {
  let error: unknown;
  try {
    new IpAddresses(name, args);
  } catch (e) {
    error = e;
  }
  return drain().then(() => error);
}

describe('IpAddresses — Standard SKU only at construction (DRK-2605)', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => undefined));
  afterEach(() => restoreStack(ORIGINAL_STACK));
  dropExitListenerHooks();

  // E1 (R1, D1): a Standard component sku, Regional or Global, creates the prefix and every IP with that sku.
  test.each(['Regional', 'Global'])('E1 — Standard/%s creates the prefix and the IPs with that sku', async (tier) => {
    const { IpAddresses, captured } = load();

    new IpAddresses('ips-ok', {
      rsGroup: RS_GROUP,
      sku: { name: 'Standard', tier },
      prefix: { length: 30 },
      ipAddresses: [{ name: 'ip-1' }, { name: 'ip-2' }],
    });
    await drain();

    const prefixes = (captured as Captured[]).filter((c) => c.type === PREFIX);
    expect(prefixes).toHaveLength(1);
    expect(prefixes[0].inputs.sku).toEqual({ name: 'Standard', tier });
    const ips = (captured as Captured[]).filter((c) => c.type === PUBLIC_IP);
    expect(ips.map((c) => c.name)).toEqual(['ips-ok-ip-1', 'ips-ok-ip-2']);
    for (const ip of ips) expect(ip.inputs.sku).toEqual({ name: 'Standard', tier });
  });

  // E1 (R1, D1, D5): no prefix, and a Standard/Global per-address override wins over the Standard/Regional component.
  test('E1 — a Standard/Global per-address override creates that IP with the override, the rest with the component sku', async () => {
    const { IpAddresses, captured } = load();

    new IpAddresses('ips-mix', {
      rsGroup: RS_GROUP,
      sku: { name: 'Standard', tier: 'Regional' },
      ipAddresses: [{ name: 'ip-1' }, { name: 'ip-2', sku: { name: 'Standard', tier: 'Global' } }],
    });
    await drain();

    expect((captured as Captured[]).filter((c) => c.type === PREFIX)).toHaveLength(0);
    const ips = (captured as Captured[]).filter((c) => c.type === PUBLIC_IP);
    expect(ips.map((c) => [c.name, c.inputs.sku])).toEqual([
      ['ips-mix-ip-1', { name: 'Standard', tier: 'Regional' }],
      ['ips-mix-ip-2', { name: 'Standard', tier: 'Global' }],
    ]);
  });

  // N1 (R2, D2, D3): any other component sku name throws before any IP or prefix is registered.
  test.each([
    ['retired', 'Basic'],
    ['unknown', 'Premium'],
    ['wrong case', 'standard'],
    ['empty', ''],
    ['missing', undefined],
  ])('N1 — %s component sku %p throws naming the component, the value and Standard', async (_kind, name) => {
    const { IpAddresses, captured } = load();

    const error = await construct(IpAddresses, 'ips-bad', {
      rsGroup: RS_GROUP,
      sku: { name, tier: 'Regional' },
      prefix: { length: 30 },
      ipAddresses: [{ name: 'ip-1' }],
    });

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(rejection('ips-bad', String(name)));
    expect((captured as Captured[]).filter((c) => c.type === PUBLIC_IP || c.type === PREFIX)).toHaveLength(0);
  });

  // N2 (R2, D4): a Basic per-address sku under a Standard component throws before any IP or prefix is registered.
  test("N2 — a per-address sku 'Basic' under a Standard component throws naming the component, 'Basic' and Standard", async () => {
    const { IpAddresses, captured } = load();

    const error = await construct(IpAddresses, 'ips-addr', {
      rsGroup: RS_GROUP,
      sku: { name: 'Standard', tier: 'Regional' },
      prefix: { length: 30 },
      ipAddresses: [{ name: 'ip-1' }, { name: 'ip-2', sku: { name: 'Basic' } }],
    });

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(rejection('ips-addr', 'Basic'));
    expect((captured as Captured[]).filter((c) => c.type === PUBLIC_IP || c.type === PREFIX)).toHaveLength(0);
  });
});

/*
 * D8 (compile time). `tsconfig.test.json` sets `isolatedModules`, so ts-jest never type-checks: one TypeScript
 * program, with the package build's options (`tsconfig.json`), compiles in-memory typed callers.
 */
const ROOT = path.resolve(__dirname, '../..');
const CALLERS = path.join(ROOT, '__tests__', 'vnet', '__ip_callers__').split(path.sep).join('/');
const RS_GROUP_LINE = "  rsGroup: { resourceGroupName: 'rg-net', location: 'southeastasia' },";

/** Line 4 of every caller is the line holding the sku under test. */
const callers: Record<string, (sku: string) => string[]> = {
  component: (sku) => [
    "import { IpAddresses } from '../../../src/vnet';",
    "new IpAddresses('ips', {",
    RS_GROUP_LINE,
    `  sku: { name: '${sku}', tier: 'Regional' },`,
    "  ipAddresses: [{ name: 'ip-1' }],",
    '});',
  ],
  address: (sku) => [
    "import { IpAddresses } from '../../../src/vnet';",
    "new IpAddresses('ips', {",
    RS_GROUP_LINE,
    `  ipAddresses: [{ name: 'ip-1', sku: { name: '${sku}' } }],`,
    "  sku: { name: 'Standard' },",
    '});',
  ],
  vnet: (sku) => [
    "import { Vnet } from '../../../src/vnet';",
    "new Vnet('hub', {",
    RS_GROUP_LINE,
    `  publicIpCreate: { sku: { name: '${sku}' }, ipAddresses: [{ name: 'ip-1' }] },`,
    '  vnet: { subnets: [] },',
    '});',
  ],
};

const callerFiles = new Map<string, string>(
  Object.entries(callers).flatMap(([kind, lines]) =>
    ['Standard', 'Basic'].map((sku): [string, string] => [`${CALLERS}/${kind}-${sku}.ts`, lines(sku).join('\n')]),
  ),
);

let typeErrors: (kind: string, sku: string) => string[];

describe('IpAddresses — Standard SKU only at compile time (DRK-2605 D8)', () => {
  beforeAll(() => {
    const tsconfig = ts.readConfigFile(path.join(ROOT, 'tsconfig.json'), ts.sys.readFile).config;
    const compilerOptions: ts.CompilerOptions = {
      ...ts.parseJsonConfigFileContent(tsconfig, ts.sys, ROOT).options,
      noEmit: true,
      declaration: false,
      rootDir: undefined,
    };
    const compilerHost = ts.createCompilerHost(compilerOptions, true);
    const { fileExists, getSourceFile } = compilerHost;
    compilerHost.fileExists = (f) => callerFiles.has(f) || fileExists.call(compilerHost, f);
    compilerHost.getSourceFile = (f, v, ...rest) => {
      const text = callerFiles.get(f);
      return text === undefined ? getSourceFile.call(compilerHost, f, v, ...rest) : ts.createSourceFile(f, text, v);
    };
    const tsProgram = ts.createProgram([...callerFiles.keys()], compilerOptions, compilerHost);

    typeErrors = (kind, sku) => {
      const caller = tsProgram.getSourceFile(`${CALLERS}/${kind}-${sku}.ts`)!;
      return ts
        .getPreEmitDiagnostics(tsProgram, caller)
        .map(
          (d) =>
            `line ${caller.getLineAndCharacterOfPosition(d.start!).line + 1}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`,
        );
    };
  }, 120_000);

  test.each(Object.keys(callers))("D8 — a typed %s caller with sku name 'Standard' compiles", (kind) => {
    expect(typeErrors(kind, 'Standard')).toEqual([]);
  });

  test.each(Object.keys(callers))("D8 — a typed %s caller with sku name 'Basic' does not compile", (kind) => {
    const errors = typeErrors(kind, 'Basic');
    expect(errors.length).toBeGreaterThanOrEqual(1);
    for (const error of errors) expect(error).toMatch(/^line 4: Type '"Basic"' is not assignable to type '"Standard"'/);
  });
});
