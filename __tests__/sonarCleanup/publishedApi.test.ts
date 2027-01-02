import * as path from 'node:path';
import * as ts from 'typescript';

/**
 * DRK-3111 §5 "The published API stays the same". Emits the package's type declarations with the repo's own
 * `tsconfig.json` (in memory, nothing written to disk) and compares them with the snapshot recorded from base
 * `e33dcea` (`__snapshots__/publishedApi.test.ts.snap`). Comments, blank lines, indentation and `private` members
 * are dropped first: none of them is published API. Never re-record it with `-u`: a diff here is an API change.
 */

const ROOT = path.resolve(__dirname, '../..');

/** Declaration text per file under `src/`, keyed by its path relative to the emit root. */
function emitDeclarations(): Record<string, string> {
  const config = ts.getParsedCommandLineOfConfigFile(
    path.join(ROOT, 'tsconfig.json'),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) => {
        throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
      },
    },
  )!;
  const options: ts.CompilerOptions = {
    ...config.options,
    declaration: true,
    emitDeclarationOnly: true,
    removeComments: true,
    inlineSourceMap: false,
    sourceMap: false,
    declarationMap: false,
  };
  const outDir = options.outDir!;
  const out: Record<string, string> = {};
  const result = ts
    .createProgram(config.fileNames, options)
    .emit(undefined, (fileName, text) => (out[path.relative(outDir, fileName).split(path.sep).join('/')] = text));
  const errors = result.diagnostics.filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (errors.length) throw new Error(ts.formatDiagnostics(errors, ts.createCompilerHost(options)));
  return out;
}

/** Trims every line, drops blank lines and `private` member declarations. */
const normalise = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim().replace(/\s+/g, ' '))
    .filter((line) => line && !/^private\s/.test(line) && line !== '#private;')
    .join('\n');

describe('Scenario: The published API stays the same', () => {
  let declarations: Record<string, string>;

  // Q1 default: one emit for the whole package, with a raised timeout.
  beforeAll(() => {
    declarations = Object.fromEntries(
      Object.entries(emitDeclarations())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([file, text]) => [file, normalise(text)]),
    );
  }, 180_000);

  test('the type declarations export the same names with the same parameters and types', () => {
    expect(Object.keys(declarations).length).toBeGreaterThan(100);
    expect(declarations).toMatchSnapshot();
  });
});
