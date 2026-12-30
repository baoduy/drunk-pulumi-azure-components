import * as path from 'path';
import * as ts from 'typescript';
import { Captured, dropExitListenerHooks, restoreStack, withStack } from '../testUtils/pulumiMocks';

/**
 * DRK-2604 acceptance tests: `VpnGateway` accepts only the zone-redundant SKUs `VpnGw1AZ`–`VpnGw5AZ`, in the type
 * (D9, compile time) and at construction (N1, N2). Spec: DRK-2604 design decisions; brief DRK-2791 §6, §6a.
 */

jest.setTimeout(30_000);

const AZ_SKUS = ['VpnGw1AZ', 'VpnGw2AZ', 'VpnGw3AZ', 'VpnGw4AZ', 'VpnGw5AZ'];
const GATEWAY = 'azure-native:network:VirtualNetworkGateway';
const RS_GROUP = { resourceGroupName: 'rg-net', location: 'southeastasia' };
const SUBNET_ID =
  '/subscriptions/sub/resourceGroups/rg-net/providers/Microsoft.Network/virtualNetworks/hub/subnets/GatewaySubnet';

/** The rejection message: names the component, the rejected value and the five allowed SKUs in order. */
const rejection = (name: string, value: string) =>
  new RegExp(`^VpnGateway '${name}': .*'${value}'.*VpnGw1AZ, VpnGw2AZ, VpnGw3AZ, VpnGw4AZ, VpnGw5AZ`);

// `any`: the rejected SKUs below come from a cast or a JS caller, which the type does not stop.
const gatewayArgs = (sku: unknown): any => ({
  rsGroup: RS_GROUP,
  sku,
  publicIPAddress: { id: 'vpn-ip' },
  subnetId: SUBNET_ID,
});

/** Lets registrations already in flight reach this case's mocks before the next `withStack` swaps them. */
const drain = () => new Promise((resolve) => setTimeout(resolve, 200));

/** Constructs the gateway and drains its registrations; returns the construction error, if any. */
function construct(VpnGateway: any, name: string, sku: unknown): Promise<unknown> {
  let error: unknown;
  try {
    new VpnGateway(name, gatewayArgs(sku));
  } catch (e) {
    error = e;
  }
  return drain().then(() => error);
}

function load() {
  return withStack('dev', (p) => ({ pulumi: p, VpnGateway: require('../../src/vnet/VpnGateway').VpnGateway }));
}

describe('VpnGateway — AZ SKUs only at construction (DRK-2604)', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => undefined));
  afterEach(() => restoreStack(ORIGINAL_STACK));
  dropExitListenerHooks();

  // N1 (R1, D1): each AZ SKU creates the gateway with sku name = tier = value and the caller's public IP.
  test.each(AZ_SKUS)('N1 — %s creates the gateway with that sku and the public IP attached', async (sku) => {
    const { pulumi, VpnGateway, captured } = load();

    const gateway = new VpnGateway('gw-ok', gatewayArgs(sku));
    await pulumi.output(gateway.id).promise();
    await drain();

    const gateways = (captured as Captured[]).filter((c) => c.type === GATEWAY);
    expect(gateways).toHaveLength(1);
    expect(gateways[0].inputs.sku).toEqual({ name: sku, tier: sku });
    expect(gateways[0].inputs.ipConfigurations).toEqual([
      { name: 'vnetGatewayConfig', publicIPAddress: { id: 'vpn-ip' }, subnet: { id: SUBNET_ID } },
    ]);
  });

  // N2 (R2, D2–D7): every other SKU throws at construction, before any gateway is registered.
  test.each([
    ['non-AZ', 'VpnGw1'],
    ['non-AZ', 'VpnGw2'],
    ['non-AZ', 'VpnGw3'],
    ['non-AZ', 'VpnGw4'],
    ['non-AZ', 'VpnGw5'],
    ['legacy', 'Basic'],
    ['legacy', 'Standard'],
    ['legacy', 'HighPerformance'],
    ['legacy', 'UltraPerformance'],
    ['ExpressRoute', 'ErGw1AZ'],
    ['ExpressRoute', 'ErGw2AZ'],
    ['ExpressRoute', 'ErGw3AZ'],
    ['ExpressRoute', 'ErGwScale'],
    ['unknown', 'Foo'],
    ['wrong case', 'vpngw1az'],
    ['empty', ''],
    ['missing', undefined],
  ])('N2 — %s SKU %p throws naming the gateway, the value and the five AZ SKUs', async (_kind, sku) => {
    const { VpnGateway, captured } = load();

    const error = await construct(VpnGateway, 'gw-bad', sku);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(rejection('gw-bad', String(sku)));
    expect((captured as Captured[]).filter((c) => c.type === GATEWAY)).toHaveLength(0);
  });
});

/*
 * D9 (compile time). `tsconfig.test.json` sets `isolatedModules`, so ts-jest never type-checks: the TypeScript
 * compiler runs over in-memory package-consumer files with the package build's options (`tsconfig.json`).
 */
const ROOT = path.resolve(__dirname, '../..');
const CONSUMERS = path.join(ROOT, '__tests__', 'vnet', '__consumer__').split(path.sep).join('/');

/** Line 4 of every consumer below is the `sku` line. */
const vpnGatewayConsumer = (sku: string) =>
  [
    "import { VpnGateway } from '../../../src/vnet';",
    "new VpnGateway('gw', {",
    "  rsGroup: { resourceGroupName: 'rg-net', location: 'southeastasia' },",
    `  sku: '${sku}',`,
    "  publicIPAddress: { id: 'vpn-ip' },",
    "  subnetId: 'subnet-id',",
    '});',
  ].join('\n');

const vnetConsumer = (sku: string) =>
  [
    "import { Vnet } from '../../../src/vnet';",
    "new Vnet('hub', {",
    "  rsGroup: { resourceGroupName: 'rg-net', location: 'southeastasia' },",
    `  vpnGatewayCreate: { sku: '${sku}', subnetPrefix: '10.0.3.0/27', publicIPAddress: { id: 'vpn-ip' } },`,
    '  vnet: { subnets: [] },',
    '});',
  ].join('\n');

const skuTypeConsumer = (sku: string) =>
  [
    "import type { VpnGatewaySku } from '../../../src/vnet';",
    '',
    '// The exported SKU type.',
    `export const sku: VpnGatewaySku = '${sku}';`,
  ].join('\n');

const sources = new Map<string, string>([
  [`${CONSUMERS}/gateway-VpnGw1AZ.ts`, vpnGatewayConsumer('VpnGw1AZ')],
  [`${CONSUMERS}/gateway-VpnGw1.ts`, vpnGatewayConsumer('VpnGw1')],
  [`${CONSUMERS}/vnet-VpnGw5AZ.ts`, vnetConsumer('VpnGw5AZ')],
  [`${CONSUMERS}/vnet-VpnGw1.ts`, vnetConsumer('VpnGw1')],
  ...AZ_SKUS.map((sku): [string, string] => [`${CONSUMERS}/type-${sku}.ts`, skuTypeConsumer(sku)]),
  [`${CONSUMERS}/type-VpnGw1.ts`, skuTypeConsumer('VpnGw1')],
]);

let program: ts.Program;

/** The compiler's errors for one consumer file, as `line <n>: <message>`. */
function errorsIn(file: string): string[] {
  const source = program.getSourceFile(`${CONSUMERS}/${file}`)!;
  return ts.getPreEmitDiagnostics(program, source).map((d) => {
    const line = source.getLineAndCharacterOfPosition(d.start!).line + 1;
    return `line ${line}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
  });
}

/** At least one compiler error, and every one of them on the consumer's `sku: 'VpnGw1'` line. */
function expectVpnGw1Refused(file: string) {
  const errors = errorsIn(file);
  expect(errors.length).toBeGreaterThanOrEqual(1);
  for (const error of errors) expect(error).toMatch(/^line 4: Type '"VpnGw1"' is not assignable to type /);
}

describe('VpnGateway — AZ SKUs only at compile time (DRK-2604 D9)', () => {
  beforeAll(() => {
    const { config } = ts.readConfigFile(path.join(ROOT, 'tsconfig.json'), ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(config, ts.sys, ROOT).options;
    const options: ts.CompilerOptions = { ...parsed, noEmit: true, declaration: false, rootDir: undefined };
    const host = ts.createCompilerHost(options, true);
    const diskFile = host.getSourceFile;
    const diskExists = host.fileExists;
    host.fileExists = (file) => sources.has(file) || diskExists(file);
    host.getSourceFile = (file, version, ...rest) =>
      sources.has(file) ? ts.createSourceFile(file, sources.get(file)!, version) : diskFile(file, version, ...rest);
    program = ts.createProgram([...sources.keys()], options, host);
  }, 120_000);

  test('D9 — a typed VpnGateway caller with an AZ SKU compiles', () => {
    expect(errorsIn('gateway-VpnGw1AZ.ts')).toEqual([]);
  });

  test("D9 — a typed VpnGateway caller with sku 'VpnGw1' does not compile", () => {
    expectVpnGw1Refused('gateway-VpnGw1.ts');
  });

  test('D9 — a typed Vnet caller with vpnGatewayCreate.sku on an AZ SKU compiles', () => {
    expect(errorsIn('vnet-VpnGw5AZ.ts')).toEqual([]);
  });

  test("D9 — a typed Vnet caller with vpnGatewayCreate.sku 'VpnGw1' does not compile", () => {
    expectVpnGw1Refused('vnet-VpnGw1.ts');
  });

  test.each(AZ_SKUS)('D9 — VpnGatewaySku is exported from src/vnet and accepts %s', (sku) => {
    expect(errorsIn(`type-${sku}.ts`)).toEqual([]);
  });

  test("D9 — VpnGatewaySku refuses 'VpnGw1'", () => {
    expectVpnGw1Refused('type-VpnGw1.ts');
  });
});
