import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { deploySandbox, kvSandbox, kvSandboxMemberships, onlyOf, rsGroup, uidSandbox } from '../testUtils/vaultAccess';

/** A disk encryption set always encrypts with a key, so it always carries an identity; the shared default identity adds nobody to the vault. */
describe('DiskEncryptionSet identity', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test('given the shared default identity with its own identity off, it uses only that identity and adds nobody', async () => {
    const { captured } = await deploySandbox('vm/DiskEncryptionSet', 'DiskEncryptionSet', 'des-sandbox', {
      rsGroup,
      vaultInfo: kvSandbox,
      defaultUAssignedId: uidSandbox,
    });

    expect(onlyOf(captured, 'azure-native:compute:DiskEncryptionSet').inputs.identity).toEqual({
      type: 'UserAssigned',
      userAssignedIdentities: ['uid-sandbox_id'],
    });
    expect(kvSandboxMemberships(captured)).toEqual([]);
  });
});
