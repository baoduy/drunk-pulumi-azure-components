import * as pulumi from '@pulumi/pulumi';

/** Runs the real azAd classes (only Pulumi itself is mocked) to check what EntraIDResources registers. */

const registered: Array<{ type: string; name: string; inputs: any }> = [];

pulumi.runtime.setMocks({
  newResource: (args: pulumi.runtime.MockResourceArgs) => {
    registered.push({ type: args.type, name: args.name, inputs: args.inputs });
    return {
      id: `${args.name}_id`,
      state: { ...args.inputs, objectId: `${args.name}-oid`, clientId: `${args.name}-cid` },
    };
  },
  call: (args: pulumi.runtime.MockCallArgs) => args.inputs,
});

import { EntraIDResources } from '../src/EntraIDResources';

const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 50 && !check(); i++) await new Promise((r) => setTimeout(r, 20));
};

test('two apps share one vault, and an app joins a sibling group by key', async () => {
  const vaultInfo = { resourceName: 'kv', id: '/subscriptions/s/kv', resourceGroupName: 'rg' };

  new EntraIDResources('entra', {
    vaultInfo,
    groups: { ops: {} },
    groupRoles: { payments: {} },
    appRegistrations: {
      api: { servicePrincipal: { enable: true }, memberOfGroups: ['ops', 'payments.readOnly'] },
      web: {},
    },
  });

  const members = () => registered.filter((r) => r.type === 'azuread:index/groupMember:GroupMember');
  // The app's memberships are created in apply() once the group and service principal ids resolve.
  await waitFor(() => members().filter((m) => m.name.startsWith('api-')).length === 2);

  const apiJoins = members()
    .filter((m) => m.name.startsWith('api-'))
    .map((m) => m.inputs.groupObjectId)
    .sort();
  // The mock gives each resource the object id `<resource name>-oid`; AzRole names its group `rol-<name>`.
  expect(apiJoins).toEqual(['rol-ops-oid', 'rol-payments-readonly-oid']);

  const secretNames = registered.filter((r) => r.type === 'drunk:azure:VaultSecret').map((r) => r.name);
  expect(secretNames).toEqual(expect.arrayContaining(['api-client-id', 'web-client-id']));
  expect(new Set(secretNames).size).toBe(secretNames.length);
});
