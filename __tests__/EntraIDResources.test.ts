import * as pulumi from '@pulumi/pulumi';

/**
 * EntraIDResources is pure orchestration: AzRole, GroupRole and AppRegistration are mocked
 * (each has its own suite) so these tests cover the keyed wiring and the group references.
 */

pulumi.runtime.setMocks({
  newResource: (args: pulumi.runtime.MockResourceArgs) => ({ id: `${args.name}_id`, state: args.inputs }),
  call: (args: pulumi.runtime.MockCallArgs) => args.inputs,
});

const created: Record<string, Array<{ name: string; args: any }>> = { AzRole: [], GroupRole: [], AppRegistration: [] };

jest.mock('../src/azAd', () => ({
  AzRole: jest.fn().mockImplementation(function (this: any, name: string, args: any) {
    created.AzRole.push({ name, args });
    this.getOutputs = () => ({ objectId: `group-${name}`, displayName: name });
  }),
  GroupRole: jest.fn().mockImplementation(function (this: any, name: string, args: any) {
    created.GroupRole.push({ name, args });
    this.getOutputs = () => ({
      contributor: { objectId: `${name}-contributor`, displayName: `${name} contributor` },
      readOnly: { objectId: `${name}-readOnly`, displayName: `${name} readOnly` },
    });
  }),
  AppRegistration: jest.fn().mockImplementation(function (this: any, name: string, args: any) {
    created.AppRegistration.push({ name, args });
    this.getOutputs = () => ({ clientId: `client-${name}` });
  }),
}));

import { EntraIDResources } from '../src/EntraIDResources';

const sp = { servicePrincipal: { enable: true } };

beforeEach(() => Object.values(created).forEach((list) => (list.length = 0)));

describe('EntraIDResources', () => {
  test('creates every keyed group, group role and app registration, and registers outputs once', () => {
    const spy = jest.spyOn(pulumi.ComponentResource.prototype, 'registerOutputs');

    const entra = new EntraIDResources('entra', {
      groups: { 'biz-apps': {}, ops: {} },
      groupRoles: { payments: {} },
      appRegistrations: { api: {}, web: {} },
    });

    expect(created.AzRole.map((c) => c.name)).toEqual(['biz-apps', 'ops']);
    expect(created.GroupRole.map((c) => c.name)).toEqual(['payments']);
    expect(created.AppRegistration.map((c) => c.name)).toEqual(['api', 'web']);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toEqual(entra.getOutputs());
    expect(Object.keys(entra.getOutputs().appRegistrations)).toEqual(['api', 'web']);
    spy.mockRestore();
  });

  test('memberOfGroups resolves group and group-role keys and keeps the explicit memberof', () => {
    const external = { objectId: 'external', displayName: 'external' };

    new EntraIDResources('entra', {
      groups: { 'biz-apps': {} },
      groupRoles: { payments: {} },
      appRegistrations: {
        api: { ...sp, memberof: [external], memberOfGroups: ['biz-apps', 'payments.readOnly'] },
      },
    });

    const { args } = created.AppRegistration[0];
    expect(args.memberof.map((g: any) => g.objectId)).toEqual(['external', 'group-biz-apps', 'payments-readOnly']);
    expect(args).not.toHaveProperty('memberOfGroups');
  });

  test('an unknown group key throws and names the known keys', () => {
    expect(
      () =>
        new EntraIDResources('entra', {
          groups: { 'biz-apps': {} },
          appRegistrations: { api: { ...sp, memberOfGroups: ['biz-app'] } },
        }),
    ).toThrow(/joins unknown group 'biz-app'. Known groups: biz-apps\./);
  });

  test('memberOfGroups with servicePrincipal disabled throws instead of silently skipping', () => {
    expect(
      () =>
        new EntraIDResources('entra', {
          groups: { 'biz-apps': {} },
          appRegistrations: { api: { memberOfGroups: ['biz-apps'], servicePrincipal: { enable: false } } },
        }),
    ).toThrow(/servicePrincipal\.enable/);
  });

  test('app registrations get the component vaultInfo unless they set their own', () => {
    const vaultInfo = { resourceName: 'kv', id: 'kv-id', resourceGroupName: 'rg' };
    const own = { resourceName: 'kv2', id: 'kv2-id', resourceGroupName: 'rg' };

    new EntraIDResources('entra', { vaultInfo, appRegistrations: { api: {}, web: { vaultInfo: own } } });

    expect(created.AppRegistration[0].args.vaultInfo).toBe(vaultInfo);
    expect(created.AppRegistration[1].args.vaultInfo).toBe(own);
  });
});
