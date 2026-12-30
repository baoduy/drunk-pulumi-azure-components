import { dropExitListenerHooks, quietStackHooks } from './testUtils/pulumiMocks';
import { deploySandbox, MEMBER, ofType, STACK } from './testUtils/vaultAccess';

/** `ResourceBuilder.addIdentityToRole` adds an identity to the env group of the tier it names, and only when the builder has env groups. */

async function addToRole(builderArgs: object) {
  const { component, captured } = await deploySandbox('ResourceBuilder', 'ResourceBuilder', STACK, builderArgs);
  await component.addIdentityToRole('contributor', { principalId: 'app-sandbox_principal' })?.promise?.();
  await new Promise((resolve) => setTimeout(resolve, 100));
  return ofType(captured, MEMBER)
    .filter((m) => m.inputs.memberObjectId === 'app-sandbox_principal')
    .map((m) => m.inputs.groupObjectId);
}

describe('ResourceBuilder.addIdentityToRole', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test('adds the identity to the env group of the named tier only', async () => {
    expect(await addToRole({ groupRolesCreate: {} })).toEqual(['rol-sandbox-contributor_oid']);
  });

  test('adds nothing when the builder has no env groups', async () => {
    expect(await addToRole({})).toEqual([]);
  });
});
