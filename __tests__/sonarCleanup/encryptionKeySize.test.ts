import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { deploySandbox, kvSandbox, rsGroup } from '../testUtils/vaultAccess';

/**
 * DRK-3162 §5 "An encryption key keeps its size": moving the default of `getEncryptionKey` (S7737) must not move the
 * size of the Key Vault key a component asks for. Asserted on the `key.keySize` input of the registered vault key.
 */
describe('Scenario Outline: An encryption key keeps its size', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test.each([
    [
      'storage account',
      'with no name and no size',
      'storage/StorageAccount',
      'StorageAccount',
      'stsandbox',
      {},
      'csp:VaultKeys:stsandbox-encryptKey',
      4096,
    ],
    [
      'virtual machine',
      'named "disk" with no size',
      'vm/VirtualMachine',
      'VirtualMachine',
      'vm-sandbox',
      { network: { subnetId: 'subnet_id' } },
      'csp:VaultKeys:vm-sandbox-disk-encryptKey',
      4096,
    ],
    [
      'Azure SQL',
      'with the size 3072',
      'database/AzSql',
      'AzSql',
      'sql-sandbox',
      { administrators: { azureAdOnlyAuthentication: true }, vulnerabilityAssessment: { enabled: false } },
      'csp:VaultKeys:sql-sandbox-sql-sandbox-az-sql-encryptKey',
      3072,
    ],
  ])(
    'the "%s" asks for an encryption key %s',
    async (_component, _request, modulePath, exportName, name, extra, keyName, size) => {
      const { captured } = await deploySandbox(modulePath, exportName, name, {
        rsGroup,
        vaultInfo: kvSandbox,
        enableEncryption: true,
        ...extra,
      });

      const keys = captured.filter((c) => c.type === 'pulumi-nodejs:dynamic:Resource' && c.name === keyName);
      expect(keys.map((k) => k.inputs.key)).toEqual([{ keySize: size }]);
    },
  );
});
