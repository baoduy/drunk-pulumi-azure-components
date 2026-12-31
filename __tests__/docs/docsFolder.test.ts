import * as fs from 'node:fs';
import * as path from 'node:path';

// DRK-2860 §5 — the documentation folder is docs, ready for GitHub Pages.
const repoRoot = path.resolve(__dirname, '../..');
const read = (relativePath: string) => fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
const exists = (relativePath: string) => fs.existsSync(path.join(repoRoot, relativePath));

describe('Every page keeps its place inside docs', () => {
  test.each([
    ['the AzKubernetes page', 'docs/aks/AzKubernetes.md'],
    ['the guide "Entra ID Groups for SRE and MDM Teams"', 'docs/azAd/SRE-MDM-Access-Guide.md'],
    ['the infra roles diagram', 'docs/azAd/diagrams/infra-roles.svg'],
    ['the runtime diagram', 'docs/diagrams/runtime.svg'],
    ['the documentation index', 'docs/index.md'],
  ])('%s is at %s', (_page, file) => {
    expect(exists(file)).toBe(true);
  });

  test('the repo has no "doc" folder', () => {
    expect(exists('doc')).toBe(false);
  });
});

describe('No reference points at the old folder', () => {
  test.each([
    [
      "the README's runtime diagram",
      'README.md',
      '](docs/diagrams/runtime.svg)',
      '](doc/diagrams/runtime.svg)',
      'docs/diagrams/runtime.svg',
    ],
    [
      "the README's link to the SRE and MDM guide",
      'README.md',
      '[Entra ID Groups for SRE and MDM Teams](docs/azAd/SRE-MDM-Access-Guide.md)',
      '](doc/azAd/SRE-MDM-Access-Guide.md)',
      'docs/azAd/SRE-MDM-Access-Guide.md',
    ],
    [
      'the contributor guide for Claude',
      'CLAUDE.md',
      '\n- `docs/` — hand-written documentation, published on GitHub Pages:',
      '`doc/`',
      'docs',
    ],
    [
      'the Copilot instructions',
      '.github/copilot-instructions.md',
      '\ndocs/          Human‑readable deep dives per category\n',
      '\ndoc/ ',
      'docs',
    ],
    [
      'the Skills overview page',
      'Skills/README.md',
      '\n- **docs/** - Category-specific deep dives\n',
      '**doc/**',
      'docs',
    ],
    [
      'the Skills troubleshooting page',
      'Skills/troubleshooting.md',
      '- **Project Documentation**: See `README.md` and `docs/` folder\n',
      '`doc/`',
      'docs',
    ],
    ["the code-analysis tool's ignore list", '.understand-anything/.understandignore', '\ndocs/\n', '\ndoc/\n', 'docs'],
  ])('%s names the "docs" folder and not the "doc" folder', (_place, file, now, old, target) => {
    const text = read(file);

    expect(text).toContain(now);
    expect(text).not.toContain(old);
    expect(exists(target)).toBe(true);
  });
});

describe('Links between pages that work today still work', () => {
  test.each([
    [
      'the documentation index',
      'the VpnGateway page',
      'docs/index.md',
      '](vnet/VpnGateway.md)',
      'docs/vnet/VpnGateway.md',
    ],
    [
      'the guide "Entra ID Groups for SRE and MDM Teams"',
      'the infra roles diagram',
      'docs/azAd/SRE-MDM-Access-Guide.md',
      '](diagrams/infra-roles.svg)',
      'docs/azAd/diagrams/infra-roles.svg',
    ],
    [
      'the AzKubernetes page',
      'the access and permissions reference',
      'docs/aks/AzKubernetes.md',
      '](../access-and-permissions.md)',
      'docs/access-and-permissions.md',
    ],
  ])('the link from %s to %s opens it', (_from, _to, fromFile, link, toFile) => {
    expect(read(fromFile)).toContain(link);
    const href = link.slice(2, -1);
    const resolved = path.relative(repoRoot, path.resolve(repoRoot, path.dirname(fromFile), href));

    expect(resolved.split(path.sep).join('/')).toBe(toFile);
    expect(exists(toFile)).toBe(true);
  });
});

describe('GitHub Pages can render the docs folder', () => {
  const docsRoot = path.join(repoRoot, 'docs');
  const entries = () =>
    exists('docs')
      ? fs.readdirSync(docsRoot, { recursive: true }).map((entry) => String(entry).split(path.sep).join('/'))
      : [];

  test('no page holds text the build reads as a template instruction', () => {
    const pages = entries().filter((entry) => /\.(md|html)$/.test(entry));
    expect(pages).toContain('index.md');
    expect(pages).toContain('aks/AzKubernetes.md');

    const withTemplateText = pages.filter((page) =>
      /\{\{|\{%/.test(fs.readFileSync(path.join(docsRoot, page), 'utf8')),
    );
    expect(withTemplateText).toEqual([]);
  });

  test('no file or folder name starts with "_", so the build drops none', () => {
    const all = entries();
    expect(all).toContain('azAd/diagrams/infra-roles.svg');

    expect(all.filter((entry) => entry.split('/').some((part) => part.startsWith('_')))).toEqual([]);
  });

  test('the documentation index is the home page', () => {
    expect(read('docs/index.md').startsWith('# Documentation Index\n')).toBe(true);
  });
});

// @integration — asserts on the pack inputs (slice note 2); the Build's clean-pack row compares the bin/ file list.
describe('The published package is the same apart from the README links', () => {
  test('it holds the same files as before', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string>; files?: string[] };
    const tsconfig = JSON.parse(read('tsconfig.json')) as { compilerOptions: { rootDir: string; outDir: string } };

    expect(pkg.scripts['copy-pkg']).toBe(
      'tsx ./.tasks/npm-package.ts && cpy README.md bin/ && cpy PulumiPlugin.yaml bin/',
    );
    expect(pkg.files).toBeUndefined();
    expect(tsconfig.compilerOptions.rootDir).toBe('./src');
    expect(tsconfig.compilerOptions.outDir).toBe('./bin');
  });

  test('only its README differs, where its links point into "docs"', () => {
    const readme = read('README.md');
    const docLinks = readme.match(/\]\(docs?\/[^)]*\)/g);

    expect(docLinks).toEqual([
      '](docs/diagrams/runtime.svg)',
      '](docs/access-and-permissions.md)',
      '](docs/index.md)',
      '](docs/azAd/AzRole.md)',
      '](docs/azAd/GroupRole.md)',
      '](docs/azAd/SRE-MDM-Access-Guide.md)',
      '](docs/azAd/InfraPulumiDeployer.md)',
      '](docs/azAd/InfraRoles.md)',
    ]);
  });
});
