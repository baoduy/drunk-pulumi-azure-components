import * as pulumi from '@pulumi/pulumi';
import { captureResourceParents } from '../testUtils/pulumiParentSpy';

pulumi.runtime.setMocks({
  newResource: (args: pulumi.runtime.MockResourceArgs) => ({ id: `${args.name}_id`, state: { ...args.inputs } }),
  call: (args: pulumi.runtime.MockCallArgs) => args.inputs,
});

import { RoleAssignment } from '../../src/azAd/RoleAssignment';

const AUTH = 'azure-native:authorization:RoleAssignment';
const args = { principalId: 'p1', principalType: 'Group', roleName: 'Reader', scope: '/subscriptions/s/x' } as const;

// deletedWith pointing at the wrapper component made Pulumi drop the Azure role assignment from state without
// deleting it whenever the wrapper was removed. Only a caller that knows the scope is deleted may pass deletedWith.
describe('RoleAssignment teardown', () => {
  test('the Azure role assignment is deleted explicitly by default', () => {
    const { captured, restore } = captureResourceParents();
    try {
      new RoleAssignment('ra-default', args);
      const inner = captured.find((c) => c.type === AUTH);
      expect(inner).toBeDefined();
      expect(inner!.opts.deletedWith).toBeUndefined();
    } finally {
      restore();
    }
  });

  test("a caller's deletedWith (the scope resource) still reaches the Azure role assignment", () => {
    const { captured, restore } = captureResourceParents();
    try {
      const scope = new pulumi.ComponentResource('custom:index:Scope', 'scope1');
      new RoleAssignment('ra-scoped', args, { deletedWith: scope });
      expect(captured.find((c) => c.type === AUTH)!.opts.deletedWith).toBe(scope);
    } finally {
      restore();
    }
  });
});

// Without deletedWith, the delete order comes only from dependencies: the assignment must still depend on its scope
// and principal resources, or Pulumi may delete them first. Resolved strings inside apply() would drop that link.
describe('BaseResourceComponent.roleAssignment delete order', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { BaseResourceComponent } = require('../../src/base');
  class Holder extends BaseResourceComponent<any> {
    constructor(name: string) {
      super('Holder', name, {});
    }
  }

  test('the Azure role assignment depends on the scope and principal resources', async () => {
    const { captured, restore } = captureResourceParents();
    try {
      const scopeRes = new pulumi.CustomResource('test:index:Scope', 'scope-res', {});
      const principalRes = new pulumi.CustomResource('test:index:Principal', 'principal-res', {});
      const holder = new Holder('holder1');
      await new Promise<void>((resolve) =>
        holder
          .roleAssignment({
            roleName: 'Reader',
            principalType: 'Group',
            principalId: principalRes.id,
            scope: scopeRes.id,
          })
          .apply(() => resolve()),
      );
      const props = captured.find((c) => c.type === AUTH && c.name.startsWith('holder1'))!.props;
      expect((props.scope as any).resources().has(scopeRes)).toBe(true);
      expect((props.principalId as any).resources().has(principalRes)).toBe(true);
    } finally {
      restore();
    }
  });
});
