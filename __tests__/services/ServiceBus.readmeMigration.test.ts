import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * DRK-2813 spec gate note 1 / brief §8: the migration note (moved from the README to docs/access-and-permissions.md)
 * must tell consumers that app identities lose Service Bus data access through the env groups, which two roles a
 * person grants by hand, and that a resource group given the `serviceBus` entry must drop it. An incomplete note
 * ships as a silent outage.
 */

const page = fs.readFileSync(path.resolve(__dirname, '../../docs/access-and-permissions.md'), 'utf8');

/** The text of the `## Upgrading to the least-privilege role map` section, up to the next `## ` heading. */
function migrationSection() {
  const start = page.search(/^## Upgrading to the least-privilege role map\b/m);
  expect(start).toBeGreaterThanOrEqual(0);
  const rest = page.slice(page.indexOf('\n', start) + 1);
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
}

/** The bullets of the migration section that talk about Service Bus, joined. */
const serviceBusBullets = () =>
  migrationSection()
    .split(/\n(?=- )/)
    .filter((bullet) => /Service Bus|`serviceBus`/.test(bullet))
    .join('\n');

describe('docs/access-and-permissions.md — Service Bus migration note (DRK-2813)', () => {
  test('the migration note says app identities lose Service Bus data access through the env groups', () => {
    const note = serviceBusBullets();

    expect(note).toMatch(/app identit/i);
    expect(note).toMatch(/env group/i);
  });

  test.each(['Azure Service Bus Data Sender', 'Azure Service Bus Data Receiver'])(
    'the migration note names "%s" as a role a person grants by hand',
    (role) => {
      expect(serviceBusBullets()).toContain(`\`${role}\``);
    },
  );

  test('the migration note tells resource groups given the serviceBus entry to drop it', () => {
    expect(serviceBusBullets()).toMatch(/`serviceBus`/);
  });
});
