import * as pulumi from '@pulumi/pulumi';
import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';

pulumi.runtime.setMocks({
  newResource: (args: pulumi.runtime.MockResourceArgs) => ({
    id: `${args.name}_id`,
    state: { ...args.inputs, objectId: `${args.name}_oid` },
  }),
  call: (args: pulumi.runtime.MockCallArgs) => args.inputs,
});

import { GroupRole } from '../../src/azAd/GroupRole';
import { ResourceBuilder } from '../../src/ResourceBuilder';

const GROUP = 'azuread:index/group:Group';
const AUTH = 'azure-native:authorization:RoleAssignment';

async function capture(build: () => void) {
  const { captured, restore } = captureResourceParents();
  try {
    build();
    await new Promise((resolve) => setTimeout(resolve, 100));
    return captured;
  } finally {
    restore();
  }
}

/** Every option chain a resource is deleted through: its own deletedWith and each ancestor's. */
function deletedWithChain(captured: RegisteredResource[], r: RegisteredResource) {
  const chain: unknown[] = [];
  for (let cur: RegisteredResource | undefined = r; cur; ) {
    if (cur.opts.deletedWith) chain.push(cur.opts.deletedWith);
    cur = captured.find((c) => c.res === cur!.parent);
  }
  return chain;
}

// Entra ID deletes groups with nothing else: deletedWith on them, or on any component above them,
// made Pulumi drop them from state without deleting them.
describe('GroupRole teardown', () => {
  test('its Entra groups are deleted explicitly, even when the caller passes deletedWith', async () => {
    const scope = new pulumi.CustomResource('test:index:Vault', 'vault1', {});
    const captured = await capture(() => new GroupRole('team', {}, { deletedWith: scope }));
    const groups = captured.filter((c) => c.type === GROUP);
    expect(groups).toHaveLength(2);
    for (const g of groups) expect(deletedWithChain(captured, g)).toEqual([]);
  });
});

describe('ResourceBuilder teardown', () => {
  test('the group roles it creates are deleted explicitly', async () => {
    const captured = await capture(() => new ResourceBuilder('rb-groups', { groupRolesCreate: {} } as any));
    const groups = captured.filter((c) => c.type === GROUP);
    expect(groups).toHaveLength(2);
    for (const g of groups) expect(deletedWithChain(captured, g)).toEqual([]);
  });

  test('a role assignment at its resource group is deleted explicitly', async () => {
    const captured = await capture(() => {
      const rb = new ResourceBuilder('rb-grant', {} as any);
      rb.roleAssignment({ roleName: 'Reader', principalType: 'Group', principalId: 'p1' });
    });
    const grant = captured.find((c) => c.type === AUTH && c.name.startsWith('rb-grant-Reader'));
    expect(grant).toBeDefined();
    expect(deletedWithChain(captured, grant!)).toEqual([]);
  });
});
