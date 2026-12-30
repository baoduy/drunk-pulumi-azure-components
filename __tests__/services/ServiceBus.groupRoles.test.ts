import { Captured, dropExitListenerHooks, quietStackHooks, settle, withStack } from '../testUtils/pulumiMocks';
import {
  ENV_CONTRIBUTOR_OID,
  ENV_READONLY_OID,
  envGroupRoles,
  groupOidState,
  roleAssignmentsOf,
  rolesGranted,
} from '../testUtils/roleHarness';
import { GROUP, groupsJoinedBy, kvSandbox, MEMBER, ofType, rsGroup, uidSandbox } from '../testUtils/vaultAccess';

/**
 * DRK-2813 §5 "Service Bus dedicated access groups": each namespace creates its own readOnly/contributor pair,
 * grants each group its roles directly on that namespace only, and returns the groups for PIM setup.
 * Every expected group name, role name and description is a literal from the spec. Grants are direct grants
 * (gate note 4): the contributor group also inherits `Reader` through nesting, which is not asserted here.
 *
 * Mock state: a namespace's id is `<name>_id`; an Entra group's objectId is `<group resource name>_oid`.
 */

const READONLY = 'ROL SANDBOX ORDERS-SB READONLY';
const CONTRIBUTOR = 'ROL SANDBOX ORDERS-SB CONTRIBUTOR';
const ORDERS_ID = 'orders_id';
const VAULT_URL = 'https://kv-sandbox.vault.azure.net/';
const NAMESPACE_KEYS_TOKEN = 'azure-native:servicebus:listNamespaceKeys';

const baseArgs = { rsGroup, sku: { name: 'Standard' }, disableLocalAuth: true };

/** Deploys the named namespaces in stack "sandbox", resource group "rg-sandbox", and lets every child settle. */
async function deployBuses(names: string[], extra: object = {}) {
  const { pulumi, buses, captured } = withStack(
    'sandbox',
    (p) => {
      const { ServiceBus } = require('../../src/services/ServiceBus');
      return { pulumi: p, buses: names.map((name) => new ServiceBus(name, { ...baseArgs, ...extra })) };
    },
    (args) => ({
      ...groupOidState(args),
      // The encryption key's dynamic resource reports its key name and vault URL, as the real provider does.
      ...(args.name.endsWith('orders-encryptKey') ? { name: 'orders-encryptKey', vaultUrl: VAULT_URL } : {}),
    }),
    (args) =>
      args.token === NAMESPACE_KEYS_TOKEN
        ? { primaryConnectionString: 'SB-CONN-P', secondaryConnectionString: 'SB-CONN-S' }
        : undefined,
  );
  for (const bus of buses) await settle(pulumi, bus.id);
  // Group members are added inside an `apply`, after the outputs above resolve.
  await new Promise((resolve) => setTimeout(resolve, 100));
  return { buses, captured };
}

const deployOrders = (extra: object = {}) =>
  deployBuses(['orders'], extra).then(({ buses, captured }) => ({ bus: buses[0], captured }));

/** The registration of the Entra group with this display name; fails the test when there is none. */
function groupNamed(captured: Captured[], displayName: string) {
  const group = ofType(captured, GROUP).find((g) => g.inputs.displayName === displayName);
  expect(group).toBeDefined();
  return group!;
}

const oidOf = (captured: Captured[], displayName: string) => `${groupNamed(captured, displayName).name}_oid`;

/** `[group objectId, member objectId]` of every membership that touches one of `oids`, either side. */
const membershipsTouching = (captured: Captured[], oids: string[]) =>
  ofType(captured, MEMBER)
    .filter((m) => oids.includes(m.inputs.groupObjectId) || oids.includes(m.inputs.memberObjectId))
    .map((m) => [m.inputs.groupObjectId, m.inputs.memberObjectId]);

describe('ServiceBus — dedicated access groups (DRK-2813)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new
  test('Scenario: A namespace gets its own nested pair of groups', async () => {
    const { captured } = await deployOrders();

    const readOnly = oidOf(captured, READONLY);
    const contributor = oidOf(captured, CONTRIBUTOR);
    expect(groupsJoinedBy(captured, contributor)).toEqual([readOnly]);
  });

  // @new
  describe('Scenario Outline: Each group gets exactly its roles on its own namespace', () => {
    test.each([
      ['readOnly', READONLY, ['Reader']],
      ['contributor', CONTRIBUTOR, ['Azure Service Bus Data Sender', 'Azure Service Bus Data Receiver']],
    ])('the %s group gets exactly its roles on "orders" and no role anywhere else', async (_tier, group, roles) => {
      const { captured } = await deployOrders();
      const oid = oidOf(captured, group);

      expect(rolesGranted(captured, oid, ORDERS_ID)).toEqual([...roles].sort());
      expect(rolesGranted(captured, oid)).toEqual([...roles].sort());
    });
  });

  // @new
  test('Scenario: A group of one namespace grants nothing on another', async () => {
    const { captured } = await deployBuses(['orders', 'billing']);
    const ordersGroups = [oidOf(captured, READONLY), oidOf(captured, CONTRIBUTOR)];

    expect(rolesGranted(captured, oidOf(captured, CONTRIBUTOR), 'billing_id')).toEqual([]);
    // D6: every grant of the "orders" groups is on "orders".
    const ordersGrants = roleAssignmentsOf(captured).filter((a) => ordersGroups.includes(a.principalId));
    expect(ordersGrants.length).toBeGreaterThan(0);
    expect(ordersGrants.map((a) => a.scope)).toEqual(ordersGrants.map(() => ORDERS_ID));
  });

  // @new
  describe("Scenario Outline: The caller's members join their group", () => {
    test('"support-team" is in the readOnly group and "oncall-team" is in the contributor group', async () => {
      const { captured } = await deployOrders({
        groupMembers: { readOnly: ['support-team'], contributor: ['oncall-team'] },
      });

      expect(groupsJoinedBy(captured, 'support-team')).toEqual([oidOf(captured, READONLY)]);
      expect(groupsJoinedBy(captured, 'oncall-team')).toEqual([oidOf(captured, CONTRIBUTOR)]);
    });

    // D1: no members listed, in every form; the only membership is the contributor -> readOnly nesting.
    test.each([
      ['groupMembers absent', {}],
      ['groupMembers {}', { groupMembers: {} }],
      ['groupMembers { readOnly: [] }', { groupMembers: { readOnly: [] } }],
    ])('no members listed (%s): both groups have no members', async (_label, extra) => {
      const { captured } = await deployOrders(extra);
      const readOnly = oidOf(captured, READONLY);
      const contributor = oidOf(captured, CONTRIBUTOR);

      expect(membershipsTouching(captured, [readOnly, contributor])).toEqual([[readOnly, contributor]]);
    });

    // D2: a one-sided list puts its ids in its own group only.
    test.each([
      ['readOnly', { readOnly: ['support-team'] }, READONLY],
      ['contributor', { contributor: ['oncall-team'] }, CONTRIBUTOR],
    ])('a %s-only list joins only that group', async (_tier, groupMembers, group) => {
      const { captured } = await deployOrders({ groupMembers });
      const readOnly = oidOf(captured, READONLY);
      const contributor = oidOf(captured, CONTRIBUTOR);
      const [member] = Object.values(groupMembers)[0] as string[];

      expect(groupsJoinedBy(captured, member)).toEqual([oidOf(captured, group)]);
      expect(membershipsTouching(captured, [readOnly, contributor])).toHaveLength(2);
    });
  });

  // @new
  test('Scenario: The groups are returned for PIM setup', async () => {
    const { bus, captured } = await deployOrders();
    const { groupRoles } = bus.getOutputs();

    expect(groupRoles).toBeDefined();
    expect(await groupRoles.readOnly.objectId.promise()).toBe(oidOf(captured, READONLY));
    expect(await groupRoles.readOnly.displayName.promise()).toBe(READONLY);
    expect(await groupRoles.contributor.objectId.promise()).toBe(oidOf(captured, CONTRIBUTOR));
    expect(await groupRoles.contributor.displayName.promise()).toBe(CONTRIBUTOR);
  });

  // @new
  describe('Scenario Outline: Each group says what it is for', () => {
    test.each([
      [
        'readOnly',
        READONLY,
        'Read-only view of Service Bus namespace orders: queues, topics, subscriptions and message counts. Cannot read messages.',
      ],
      [
        'contributor',
        CONTRIBUTOR,
        'People, under PIM. Sends, receives and peeks messages of Service Bus namespace orders, dead-letter queues included. Member of the namespace readOnly group.',
      ],
    ])('the %s group has its description', async (_tier, group, description) => {
      const { captured } = await deployOrders();

      expect(groupNamed(captured, group).inputs.description).toBe(description);
    });
  });

  // @new — D4: given env groups (absent is covered by every other scenario).
  test('Scenario: The groups are never linked to the env groups', async () => {
    const { captured } = await deployOrders({ groupRoles: envGroupRoles });
    const sbGroups = [oidOf(captured, READONLY), oidOf(captured, CONTRIBUTOR)];
    const envGroups = [ENV_READONLY_OID, ENV_CONTRIBUTOR_OID];

    const linked = membershipsTouching(captured, sbGroups).filter(
      ([group, member]) => envGroups.includes(group) || envGroups.includes(member),
    );
    expect(linked).toEqual([]);
  });

  // @new (the encryption leg is @existing) — D3: default identity given.
  test('Scenario: The shared default identity stays out of the groups', async () => {
    const { captured } = await deployOrders({
      sku: { name: 'Premium', capacity: 1 },
      enableEncryption: true,
      vaultInfo: kvSandbox,
      defaultUAssignedId: uidSandbox,
    });
    const sbGroups = [oidOf(captured, READONLY), oidOf(captured, CONTRIBUTOR)];

    expect(groupsJoinedBy(captured, uidSandbox.principalId).filter((g) => sbGroups.includes(g))).toEqual([]);
    expect(
      rolesGranted(captured, uidSandbox.principalId, ORDERS_ID).filter((r) => r.startsWith('Azure Service Bus Data')),
    ).toEqual([]);
    const [namespace] = ofType(captured, 'azure-native:servicebus:Namespace');
    expect(namespace.inputs.encryption.keyVaultProperties).toEqual([
      { keyName: 'orders-encryptKey', keyVaultUri: VAULT_URL, identity: { userAssignedIdentity: uidSandbox.id } },
    ]);
  });

  // @existing — D7: SAS strings are stored only with local auth on and a vault given.
  describe('Scenario: Shared access keys are still stored when local auth is on', () => {
    const connSecretsOf = (captured: Captured[]) =>
      ofType(captured, 'drunk:azure:VaultSecret')
        .filter((s) => s.name.endsWith('-conn') && s.name !== 'orders-bus-default-conn')
        .map((s) => s.name)
        .sort();

    test('the connection strings of "orders" are stored in "kv-sandbox"', async () => {
      const { captured } = await deployOrders({ disableLocalAuth: false, vaultInfo: kvSandbox });

      expect(connSecretsOf(captured)).toEqual(
        ['orders-RootManageSharedAccessKey', 'orders-orders-listen', 'orders-orders-send']
          .flatMap((rule) => [`${rule}-primary-conn`, `${rule}-secondary-conn`])
          .sort(),
      );
      const vaults = ofType(captured, 'drunk:azure:VaultSecrets').map((s) => s.inputs.vaultInfo.resourceName);
      expect(vaults.length).toBeGreaterThan(0);
      expect(new Set(vaults)).toEqual(new Set(['kv-sandbox']));
    });

    test.each([
      ['local auth off, vault given', { disableLocalAuth: true, vaultInfo: kvSandbox }],
      ['local auth on, no vault', { disableLocalAuth: false }],
    ])('%s: no connection string is stored', async (_label, extra) => {
      const { captured } = await deployOrders(extra);

      expect(connSecretsOf(captured)).toEqual([]);
    });
  });
});
