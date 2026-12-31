import * as fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { DocumentationGenerator, defaultDocsPath } from '../../.tasks/generate-docs';

// DRK-2860 §5 — "The docs generator writes into docs and leaves the components folder alone".
// R4: the generator only ever writes into a temp dir here, never into the repo's docs folder.
describe('The docs generator writes into docs and leaves the components folder alone', () => {
  const repoRoot = path.resolve(__dirname, '../..');
  const serviceBusPage = '# ServiceBus\n\nHand-written component page.\n';
  let workDir: string;
  let srcPath: string;
  let outPath: string;

  const writeSource = (relativePath: string, purpose: string) => {
    const file = path.join(srcPath, relativePath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `/**\n * ${purpose}\n */\nexport const value = 1;\n`);
  };

  const seedServiceBusPage = () => {
    fs.mkdirSync(path.join(outPath, 'components'), { recursive: true });
    fs.writeFileSync(path.join(outPath, 'components', 'ServiceBus.md'), serviceBusPage);
    expect(fs.readFileSync(path.join(outPath, 'components', 'ServiceBus.md'), 'utf8')).toBe(serviceBusPage);
  };

  beforeEach(async () => {
    workDir = await mkdtemp(path.join(tmpdir(), 'generate-docs-'));
    srcPath = path.join(workDir, 'src');
    outPath = path.join(workDir, 'docs');
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  test('the generator writes into the "docs" folder of the repo by default', () => {
    expect(defaultDocsPath).toBe(path.join(repoRoot, 'docs'));
  });

  test('the VpnGateway page is written to the "vnet" section of "docs", with the same content as today', async () => {
    // Today's page = the output of the origin/dev generator (bedcc62) for src/vnet/VpnGateway.ts, not the committed page.
    const today = fs.readFileSync(path.join(__dirname, 'fixtures', 'VpnGateway.today.md'), 'utf8');

    await new DocumentationGenerator(path.join(repoRoot, 'src'), outPath).generateDocumentation();

    expect(fs.readFileSync(path.join(outPath, 'vnet', 'VpnGateway.md'), 'utf8')).toBe(today);
    expect(fs.readFileSync(path.join(outPath, 'index.md'), 'utf8')).toContain(
      '- [VpnGateway.ts](./vnet/VpnGateway.md) - The zone-redundant VPN gateway SKUs; Azure retires the non-AZ and legacy ones. */\n',
    );
  });

  test('the "ServiceBus" page in "docs/components" is unchanged and the generator adds no page to "docs/components"', async () => {
    writeSource('components/Queue.ts', 'Queue page.');
    writeSource('vnet/Gateway.ts', 'Gateway page.');
    seedServiceBusPage();

    await new DocumentationGenerator(srcPath, outPath).generateDocumentation();

    expect(fs.readFileSync(path.join(outPath, 'components', 'ServiceBus.md'), 'utf8')).toBe(serviceBusPage);
    expect(fs.readdirSync(path.join(outPath, 'components'), { recursive: true })).toEqual(['ServiceBus.md']);
    const index = fs.readFileSync(path.join(outPath, 'index.md'), 'utf8');
    expect(index).not.toContain('Queue');
    expect(index).toContain('- [Gateway.ts](./vnet/Gateway.md) - Gateway page.\n');
    expect(fs.existsSync(path.join(outPath, 'vnet', 'Gateway.md'))).toBe(true);
  });

  test('a page under a "components" folder deeper in the tree is still written and listed', async () => {
    writeSource('aks/components/Pool.ts', 'Pool page.');
    seedServiceBusPage();

    await new DocumentationGenerator(srcPath, outPath).generateDocumentation();

    expect(fs.readFileSync(path.join(outPath, 'aks', 'components', 'Pool.md'), 'utf8')).toContain(
      '# Pool.ts\n\n**File Path:** `aks/components/Pool.ts`\n\n## Purpose\n\nPool page.\n',
    );
    expect(fs.readFileSync(path.join(outPath, 'index.md'), 'utf8')).toContain(
      '- [Pool.ts](./aks/components/Pool.md) - Pool page.\n',
    );
    expect(fs.readdirSync(path.join(outPath, 'components'), { recursive: true })).toEqual(['ServiceBus.md']);
  });

  test('a page under a folder whose name only starts with "components" is still written and listed', async () => {
    writeSource('componentsX/Widget.ts', 'Widget page.');
    seedServiceBusPage();

    await new DocumentationGenerator(srcPath, outPath).generateDocumentation();

    expect(fs.readFileSync(path.join(outPath, 'componentsX', 'Widget.md'), 'utf8')).toContain(
      '# Widget.ts\n\n**File Path:** `componentsX/Widget.ts`\n\n## Purpose\n\nWidget page.\n',
    );
    expect(fs.readFileSync(path.join(outPath, 'index.md'), 'utf8')).toContain(
      '- [Widget.ts](./componentsX/Widget.md) - Widget page.\n',
    );
    expect(fs.readdirSync(path.join(outPath, 'components'), { recursive: true })).toEqual(['ServiceBus.md']);
  });
});
