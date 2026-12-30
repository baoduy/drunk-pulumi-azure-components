import { dropExitListenerHooks, quietStackHooks, registrationOf } from './testUtils/pulumiMocks';
import { deploySandbox, GROUP, STACK } from './testUtils/vaultAccess';

/** The env group pair a ResourceBuilder creates: rule R3 (a caller's own description wins) and the pair's name. */
describe('ResourceBuilder env groups', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test("a caller's own description for the env contributor group is kept", async () => {
    const { captured } = await deploySandbox('ResourceBuilder', 'ResourceBuilder', STACK, {
      groupRolesCreate: { contributor: { description: 'App support, under PIM' } },
    });

    expect(registrationOf(captured, GROUP, 'rol-sandbox-contributor').description).toBe('App support, under PIM');
    expect(registrationOf(captured, GROUP, 'rol-sandbox-readonly').description).toBe(
      'Shared read access for stack sandbox. Gets the readOnly roles that resource groups grant, for components without their own groups.',
    );
  });

  test('the env pair is named after the builder when groupRolesCreate gives no name', async () => {
    const { captured } = await deploySandbox('ResourceBuilder', 'ResourceBuilder', 'app', { groupRolesCreate: {} });

    expect(
      captured
        .filter((c) => c.type === GROUP)
        .map((c) => c.inputs.displayName)
        .sort(),
    ).toEqual(['ROL SANDBOX APP CONTRIBUTOR', 'ROL SANDBOX APP READONLY']);
  });
});
