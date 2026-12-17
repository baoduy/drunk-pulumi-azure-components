import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * PULUMI-IDENTITY-001 — `enableResourceIdentity` and `defaultUAssignedId` are independent inputs.
 *
 * The contract every component with both props must honour:
 *
 *   defaultUAssignedId only      -> UserAssigned
 *   enableResourceIdentity only  -> SystemAssigned
 *   both                         -> SystemAssigned + UserAssigned (where the provider has that type)
 *   neither                      -> no identity
 *
 * The shape `identity: enableResourceIdentity ? { … } : undefined` reads as "an identity when the
 * caller asked for one", but it makes the flag a master switch: a caller who supplies only
 * `defaultUAssignedId` silently gets NO identity. That is not merely a missing feature — the CMK
 * encryption blocks and `primaryUserAssignedIdentityId` in several components reference that same
 * identity whenever it is supplied, so the resource ends up naming an identity it does not have and
 * the deployment fails at Azure.
 *
 * Write `enableResourceIdentity || defaultUAssignedId` as the gate instead.
 *
 * Tier 1 (fully enforced) — KNOWN_VIOLATIONS is empty and MUST ONLY SHRINK.
 */

const srcDir = path.resolve(__dirname, '../../src');

const KNOWN_VIOLATIONS: string[] = [];

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.isFile() && full.endsWith('.ts') ? [full] : [];
  });

const relative = (file: string) => path.relative(srcDir, file).split(path.sep).join('/');

const explain = (offenders: string[], why: string) =>
  offenders.length === 0 ? [] : [`${why} Offenders: ${offenders.join(', ')}`];

/**
 * A file gates on the flag alone when `identity:` is followed by `enableResourceIdentity` and then
 * straight into the `?` of a conditional — i.e. nothing widened it with `|| …`. Components that
 * never read `defaultUAssignedId` are out of scope: they have no user-assigned identity to attach.
 */
const gatesOnFlagAlone = (text: string) => {
  if (!text.includes('defaultUAssignedId')) return false;
  return /identity:\s*enableResourceIdentity\s*\?/.test(text);
};

describe('PULUMI-IDENTITY-001 — a user-assigned identity alone still turns an identity on', () => {
  const offenders = walk(srcDir)
    .filter((file) => gatesOnFlagAlone(fs.readFileSync(file, 'utf8')))
    .map(relative)
    .sort();

  test('no component gates its identity on enableResourceIdentity alone', () => {
    const unexpected = offenders.filter((f) => !KNOWN_VIOLATIONS.includes(f));

    expect(
      explain(
        unexpected,
        'These components only attach an identity when `enableResourceIdentity` is set, so a caller ' +
          'who supplies just `defaultUAssignedId` gets none — and any CMK/encryption block that ' +
          'references that identity then names one the resource does not have. Widen the gate to ' +
          '`enableResourceIdentity || defaultUAssignedId`.',
      ),
    ).toEqual([]);
  });

  test('the allow-list only shrinks — nothing on it still violates the rule', () => {
    const fixed = KNOWN_VIOLATIONS.filter((f) => !offenders.includes(f));

    expect(
      explain(
        fixed,
        'These files are on KNOWN_VIOLATIONS but no longer violate the rule. Delete them from the ' +
          'list so the baseline keeps shrinking rather than rotting.',
      ),
    ).toEqual([]);
  });
});
