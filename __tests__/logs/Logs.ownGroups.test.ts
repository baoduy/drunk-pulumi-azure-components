import { quietStackHooks, settle, withStack } from '../testUtils/pulumiMocks';
import {
  drain,
  ENV_CONTRIBUTOR_OID,
  ENV_READONLY_OID,
  envGroupRoles,
  groupOidState,
  ofType,
  roleAssignmentsOf,
} from '../testUtils/roleHarness';

// DRK-2806 §3 "Other components" and "Must stay true": the Logs readOnly group takes its roles from the Logs entry
// of the role map, on the workspace and on Application Insights, and is never linked to the env groups.

async function deployLogs() {
  const { pulumi, Logs, captured } = withStack(
    'sandbox',
    (p) => ({ pulumi: p, Logs: require('../../src/logs/Logs').Logs }),
    groupOidState,
  );
  const logs = new Logs('logs-sandbox', {
    rsGroup: { resourceGroupName: 'rg-sandbox', location: 'eastus' },
    groupRoles: envGroupRoles,
    workspace: { enabled: true, appInsightEnabled: true },
  });
  await settle(pulumi, logs.workspace!.id);
  await drain();
  const group = ofType(captured, 'azuread:index/group:Group').find((g) => g.name.endsWith('-logs-readonly'))!;
  return { captured, groupOid: `${group.name}_oid` };
}

describe('Logs — its own readOnly group (DRK-2806)', () => {
  quietStackHooks();

  test('Scenario: Logs takes its readOnly roles from the Logs entry — exactly "Log Analytics Reader" on the workspace and on Application Insights', async () => {
    const { captured, groupOid } = await deployLogs();

    // The workspace and Application Insights of "logs-sandbox" are `logs-sandbox-wp` and `logs-sandbox-ais`.
    const grants = roleAssignmentsOf(captured)
      .filter((a) => a.principalId === groupOid)
      .map(({ name, roleName, scope }) => ({ name, roleName, scope }));
    expect(grants).toEqual(
      expect.arrayContaining([
        // R3: the assignment names stay as they are, so an upgrade replaces nothing.
        { name: 'logs-sandbox-wp-logs-readonly', roleName: 'Log Analytics Reader', scope: 'logs-sandbox-wp_id' },
        { name: 'logs-sandbox-ais-logs-readonly', roleName: 'Log Analytics Reader', scope: 'logs-sandbox-ais_id' },
      ]),
    );
    expect(grants).toHaveLength(2);
  });

  test('Scenario Outline: A component\'s own groups are never linked to the env groups — workspace "logs-sandbox"', async () => {
    const { captured, groupOid } = await deployLogs();

    const members = ofType(captured, 'azuread:index/groupMember:GroupMember').map((m) => m.inputs);
    const envOids = [ENV_READONLY_OID, ENV_CONTRIBUTOR_OID];
    expect(members.filter((m) => m.groupObjectId === groupOid && envOids.includes(m.memberObjectId))).toEqual([]);
    expect(members.filter((m) => m.memberObjectId === groupOid && envOids.includes(m.groupObjectId))).toEqual([]);
  });
});
