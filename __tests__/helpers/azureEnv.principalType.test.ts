import * as path from 'node:path';
import { entraIdCalls, entraIdInvokes, GET_SERVICE_PRINCIPALS, Invoke, setIsTesting } from '../testUtils/entraIdMocks';
import { dropExitListenerHooks, quietStackHooks, withStack } from '../testUtils/pulumiMocks';
import { DEPLOYER, STACK } from '../testUtils/vaultAccess';

/**
 * DRK-3159 §6 rules R1–R3, input domain D1–D3 and D6–D9 — `azureEnv.getCurrentPrincipalType()`, the principal type of the
 * identity running `pulumi up` ("deploy-sandbox"). Every expected value is a literal from the spec.
 */

const AZURE_ENV = path.resolve(__dirname, '../../src/helpers/azureEnv');

type Load = {
  /** Stack config value `azure-native:principalType`; omitted → not set. */
  principalTypeConfig?: string;
  /** `true` → a real `pulumi up` (`isTesting` false); `false` → jest's own unit-test mode. */
  realDeploy: boolean;
  /** Whether Entra ID finds the deployer as a service principal. */
  servicePrincipal?: boolean;
  /** The error the Entra ID lookup fails with. */
  lookupError?: Error;
};

/**
 * Loads `azureEnv` fresh as `load` describes and returns the module with every invoke made. Nothing is resolved: the
 * deployer's type is looked up only when something calls `getCurrentPrincipalType()` (DRK-3173 finding 1).
 */
function loadAzureEnvModule(load: Load) {
  process.env.PULUMI_CONFIG = JSON.stringify(
    load.principalTypeConfig === undefined ? {} : { 'azure-native:config:principalType': load.principalTypeConfig },
  );
  const invokes: Invoke[] = [];
  const { pulumi, azureEnv } = withStack(
    STACK,
    (p) => {
      setIsTesting(!load.realDeploy);
      return { pulumi: p, azureEnv: require(AZURE_ENV) };
    },
    undefined,
    entraIdCalls(DEPLOYER, load.servicePrincipal ? [DEPLOYER] : [], invokes, load.lookupError),
  );
  return { pulumi, azureEnv, invokes };
}

/** Loads `azureEnv` like `loadAzureEnvModule`, then calls `getCurrentPrincipalType()` once and returns it as a promise. */
function loadAzureEnv(load: Load) {
  const { pulumi, azureEnv, invokes } = loadAzureEnvModule(load);
  const output = pulumi.output(azureEnv.getCurrentPrincipalType()) as any;
  // A failed lookup (D6) also rejects the output's known/secret/resources promises, which nothing else awaits: a real
  // `pulumi up` fails the deploy on them, jest would fail the case as unhandled, so they are observed here.
  for (const facet of [output.isKnown, output.isSecret, output.allResources?.()]) facet?.catch(() => undefined);
  return { principalType: output.promise() as Promise<string>, invokes };
}

describe('azureEnv.getCurrentPrincipalType() — the principal type of the identity running pulumi up', () => {
  quietStackHooks();
  dropExitListenerHooks();

  const ORIGINAL_CONFIG = process.env.PULUMI_CONFIG;
  afterEach(() => {
    if (ORIGINAL_CONFIG === undefined) delete process.env.PULUMI_CONFIG;
    else process.env.PULUMI_CONFIG = ORIGINAL_CONFIG;
  });

  // @new — S3, rule R1, input domain D1.
  test.each([
    { principalTypeConfig: 'ServicePrincipal', servicePrincipal: false, expected: 'ServicePrincipal' },
    { principalTypeConfig: 'User', servicePrincipal: true, expected: 'User' },
  ])(
    'azure-native:principalType "$principalTypeConfig" in stack config overrides the lookup',
    async ({ principalTypeConfig, servicePrincipal, expected }) => {
      const { principalType, invokes } = loadAzureEnv({ principalTypeConfig, servicePrincipal, realDeploy: true });

      expect(await principalType).toBe(expected);
      expect(entraIdInvokes(invokes)).toEqual([]);
    },
  );

  // @new — rule R1 "also under isTesting".
  test('azure-native:principalType in stack config is used under unit tests too', async () => {
    const { principalType, invokes } = loadAzureEnv({ principalTypeConfig: 'ServicePrincipal', realDeploy: false });

    expect(await principalType).toBe('ServicePrincipal');
    expect(entraIdInvokes(invokes)).toEqual([]);
  });

  // @new — S4, rule R2, input domain D7.
  test('Under unit tests getCurrentPrincipalType() is User and no Entra ID invoke is made', async () => {
    const { principalType, invokes } = loadAzureEnv({ realDeploy: false, servicePrincipal: true });

    expect(await principalType).toBe('User');
    expect(entraIdInvokes(invokes)).toEqual([]);
  });

  // @new — input domain D2: an empty config value counts as not set.
  test.each([
    { realDeploy: true, expected: 'ServicePrincipal', lookups: 1 },
    { realDeploy: false, expected: 'User', lookups: 0 },
  ])(
    'an empty azure-native:principalType is treated as unset (real deploy: $realDeploy)',
    async ({ realDeploy, expected, lookups }) => {
      const { principalType, invokes } = loadAzureEnv({ principalTypeConfig: '', servicePrincipal: true, realDeploy });

      expect(await principalType).toBe(expected);
      expect(entraIdInvokes(invokes)).toHaveLength(lookups);
    },
  );

  // @new — input domain D3: Azure, not the package, validates the value.
  test('any other azure-native:principalType value is passed through unchanged', async () => {
    const { principalType, invokes } = loadAzureEnv({ principalTypeConfig: 'Group', realDeploy: true });

    expect(await principalType).toBe('Group');
    expect(entraIdInvokes(invokes)).toEqual([]);
  });

  // @new — rule R3 (§3 row 1): one lookup of the deployer's object id, with ignoreMissing so a user gives an empty list.
  test('the lookup asks Entra ID once for the deployer object id with ignoreMissing on', async () => {
    const { principalType, invokes } = loadAzureEnv({ realDeploy: true, servicePrincipal: false });

    expect(await principalType).toBe('User');
    expect(entraIdInvokes(invokes)).toEqual([
      { token: GET_SERVICE_PRINCIPALS, inputs: { objectIds: [DEPLOYER], ignoreMissing: true } },
    ]);
  });

  // @new — input domain D6, §9 Q1 default: a denied lookup fails the deploy, no silent User fallback.
  test('a failed Entra ID lookup fails instead of falling back to User', async () => {
    const denied = new Error('Authorization_RequestDenied: Insufficient privileges to complete the operation.');
    const { principalType } = loadAzureEnv({ realDeploy: true, lookupError: denied });

    await expect(principalType).rejects.toThrow(
      'Authorization_RequestDenied: Insufficient privileges to complete the operation.',
    );
  });

  // @new — S5, input domain D8 (DRK-3173 finding 1): loading azureEnv looks nothing up, even where the lookup is denied.
  test('Loading azureEnv in real-deploy mode makes no Entra ID invoke', async () => {
    const denied = new Error('Authorization_RequestDenied: Insufficient privileges to complete the operation.');
    const { azureEnv, invokes } = loadAzureEnvModule({ realDeploy: true, lookupError: denied });
    await azureEnv.currentPrincipal.promise();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(entraIdInvokes(invokes)).toEqual([]);
  });

  // @new — input domain D9: memoized, so every caller shares one Output and one lookup.
  test('getCurrentPrincipalType() returns the same Output on every call and looks up once', async () => {
    const { pulumi, azureEnv, invokes } = loadAzureEnvModule({ realDeploy: true, servicePrincipal: true });
    const first = azureEnv.getCurrentPrincipalType();

    expect(azureEnv.getCurrentPrincipalType()).toBe(first);
    expect(await pulumi.output(first).promise()).toBe('ServicePrincipal');
    expect(entraIdInvokes(invokes)).toHaveLength(1);
  });
});
