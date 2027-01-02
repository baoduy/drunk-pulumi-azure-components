/**
 * Shared arrange for the DRK-3111 characterization tests (test infrastructure only — no production code lives here).
 * `deploy` loads one component fresh under stack "dev", creates it and lets its children settle; `resourceBaseline`
 * turns what was registered into a stable, comparable list; `compileCallers` type-checks caller code against `src/`
 * in memory (DRK-3162).
 */
import * as path from 'node:path';
import * as ts from 'typescript';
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

/** A compiler error in a caller file: the source text it points at, its code and its message. */
export type CallerError = { at: string; code: number; message: string };

/**
 * Type-checks each caller (`id` → TypeScript source that imports from `../src/...`) in ONE in-memory program built
 * from the repo's `tsconfig.json`, with `strict` on and `exactOptionalPropertyTypes` as given; nothing is written
 * to disk and the repo's own compiler settings are not changed. Returns, per caller, only the errors reported in that
 * caller's own file: what `src/` itself would report under the setting is not the caller's concern.
 */
export function compileCallers(
  exactOptionalPropertyTypes: boolean,
  callers: Record<string, string>,
): Record<string, CallerError[]> {
  const root = path.resolve(__dirname, '../..');
  const { config } = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
  const { options: repo } = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const options: ts.CompilerOptions = { ...repo, strict: true, exactOptionalPropertyTypes, noEmit: true };
  const files = new Map(
    Object.entries(callers).map(([id, text]) => [path.join(root, '__callers__', `${id}.ts`), text]),
  );

  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists, readFile } = host;
  host.getSourceFile = (name, version, ...rest) =>
    files.has(name)
      ? ts.createSourceFile(name, files.get(name)!, version)
      : getSourceFile.call(host, name, version, ...rest);
  host.fileExists = (name) => files.has(name) || fileExists.call(host, name);
  host.readFile = (name) => files.get(name) ?? readFile.call(host, name);

  const program = ts.createProgram([...files.keys()], options, host);
  return Object.fromEntries(
    Object.keys(callers).map((id) => {
      const file = program.getSourceFile(path.join(root, '__callers__', `${id}.ts`))!;
      const errors = [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)]
        .filter((d) => d.category === ts.DiagnosticCategory.Error)
        .map((d) => ({
          at: file.text.slice(d.start, d.start! + d.length!),
          code: d.code,
          message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
        }));
      return [id, errors];
    }),
  );
}
