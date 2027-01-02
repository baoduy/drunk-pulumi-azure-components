import { quietStackHooks, settle, withStack } from '../testUtils/pulumiMocks';

/**
 * DRK-3111 §5 "A fix that would change the published API is not made": `GroupRoleMember` takes its optional name
 * before its required settings, and a caller still passes the name first.
 */
describe('Scenario: A fix that would change the published API is not made', () => {
  quietStackHooks();

  test('new GroupRoleMember("grm-payments", args) registers a component named "grm-payments"', async () => {
    const { pulumi, GroupRoleMember, captured } = withStack('dev', (p) => {
      // Typed, so a reordered constructor also fails to compile.
      const mod: typeof import('../../src/azAd/GroupRoleMember') = require('../../src/azAd/GroupRoleMember');
      return { pulumi: p, GroupRoleMember: mod.GroupRoleMember };
    });

    const member = new GroupRoleMember('grm-payments', {
      role: { objectId: 'group_oid', displayName: 'ROL DEV PAYMENTS' },
      identity: { principalId: 'member_oid' },
    });
    await settle(pulumi, member.urn);

    expect(captured.filter((c) => c.type === 'drunk:azure:GroupRoleMember').map((c) => c.name)).toEqual([
      'grm-payments',
    ]);
    const groupMembers = captured.filter((c) => c.type === 'azuread:index/groupMember:GroupMember');
    expect(groupMembers.map((c) => ({ name: c.name, ...c.inputs }))).toEqual([
      { name: 'grm-payments-group-oid-member-oid', groupObjectId: 'group_oid', memberObjectId: 'member_oid' },
    ]);
  });
});
