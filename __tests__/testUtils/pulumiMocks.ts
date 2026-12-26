/**
 * Shared Pulumi test-mock plumbing (test infrastructure only — no production code lives here).
 *
 * `isPrd` (src/helpers/azureEnv.ts) is computed once at module load from the Pulumi stack name,
 * so a scenario that needs a specific prd/non-prd behaviour must reset the module registry and
 * reload the component fresh with that stack name set. `withStack` does exactly that; call it
 * with a loader that `require()`s whatever module you need — the fresh `require` call is what
 * makes the new stack name take effect.
 */

import { closeInspectorSessions } from './inspectorSessions';
import { captureResourceParents, RegisteredResource } from './pulumiParentSpy';

export type Captured = { type: string; name: string; inputs: any };

// Pulumi's wire envelope for a secret-marked value; a plain value would arrive as the bare string.
export const asSecret = (value: unknown) => ({
  '4dabf18193072939515e22adb298388d': '1b47061264138c4ac30d75fd1eb44270',
  value,
});

/**
 * The Pulumi mock monitor every harness here installs: records each new resource into `sink()`, echoes its
 * inputs back as state (plus `extraState`), and answers invokes (`extraCall` first, then the defaults).
 */
export function mockMonitor(
  sink: () => Captured[],
  extraState?: (args: { type: string; name: string; inputs: any }) => object,
  extraCall?: (args: { token: string; inputs: any }) => object | undefined,
) {
  return {
    newResource: (args: any) => {
      sink().push({ type: args.type, name: args.name, inputs: args.inputs });
      return {
        id: `${args.name}_id`,
        state: {
          ...args.inputs,
          name: args.name,
          // Convenience defaults so components that unconditionally read these fields
          // (e.g. AzKubernetes reading `cluster.identity.principalId`) don't throw.
          identity: { principalId: `${args.name}_principal`, type: 'SystemAssigned' },
          ...extraState?.(args),
        },
      };
    },
    call: (args: any) => {
      // AKS's getExtraAksOutputs() fetches a client token through this Pulumi invoke.
      if (args.token === 'azure-native:authorization:getClientToken') return { token: 'mock-token' };
      // Optional per-test invoke answer (e.g. listStorageAccountKeys); falls through to the default when it returns undefined.
      return extraCall?.(args) ?? args.inputs;
    },
  };
}

/**
 * Resets the module registry and points PULUMI_NODEJS_STACK at `stackName`, then runs `load`
 * (which must `require()` the pulumi module and the component(s) under test) and returns
 * whatever it returns, plus the array of resources captured by the mock `newResource` callback.
 * `extraCall` optionally answers a Pulumi invoke by token; return `undefined` to keep the default.
 */
export function withStack<T>(
  stackName: string,
  load: (pulumi: typeof import('@pulumi/pulumi')) => T,
  extraState?: (args: { type: string; name: string; inputs: any }) => object,
  extraCall?: (args: { token: string; inputs: any }) => object | undefined,
): T & { captured: Captured[] } {
  process.env.PULUMI_NODEJS_STACK = stackName;
  // The previous case's `@pulumi/pulumi` copy is abandoned here, so its debugger session can go with it.
  closeInspectorSessions();
  jest.resetModules();
  const pulumi: typeof import('@pulumi/pulumi') = require('@pulumi/pulumi');

  const captured: Captured[] = [];
  pulumi.runtime.setMocks(mockMonitor(() => captured, extraState, extraCall));

  const result = load(pulumi);
  return Object.assign(result as object, { captured }) as T & { captured: Captured[] };
}

/** Awaits `id`, then drains the event loop so every pending child registration reaches the mocks. */
export async function settle(pulumi: typeof import('@pulumi/pulumi'), id: import('@pulumi/pulumi').Output<string>) {
  await pulumi.output(id).promise();
  for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** Inputs of the one captured resource with this type and name; fails the test on zero or several. */
export function registrationOf(captured: Captured[], type: string, name: string) {
  const found = captured.filter((c) => c.type === type && c.name === name);
  expect(found).toHaveLength(1);
  return found[0].inputs;
}

/** Silences `console.log` per test and restores PULUMI_NODEJS_STACK afterwards; call inside `describe`. */
export function quietStackHooks() {
  const originalStack = process.env.PULUMI_NODEJS_STACK;
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    logSpy.mockRestore();
    restoreStack(originalStack);
  });
}

/**
 * Each fresh `@pulumi/pulumi` copy that `withStack` loads adds a process `exit` listener; drop the ones a test
 * added so many reloads in one file don't pile up past Node's 10-listener limit. Call inside `describe`.
 */
export function dropExitListenerHooks() {
  let before: Function[] = [];
  beforeEach(() => {
    before = process.listeners('exit');
  });
  afterEach(() => {
    for (const listener of process.listeners('exit')) {
      if (!before.includes(listener)) process.removeListener('exit', listener as (code: number) => void);
    }
  });
}

/** Restore PULUMI_NODEJS_STACK to whatever it was before the test file overrode it. */
export function restoreStack(original: string | undefined) {
  if (original === undefined) delete process.env.PULUMI_NODEJS_STACK;
  else process.env.PULUMI_NODEJS_STACK = original;
}

/**
 * AzKubernetes.getExtraAksOutputs() always makes a real `fetch()` call to the Azure management
 * API (unrelated to this cycle's changes). Stub it so instantiating AzKubernetes in a test
 * doesn't attempt real network I/O. Returns a restore function to run in `afterEach`/`afterAll`.
 */
export function mockAksFetch(): () => void {
  const original = global.fetch;
  global.fetch = (async () => ({
    ok: true,
    json: async () => ({
      properties: {
        identityProfile: {
          kubeletidentity: { resourceId: 'kubelet_id', clientId: 'kubelet_client', objectId: 'kubelet_object' },
        },
      },
    }),
  })) as unknown as typeof fetch;
  return () => {
    global.fetch = original;
  };
}

/**
 * Extra AKS cluster state, so the Key Vault add-on identity and OIDC issuer reads resolve. Given the registration,
 * it also answers the AKS Automatic reads: a user-assigned identity's `principalId`/`clientId`, and the OIDC issuer
 * under `properties` of the generic `azure-native:resources:Resource` an Automatic cluster is created through.
 */
export const aksState = (args?: { type: string; name: string; inputs: any }) => ({
  addonProfiles: {
    azureKeyvaultSecretsProvider: {
      identity: { resourceId: 'kv_identity_id', clientId: 'kv_client', objectId: 'kv_object' },
    },
  },
  oidcIssuerProfile: { issuerURL: 'https://issuer.example.com' },
  ...(args?.type === 'azure-native:managedidentity:UserAssignedIdentity'
    ? { principalId: `${args.name}_principal`, clientId: `${args.name}_client` }
    : {}),
  ...(args?.type === 'azure-native:resources:Resource'
    ? {
        properties: {
          ...args.inputs.properties,
          oidcIssuerProfile: { ...args.inputs.properties?.oidcIssuerProfile, issuerURL: 'https://issuer.example.com' },
        },
      }
    : {}),
});

/**
 * Hooks for AzKubernetes files that reload the component per case through `withStack`: stub `fetch` for the
 * file, restore PULUMI_NODEJS_STACK and drop the added `exit` listeners after each case.
 */
export function aksStackHooks() {
  const originalStack = process.env.PULUMI_NODEJS_STACK;
  let restoreFetch: () => void;
  beforeAll(() => {
    restoreFetch = mockAksFetch();
  });
  afterAll(() => restoreFetch());
  afterEach(() => restoreStack(originalStack));
  dropExitListenerHooks();
}

/** Awaits an AzKubernetes component's id and identities, then lets its fire-and-forget children settle. */
export async function settleAks(pulumi: typeof import('@pulumi/pulumi'), aks: any) {
  await pulumi.output(aks.id).promise();
  if (aks.kubeletIdentity) await pulumi.output(aks.kubeletIdentity).promise();
  if (aks.systemIdentityId) await pulumi.output(aks.systemIdentityId).promise();
  // Let fire-and-forget children settle before the next `withStack` swaps the mock monitor.
  await new Promise((resolve) => setTimeout(resolve, 50));
}

/**
 * AzKubernetes test harness for files that load the component once (no `withStack`): stubs `fetch` for the
 * file and installs the mock monitor on `pulumi`. Call it before importing AzKubernetes. `extraState` adds
 * cluster state some feature flags read (e.g. `addonProfiles`, `oidcIssuerProfile`).
 */
export function useAksMocks(pulumi: typeof import('@pulumi/pulumi'), sink: () => Captured[], extraState: object = {}) {
  let restoreFetch: () => void;
  beforeAll(() => {
    restoreFetch = mockAksFetch();
  });
  afterAll(() => restoreFetch());
  pulumi.runtime.setMocks(mockMonitor(sink, () => extraState));
}

/**
 * Returns `createCluster(props)`: deploys `AzKubernetes` with `{ ...baseArgs, ...props }`, drains its outputs and
 * returns the captured ManagedCluster.
 */
export function aksClusterFactory(
  pulumi: typeof import('@pulumi/pulumi'),
  AzKubernetes: new (name: string, args: any) => any,
  baseArgs: object,
  sink: () => Captured[],
) {
  return async (props: any): Promise<Captured> => {
    const aks = new AzKubernetes('cluster1', { ...baseArgs, ...props });
    await pulumi.output(aks.id).promise();
    // Drains the always-created kubeletIdentity/systemIdentityId outputs so their pending
    // getExtraAksOutputs() fetch chain resolves inside the test instead of after teardown.
    if (aks.kubeletIdentity) await pulumi.output(aks.kubeletIdentity).promise();
    if (aks.systemIdentityId) await pulumi.output(aks.systemIdentityId).promise();
    return sink().find((c) => c.type === 'azure-native:containerservice:ManagedCluster')!;
  };
}

/**
 * The one AKS cluster registration: a Base cluster's `ManagedCluster`, or an Automatic cluster's generic
 * `azure-native:resources:Resource` of type `managedClusters`. Fails the test on zero or several.
 */
export function aksClusterOf(captured: Captured[]): Captured {
  const found = captured.filter(
    (c) =>
      c.type === 'azure-native:containerservice:ManagedCluster' ||
      (c.type === 'azure-native:resources:Resource' && c.inputs.resourceType === 'managedClusters'),
  );
  expect(found).toHaveLength(1);
  return found[0];
}

export type AksPreview = {
  pulumi: typeof import('@pulumi/pulumi');
  aks: any;
  captured: Captured[];
  /** Every resource as it was registered (synchronously), with its `opts` — `dependsOn` included. */
  registered: RegisteredResource[];
};

/** Loads AzKubernetes fresh under `stackName` with the `aksState` mocks and a registration spy. */
function loadAks(stackName: string) {
  return withStack(
    stackName,
    (p) => {
      // Installed after `withStack` reset the registry, so it patches the copy AzKubernetes loads below.
      const spy = captureResourceParents();
      return { pulumi: p, spy, AzKubernetes: require('../../src/aks/AzKubernetes').AzKubernetes };
    },
    aksState,
  );
}

/** AzKubernetes args, or a builder that makes them from the `@pulumi/pulumi` copy loaded for the case (for Outputs). */
export type AksArgs = object | ((pulumi: typeof import('@pulumi/pulumi')) => object);

const resolveArgs = (pulumi: typeof import('@pulumi/pulumi'), args: AksArgs) =>
  typeof args === 'function' ? args(pulumi) : args;

/**
 * Deploys `AzKubernetes` under `stackName` and settles it; returns the error that fails the preview, if any —
 * a constructor throw or an `apply` that rejects the cluster.
 */
async function runAks(stackName: string, name: string, args: AksArgs) {
  const { pulumi, AzKubernetes, spy, captured } = loadAks(stackName);
  let aks: any;
  let error: Error | undefined;
  try {
    aks = new AzKubernetes(name, resolveArgs(pulumi, args));
    await settleAks(pulumi, aks);
  } catch (e) {
    error = e as Error;
    // A failed preview can leave child registrations in flight: let them finish on this case's mock monitor
    // before the next `withStack` swaps it.
    await new Promise((resolve) => setTimeout(resolve, 200));
  } finally {
    spy.restore();
  }
  return { pulumi, aks, error, captured, registered: spy.captured };
}

/** Deploys `AzKubernetes` under `stackName` (fresh module graph, `aksState` mocks) and settles it. */
export async function previewAks(stackName: string, name: string, args: AksArgs): Promise<AksPreview> {
  const { error, ...preview } = await runAks(stackName, name, args);
  if (error) throw error;
  return preview;
}

/** Deploys `AzKubernetes` like `previewAks` and returns the error that fails the preview; fails the test if none. */
export async function previewAksFailure(
  stackName: string,
  name: string,
  args: AksArgs,
): Promise<{ error: Error; captured: Captured[]; registered: RegisteredResource[] }> {
  const { error, captured, registered } = await runAks(stackName, name, args);
  if (!error) throw new Error(`expected the preview of '${name}' to fail, but it succeeded`);
  return { error, captured, registered };
}
