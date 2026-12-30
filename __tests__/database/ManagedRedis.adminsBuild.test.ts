import { withStack, settle, quietStackHooks, dropExitListenerHooks, Captured } from '../testUtils/pulumiMocks';

/**
 * DRK-2823 Build — edges of `ManagedRedisArgs.groupMembers.admin` the frozen ATs do not reach:
 * an admin object ID given as a distinct Output, and app identities sharing an object ID (allowed, as before admins).
 */

const ASSIGNMENT = 'azure-native:redisenterprise:AccessPolicyAssignment';
const ALICE = '0f8fad5b-d9cb-469f-a165-70867728950e';
const SHARED = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

type Pulumi = typeof import('@pulumi/pulumi');
// Jest gives tests a copy of `process`; unhandled rejections land on the real one.
const realProcess: NodeJS.Process = require('node:module')._load('process');

/** Deploys `ManagedRedis('cache1', args(pulumi))` on `dev` and returns its access policy assignments. */
async function assignmentsOf(args: (pulumi: Pulumi) => object) {
  const { pulumi, ManagedRedis, captured } = withStack('dev', (p) => ({
    pulumi: p,
    ManagedRedis: require('../../src/database').ManagedRedis,
  }));
  const component = new ManagedRedis('cache1', {
    rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
    ...args(pulumi),
  });
  await settle(pulumi, component.id);
  await new Promise((resolve) => setTimeout(resolve, 50));
  return captured
    .filter((c: Captured) => c.type === ASSIGNMENT)
    .map(({ name, inputs }) => ({
      name,
      assignmentName: inputs.accessPolicyAssignmentName,
      objectId: inputs.user.objectId,
    }));
}

const defaultUid = (principalId: unknown) => ({
  id: 'uid-default-id',
  clientId: 'CLIENT-DEFAULT',
  principalId,
  resourceName: 'uid-default',
  resourceGroupName: 'rg',
});

describe('ManagedRedis admin members — Build edges (DRK-2823)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test('an admin object ID given as a distinct Output gets a Redis user named by its list position', async () => {
    const users = await assignmentsOf((p) => ({
      defaultUAssignedId: defaultUid(p.output(SHARED)),
      groupMembers: { admin: [p.output(ALICE)] },
    }));

    expect(users).toEqual([
      { name: 'cache1-default-uid-policy', assignmentName: 'defaultuid', objectId: SHARED },
      { name: 'cache1-admin0-policy', assignmentName: 'admin0', objectId: ALICE },
    ]);
  });

  test('a plain admin object ID keeps its ID-based name when the default identity is an Output', async () => {
    const users = await assignmentsOf((p) => ({
      defaultUAssignedId: defaultUid(p.output(SHARED)),
      groupMembers: { admin: [ALICE] },
    }));

    expect(users[1]).toEqual({
      name: 'cache1-0f8fad5bd9cb469fa16570867728950e-policy',
      assignmentName: '0f8fad5bd9cb469fa16570867728950e',
      objectId: ALICE,
    });
  });

  // An app identity listed first, then an Output admin repeating its object ID: only the admin's Redis user fails.
  test('an Output admin repeating an app identity object ID fails its own Redis user only', async () => {
    const rejections: string[] = [];
    const record = (e: unknown) => rejections.push((e as Error).message);
    const jestListeners = realProcess.rawListeners('unhandledRejection') as ((...a: unknown[]) => void)[];
    realProcess.removeAllListeners('unhandledRejection').on('unhandledRejection', record);
    try {
      const users = await assignmentsOf((p) => ({
        defaultUAssignedId: defaultUid(ALICE),
        groupMembers: { admin: [p.output(ALICE.toUpperCase())] },
      }));

      expect(users).toEqual([{ name: 'cache1-default-uid-policy', assignmentName: 'defaultuid', objectId: ALICE }]);
    } finally {
      realProcess.removeListener('unhandledRejection', record);
      jestListeners.forEach((l) => realProcess.on('unhandledRejection', l));
    }
    const message = `ManagedRedis 'cache1': object ID '${ALICE.toUpperCase()}' is listed twice (defaultUAssignedId, groupMembers.admin[0]).`;
    expect(rejections.some((m) => m.endsWith(message))).toBe(true);
  });

  test.each([
    ['plain strings', (_p: Pulumi) => SHARED],
    ['Outputs', (p: Pulumi) => p.output(SHARED)],
  ])('app identities sharing an object ID (%s) stay allowed, with or without admins', async (_l, id) => {
    for (const admin of [[], [ALICE]]) {
      const users = await assignmentsOf((p) => ({
        defaultUAssignedId: defaultUid(id(p)),
        additionalUserAssignedIds: [{ name: 'jobs', principalId: id(p) }],
        groupMembers: { admin },
      }));

      expect(users.map((u) => [u.name, u.objectId])).toEqual([
        ['cache1-default-uid-policy', SHARED],
        ['cache1-jobs-policy', SHARED],
        ...admin.map((a) => [`cache1-${a.replace(/-/g, '')}-policy`, a]),
      ]);
    }
  });
});
