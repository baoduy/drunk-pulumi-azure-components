import * as path from 'path';
import * as ts from 'typescript';
import { aksClusterOf, aksStackHooks, previewAks } from '../testUtils/pulumiMocks';

/**
 * DRK-2606 acceptance tests: `AzKubernetes` drops the retired pod-managed identity add-on. A Base cluster never
 * sends `podIdentityProfile` and a leftover `features.enablePodIdentity` from an untyped caller changes no cluster
 * input (N1, N3); a typed caller can no longer set it (D5). The Automatic case (N2) lives in
 * `AzKubernetes.automatic.test.ts`. Spec: DRK-2606 design decisions; brief DRK-2801 §6, §6a.
 */

// Each preview reloads the AKS module graph through `withStack` and builds a cluster.
jest.setTimeout(30000);

const NODE_SUBNET_ID =
  '/subscriptions/sub/resourceGroups/rg-net/providers/Microsoft.Network/virtualNetworks/vnet-dev-hub/subnets/snet-aks-nodes';

/** A dev Base cluster with one system pool; `features` merged over `enablePrivateCluster: false`. */
const baseCluster = (features: Record<string, unknown> = {}) => ({
  rsGroup: { resourceGroupName: 'rg-aks', location: 'southeastasia' },
  sku: { name: 'Base' },
  features: { enablePrivateCluster: false, ...features },
  agentPoolProfiles: [
    { name: 'system', vnetSubnetID: NODE_SUBNET_ID, enableEncryptionAtHost: true, osDiskSizeGB: 128 },
  ],
});

/** The ManagedCluster inputs of a dev Base cluster named `aks-payments`; the preview must not throw. */
async function clusterInputs(features?: Record<string, unknown>) {
  const { captured } = await previewAks('dev', 'aks-payments', baseCluster(features));
  return aksClusterOf(captured).inputs;
}

aksStackHooks();

describe('A Base cluster never sends the pod identity profile (DRK-2606 R1, R2)', () => {
  let withoutFlag: Record<string, unknown>;

  beforeAll(async () => {
    withoutFlag = await clusterInputs();
  });

  // §6a D2 (absent): the baseline the leftover rows must equal; `oidcIssuerProfile` shows the inputs were read.
  test('a Base cluster that never names pod identity sends no podIdentityProfile', () => {
    expect(withoutFlag).not.toHaveProperty('podIdentityProfile');
    expect(withoutFlag.oidcIssuerProfile).toEqual({ enabled: false });
  });

  // §6a D1, D2: N1 — a leftover value, either way, neither throws nor changes any input.
  test.each([true, false])(
    'N1 — a Base cluster with a leftover enablePodIdentity: %p sends no podIdentityProfile and the same inputs',
    async (enablePodIdentity) => {
      const inputs = await clusterInputs({ enablePodIdentity });

      expect(inputs).not.toHaveProperty('podIdentityProfile');
      expect(inputs).toEqual(withoutFlag);
    },
  );

  // §6a D4: N3 — workload identity still turns on; pod identity does not come with it.
  test('N3 — a leftover enablePodIdentity: true next to enableWorkloadIdentity: true gives workload identity only', async () => {
    const inputs = await clusterInputs({ enablePodIdentity: true, enableWorkloadIdentity: true });

    expect(inputs).not.toHaveProperty('podIdentityProfile');
    expect(inputs.oidcIssuerProfile).toEqual({ enabled: true });
    expect(inputs.securityProfile.workloadIdentity).toEqual({ enabled: true });
  });
});

/*
 * §6a D5 (compile time). `tsconfig.test.json` sets `isolatedModules`, so ts-jest only transpiles: one TypeScript
 * program with the package build's options (`tsconfig.json`) type-checks in-memory typed callers.
 */
const ROOT = path.resolve(__dirname, '../..');
const CALLER_DIR = path.join(ROOT, '__tests__', 'aks', '__pod_identity_callers__').split(path.sep).join('/');

/** Line 3 of every caller holds the feature under test. */
const typedCaller = (featureLine: string) =>
  [
    "import { AzKubernetesArgs } from '../../../src/aks';",
    "export const features: AzKubernetesArgs['features'] = {",
    featureLine,
    '  enablePrivateCluster: false,',
    '};',
  ].join('\n');

const callerSources = new Map([
  [`${CALLER_DIR}/workload-identity.ts`, typedCaller('  enableWorkloadIdentity: true,')],
  [`${CALLER_DIR}/pod-identity.ts`, typedCaller('  enablePodIdentity: true,')],
]);

let compileErrors: (file: string) => string[];

describe('A typed caller cannot turn pod identity on (DRK-2606 D5)', () => {
  beforeAll(() => {
    const { config } = ts.readConfigFile(path.join(ROOT, 'tsconfig.json'), ts.sys.readFile);
    const fromConfig = ts.parseJsonConfigFileContent(config, ts.sys, ROOT).options;
    const compilerOptions = { ...fromConfig, noEmit: true, declaration: false, rootDir: undefined };
    const host = ts.createCompilerHost(compilerOptions, true);
    const readDisk = host.getSourceFile.bind(host);
    const existsOnDisk = host.fileExists.bind(host);
    host.fileExists = (file) => callerSources.has(file) || existsOnDisk(file);
    host.getSourceFile = (file, languageVersion, ...rest) => {
      const text = callerSources.get(file);
      return text === undefined
        ? readDisk(file, languageVersion, ...rest)
        : ts.createSourceFile(file, text, languageVersion);
    };
    const tsProgram = ts.createProgram([...callerSources.keys()], compilerOptions, host);

    compileErrors = (file) => {
      const caller = tsProgram.getSourceFile(`${CALLER_DIR}/${file}`)!;
      return ts.getPreEmitDiagnostics(tsProgram, caller).map((d) => {
        const { line } = caller.getLineAndCharacterOfPosition(d.start!);
        return `line ${line + 1}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
      });
    };
  }, 120_000);

  test('D5 — a typed caller that turns on enableWorkloadIdentity compiles', () => {
    expect(compileErrors('workload-identity.ts')).toEqual([]);
  });

  test('D5 — a typed caller that sets features.enablePodIdentity does not compile', () => {
    const errors = compileErrors('pod-identity.ts');

    expect(errors.length).toBeGreaterThanOrEqual(1);
    for (const error of errors) {
      expect(error).toMatch(
        /^line 3: Object literal may only specify known properties, and 'enablePodIdentity' does not exist in type /,
      );
    }
  });
});
