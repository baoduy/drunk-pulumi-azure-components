/**
 * Shared arrange for the DRK-3111 characterization tests (test infrastructure only — no production code lives here).
 * `deploy` loads one component fresh under stack "dev", creates it and lets its children settle; `resourceBaseline`
 * turns what was registered into a stable, comparable list.
 */
import { Captured, settle, withStack } from '../testUtils/pulumiMocks';
import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';

type MockState = (args: { type: string; name: string; inputs: any }) => object;

/** Creates `new <exportName>(name, args)` from `modulePath` (relative to this folder) and settles it. */
export async function deploy(modulePath: string, exportName: string, name: string, args: object, state?: MockState) {
  const { pulumi, Component, spy, captured } = withStack(
    'dev',
    (p) => {
      // Installed after `withStack` reset the registry, so it patches the copy the component loads below.
      const spy = captureResourceParents();
      return { pulumi: p, spy, Component: require(modulePath)[exportName] };
    },
    state,
  );
  try {
    const component = new Component(name, args);
    await settle(pulumi, component.urn);
    // Let fire-and-forget children land on this case's mock monitor before the next `withStack` swaps it.
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    spy.restore();
  }
  return { captured, registered: spy.captured };
}

const resourceKey = (res: any) => (res ? `${res.__pulumiType}::${res.__name}` : undefined);

/** `dependsOn` as resource keys; anything that is not a plain resource (an Output) is kept as a marker. */
function dependsOnKeys(dependsOn: unknown) {
  if (dependsOn === undefined) return undefined;
  return [dependsOn]
    .flat()
    .map((d: any) => (typeof d?.__pulumiType === 'string' ? resourceKey(d) : '<not a resource>'));
}

/**
 * Every registered resource as `{ type, name, parent, dependsOn, inputs }`, sorted by type then name so the
 * list does not depend on the order async registrations happen to land in.
 */
export function resourceBaseline(captured: Captured[], registered: RegisteredResource[]) {
  return registered
    .map((r) => ({
      type: r.type,
      name: r.name,
      parent: resourceKey(r.parent),
      dependsOn: dependsOnKeys(r.opts?.dependsOn),
      inputs: captured.find((c) => c.type === r.type && c.name === r.name)?.inputs,
    }))
    .sort((a, b) => `${a.type}::${a.name}`.localeCompare(`${b.type}::${b.name}`));
}
