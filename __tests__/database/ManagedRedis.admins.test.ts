import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ManagedRedisArgs } from '../../src/database';
import { withStack, settle, quietStackHooks, dropExitListenerHooks, Captured } from '../testUtils/pulumiMocks';

/**
 * DRK-2820 — Managed Redis admin members (`ManagedRedisArgs.groupMembers.admin`).
 * Acceptance tests for spec DRK-2820 §5 (revision 5) and brief DRK-2822 §6 R1–R5, §6a D1–D10, §3 row 6 (README).
 *
 * "default identity" = `defaultUAssignedId`; "jobs" = `additionalUserAssignedIds: [{ name: 'jobs', ... }]`;
 * "deployed again" = a second run, compared with the first by resource name and inputs (brief §7 slice notes).
 */

const CLUSTER = 'azure-native:redisenterprise:RedisEnterprise';
const DATABASE = 'azure-native:redisenterprise:Database';
const ASSIGNMENT = 'azure-native:redisenterprise:AccessPolicyAssignment';

const ALICE = '0f8fad5b-d9cb-469f-a165-70867728950e';
const BOB = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const DEFAULT_PRINCIPAL = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const JOBS_PRINCIPAL = '9b2c6a5e-1d4f-4e8a-b7c3-5a6d7e8f9a0b';

const defaultUAssignedId = {
  id: 'uid-default-id',
  clientId: 'CLIENT-DEFAULT',
  principalId: DEFAULT_PRINCIPAL,
  resourceName: 'uid-default',
  resourceGroupName: 'rg',
};
const jobs = { name: 'jobs', principalId: JOBS_PRINCIPAL };
const baseArgs = { rsGroup: { resourceGroupName: 'rg', location: 'eastus' } };

type Pulumi = typeof import('@pulumi/pulumi');
type Args = Omit<ManagedRedisArgs, 'rsGroup'>;

/** The Redis user (access policy assignment) an admin object ID gets: named after the ID, never its list index. */
const adminUser = (objectId: string) => {
  const assignmentName = objectId.replace(/-/g, '');
  return {
    name: `cache1-${assignmentName}-policy`,
    inputs: {
      resourceGroupName: 'rg',
      clusterName: 'cache1',
      databaseName: 'default',
      accessPolicyAssignmentName: assignmentName,
      accessPolicyName: 'default',
      user: { objectId },
    },
  };
};

const duplicateError = (objectId: string, first: string, second: string) =>
  `ManagedRedis 'cache1': object ID '${objectId}' is listed twice (${first}, ${second}).`;

// Jest gives tests a copy of `process`; Node's own loader returns the real one, where unhandled rejections land.
const realProcess: NodeJS.Process = require('node:module')._load('process');

/**
 * Deploys `ManagedRedis('cache1', baseArgs + args)` on a fresh `dev` stack. `args` may be a builder taking the
 * case's `@pulumi/pulumi` copy (for Output inputs). `error` is what the constructor threw; `rejections` are the
 * unhandled rejections raised meanwhile, which fail a real Pulumi run (its own handler turns them into errors).
 * Unless `expectRejections`, a rejection fails the test as it would without this harness.
 */
async function deploy(args: Args | ((pulumi: Pulumi) => Args), expectRejections = false) {
  const { pulumi, ManagedRedis, captured } = withStack('dev', (p) => ({
    pulumi: p,
    ManagedRedis: require('../../src/database').ManagedRedis,
  }));
  const rejections: Error[] = [];
  const record = (e: unknown) => rejections.push(e as Error);
  const jestListeners = realProcess.rawListeners('unhandledRejection') as ((...a: unknown[]) => void)[];
  realProcess.removeAllListeners('unhandledRejection');
  realProcess.on('unhandledRejection', record);

  let error: Error | undefined;
  try {
    const component = new ManagedRedis('cache1', {
      ...baseArgs,
      ...(typeof args === 'function' ? args(pulumi) : args),
    });
    await settle(pulumi, component.id);
  } catch (e) {
    error = e as Error;
  } finally {
    // Let pending registrations finish on this case's mock monitor before the next `withStack` swaps it.
    await new Promise((resolve) => setTimeout(resolve, 50));
    realProcess.removeListener('unhandledRejection', record);
    jestListeners.forEach((l) => realProcess.on('unhandledRejection', l));
  }
  if (!expectRejections) expect(rejections).toEqual([]);

  const byType = (type: string) => captured.filter((c: Captured) => c.type === type);
  const users = () => byType(ASSIGNMENT).map(({ name, inputs }) => ({ name, inputs }));
  const userOf = (objectId: string) => users().filter((u) => u.inputs.user.objectId === objectId);
  return { error, rejections, captured, byType, users, userOf };
}

describe('Feature: Managed Redis admin members (DRK-2820)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test('Each listed admin becomes a Redis user with full access', async () => {
    const { error, users } = await deploy({ groupMembers: { admin: [ALICE, BOB] } });

    expect(error).toBeUndefined();
    expect(users()).toEqual([adminUser(ALICE), adminUser(BOB)]);
  });

  test('An admin taken off the list loses access', async () => {
    const first = await deploy({ groupMembers: { admin: [ALICE, BOB] } });
    expect(first.userOf(BOB)).toEqual([adminUser(BOB)]);
    const [aliceBefore] = first.userOf(ALICE);

    const second = await deploy({ groupMembers: { admin: [ALICE] } });

    expect(second.userOf(BOB)).toEqual([]);
    expect(second.userOf(ALICE)).toEqual([aliceBefore]);
    expect(aliceBefore).toEqual(adminUser(ALICE));
  });

  describe('Scenario Outline: A duplicated object ID stops the deployment', () => {
    test.each([
      [
        'a second admin entry',
        { groupMembers: { admin: [ALICE, ALICE] } },
        'groupMembers.admin[0]',
        'groupMembers.admin[1]',
      ],
      [
        'the default identity',
        { defaultUAssignedId: { ...defaultUAssignedId, principalId: ALICE }, groupMembers: { admin: [ALICE] } },
        'defaultUAssignedId',
        'groupMembers.admin[0]',
      ],
      [
        'the extra app identity "jobs"',
        { additionalUserAssignedIds: [{ ...jobs, principalId: ALICE }], groupMembers: { admin: [ALICE] } },
        'jobs',
        'groupMembers.admin[0]',
      ],
    ])('%s with the object ID of "alice"', async (_other, args, first, second) => {
      const { error, byType } = await deploy(args);

      expect(error?.message).toBe(duplicateError(ALICE, first, second));
      expect(byType(CLUSTER)).toEqual([]);
      expect(byType(ASSIGNMENT)).toEqual([]);
    });

    // §6a D5 / R4: object IDs are GUIDs, compared without case.
    test('the same object ID differing only in case is a duplicate', async () => {
      const { error } = await deploy({ groupMembers: { admin: [ALICE, ALICE.toUpperCase()] } });

      expect(error?.message.toLowerCase()).toBe(
        duplicateError(ALICE, 'groupMembers.admin[0]', 'groupMembers.admin[1]').toLowerCase(),
      );
    });

    // §6a D8 / R4: an unresolved Output is checked once resolved, and no admin Redis user is created.
    test('an object ID given as an unresolved Output equal to another admin fails the deploy', async () => {
      const { error, rejections, userOf } = await deploy(
        (pulumi) => ({
          groupMembers: { admin: [pulumi.output(ALICE), ALICE] },
        }),
        true,
      );

      expect(error).toBeUndefined();
      const message = duplicateError(ALICE, 'groupMembers.admin[0]', 'groupMembers.admin[1]');
      // Pulumi prefixes the failing input ("error serializing property ..."); the message must end the text.
      expect(rejections.map((e) => e.message.slice(-message.length))).toContain(message);
      expect(userOf(ALICE)).toEqual([]);
    });
  });

  // §6a D9: an admin entry with no letter or digit hits the existing assignment-name guard, labelled by index.
  test('an empty admin object ID is refused before any resource exists', async () => {
    const { error, byType } = await deploy({ groupMembers: { admin: [''] } });

    expect(error?.message).toBe(
      "ManagedRedis 'cache1': identity 'groupMembers.admin[0]' has no letter or digit for its access policy assignment name.",
    );
    expect(byType(ASSIGNMENT)).toEqual([]);
  });

  test('No Entra group is created for admins', async () => {
    const { error, captured } = await deploy({ groupMembers: { admin: [ALICE] } });

    expect(error).toBeUndefined();
    expect(captured.filter((c) => c.type === 'azuread:index/group:Group')).toEqual([]);
    expect(captured.filter((c) => c.type.startsWith('azuread:'))).toEqual([]);
  });

  test('Adding admins leaves app identities untouched', async () => {
    const identities = { defaultUAssignedId, additionalUserAssignedIds: [jobs] };
    const first = await deploy(identities);
    const appUsers = [...first.userOf(DEFAULT_PRINCIPAL), ...first.userOf(JOBS_PRINCIPAL)];
    expect(appUsers.map((u) => u.name)).toEqual(['cache1-default-uid-policy', 'cache1-jobs-policy']);

    const second = await deploy({ ...identities, groupMembers: { admin: [ALICE] } });

    // The second deploy did list alice: without her Redis user the comparison below proves nothing.
    expect(second.userOf(ALICE)).toEqual([adminUser(ALICE)]);
    expect([...second.userOf(DEFAULT_PRINCIPAL), ...second.userOf(JOBS_PRINCIPAL)]).toEqual(appUsers);
  });

  test.each([
    ['no groupMembers', {}],
    ['groupMembers {}', { groupMembers: {} }],
    ['groupMembers.admin []', { groupMembers: { admin: [] } }],
  ])('A cache with no admin list gets no admin users (%s)', async (_l, args) => {
    const { error, users } = await deploy({ defaultUAssignedId, ...args });

    expect(error).toBeUndefined();
    expect(users().map((u) => u.inputs.user.objectId)).toEqual([DEFAULT_PRINCIPAL]);
    expect(users().map((u) => u.name)).toEqual(['cache1-default-uid-policy']);
  });

  test('Access keys stay off when admins are listed', async () => {
    const { error, byType } = await deploy({ groupMembers: { admin: [ALICE] } });

    expect(error).toBeUndefined();
    expect(byType(DATABASE).map((d) => d.inputs.accessKeysAuthentication)).toEqual(['Disabled']);
  });
});

describe('README — Managed Redis admins (DRK-2820 brief §3 row 6)', () => {
  const readme = fs.readFileSync(path.resolve(__dirname, '../../README.md'), 'utf8');

  /** The `### Managed Redis admins` subsection of `## Access Groups and Roles`, up to its next heading. */
  function adminsSection() {
    const groups = readme.split(/^(?=## )/m).find((s) => s.startsWith('## Access Groups and Roles\n'));
    expect(groups).toBeDefined();
    const start = groups!.search(/^### Managed Redis admins$/m);
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = groups!.slice(groups!.indexOf('\n', start) + 1);
    const end = rest.search(/^### /m);
    return end < 0 ? rest : rest.slice(0, end);
  }

  test('names `groupMembers.admin` for Entra users and service principals, one Redis user each', () => {
    const section = adminsSection();
    expect(section).toContain('`groupMembers.admin`');
    expect(section).toMatch(/Entra users/i);
    expect(section).toMatch(/service principals/i);
  });

  test('says each admin gets the `default` access policy', () => {
    expect(adminsSection()).toMatch(/`default` access policy/);
  });

  test('says a group object ID grants nothing, because Redis has no Entra groups', () => {
    expect(adminsSection()).toMatch(/group object ID/i);
    expect(adminsSection()).toMatch(/grants? (nothing|nobody|no access)/i);
  });

  test('says a removed admin loses access on the next deploy and a duplicate fails the deploy', () => {
    expect(adminsSection()).toMatch(/next deploy/i);
    expect(adminsSection()).toMatch(/(listed twice|duplicate)/i);
  });
});
