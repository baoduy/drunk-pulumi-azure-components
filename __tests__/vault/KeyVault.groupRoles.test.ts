import { Captured, settle, withStack } from '../testUtils/pulumiMocks';

// A Key Vault grants its data roles to its own Contributor/ReadOnly groups at vault scope, never at
// resource-group level; components reach the vault by joining those groups.

const groupOid = (args: { type: string; name: string }) =>
  args.type === 'azuread:index/group:Group' ? { objectId: `${args.name}_oid` } : {};

function deployVault(extra: object = {}) {
  return withStack(
    'dev',
    () => {
      const { KeyVault } = require('../../src/vault/KeyVault');
      const vault = new KeyVault('kv1', {
        rsGroup: { resourceGroupName: 'rg1', location: 'eastus' },
        groupRoles: {
          contributor: { objectId: 'org_contributor_oid', displayName: 'org c' },
          readOnly: { objectId: 'org_readonly_oid', displayName: 'org r' },
        },
        ...extra,
      });
      return { vault };
    },
    groupOid,
  );
}

const ofType = (captured: Captured[], type: string) => captured.filter((c) => c.type === type);

describe('KeyVault — its own access groups', () => {
  let logSpy: jest.SpyInstance;
  beforeEach(() => (logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined)));
  afterEach(() => logSpy.mockRestore());

  // DRK-2806 §5: the expected role names are the spec's literals, so a change to the map cannot pass unnoticed.
  async function vaultGroupRoles() {
    const { vault, captured } = deployVault();
    await settle(require('@pulumi/pulumi'), vault.id);
    const { getRoleDefinitionByName } = require('../../src/azAd/helpers/rolesBuiltIn');

    const assignments = ofType(captured, 'azure-native:authorization:RoleAssignment');
    const rolesOf = (oidSuffix: string) =>
      assignments
        .filter((a) => String(a.inputs.principalId).toLowerCase().endsWith(oidSuffix))
        .map((a) => a.inputs.roleDefinitionId)
        .sort();
    const idsOf = (names: string[]) => names.map((n) => getRoleDefinitionByName(n).id).sort();
    return { assignments, rolesOf, idsOf };
  }

  test('Scenario: The vault readOnly group keeps everything components need — on the vault only', async () => {
    const { assignments, rolesOf, idsOf } = await vaultGroupRoles();

    expect(assignments.every((a) => a.inputs.scope === 'kv1_id')).toBe(true);
    expect(rolesOf('-readonly_oid')).toEqual(
      [...idsOf(['Key Vault Crypto Service Encryption User']), 'kv1-read-by-url_id'].sort(),
    );
  });

  test('Scenario: The vault contributor group can no longer manage keys', async () => {
    const { rolesOf, idsOf } = await vaultGroupRoles();

    expect(rolesOf('-contributor_oid')).toEqual(idsOf(['Key Vault Secrets Officer', 'Key Vault Certificates Officer']));
  });

  test('readOnly reads secrets and certs by URL through a get-only custom role, and nothing it holds can list them', async () => {
    const { vault, captured } = deployVault();
    await settle(require('@pulumi/pulumi'), vault.id);
    const { getRoleDefinitionByName } = require('../../src/azAd/helpers/rolesBuiltIn');
    const { rsRoleDefinitions } = require('../../src/azAd/helpers/rsRoleDefinition');

    const [custom] = ofType(captured, 'azure-native:authorization:RoleDefinition');
    expect(custom.inputs.permissions).toEqual([
      { actions: [], dataActions: ['Microsoft.KeyVault/vaults/secrets/getSecret/action'] },
    ]);
    expect(custom.inputs.roleName).toBe('Key Vault Read By Url (kv1)');

    const readOnlyDataActions: string[] = [
      ...custom.inputs.permissions[0].dataActions,
      ...rsRoleDefinitions.keyVault.readOnly.flatMap((n: string) =>
        getRoleDefinitionByName(n).properties.permissions.flatMap((p: any) => p.dataActions ?? []),
      ),
    ];
    expect(readOnlyDataActions).not.toContain('Microsoft.KeyVault/vaults/secrets/readMetadata/action');
    expect(readOnlyDataActions).not.toContain('Microsoft.KeyVault/vaults/certificates/read');
  });

  test("Scenario Outline: A component's own groups are never linked to the env groups — vault; groupMembers joins them", async () => {
    const { vault, captured } = deployVault({
      groupMembers: { contributor: ['deployer_oid'], readOnly: ['reader_oid'] },
    });
    await settle(require('@pulumi/pulumi'), vault.id);

    const members = ofType(captured, 'azuread:index/groupMember:GroupMember');
    const groupOf = (oid: string) => String(members.find((m) => m.inputs.memberObjectId === oid)?.inputs.groupObjectId);
    expect(members.map((m) => m.inputs.memberObjectId)).not.toContain('org_contributor_oid');
    expect(members.map((m) => m.inputs.memberObjectId)).not.toContain('org_readonly_oid');
    // DRK-2806 "A component's own groups are never linked to the env groups": nor the other way round.
    const vaultGroups = (m: Captured) => /-(readonly|contributor)_oid$/i.test(String(m.inputs.memberObjectId));
    expect(members.filter(vaultGroups).map((m) => m.inputs.groupObjectId)).not.toContain('org_contributor_oid');
    expect(members.filter(vaultGroups).map((m) => m.inputs.groupObjectId)).not.toContain('org_readonly_oid');
    expect(groupOf('deployer_oid')).toMatch(/-contributor_oid$/i);
    expect(groupOf('reader_oid')).toMatch(/-readonly_oid$/i);
  });

  test('the shared default identity joins the vault read-only group, and the groups are in the outputs', async () => {
    const { vault, captured } = deployVault({
      defaultUAssignedId: {
        id: 'uid_id',
        clientId: 'uid_client',
        principalId: 'uid_principal',
        resourceName: 'u',
        resourceGroupName: 'rg1',
      },
    });
    await settle(require('@pulumi/pulumi'), vault.id);

    const uidMember = ofType(captured, 'azuread:index/groupMember:GroupMember').find(
      (m) => m.inputs.memberObjectId === 'uid_principal',
    );
    expect(String(uidMember?.inputs.groupObjectId)).toMatch(/-readonly_oid$/i);

    const outputs = vault.getOutputs();
    expect(await outputs.groupRoles!.readOnly.objectId.promise()).toMatch(/-readonly_oid$/i);
  });

  test('a vault that carries no groups adds nobody', async () => {
    const result = withStack('dev', (pulumi) => {
      const { addVaultGroupMember } = require('../../src/vault/helpers');
      const parent = new pulumi.ComponentResource('test:parent', 'p');
      const out = addVaultGroupMember(
        'x',
        { id: 'ext_id', resourceName: 'ext', resourceGroupName: 'rg' },
        'readOnly',
        'member_oid',
        parent,
      );
      return { out, pulumi };
    });
    await result.out.promise();
    await settle(result.pulumi, result.pulumi.output('done'));
    expect(ofType(result.captured, 'azuread:index/groupMember:GroupMember')).toHaveLength(0);
  });
});
