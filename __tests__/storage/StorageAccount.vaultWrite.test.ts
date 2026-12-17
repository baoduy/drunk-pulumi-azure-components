import { asSecret, registrationOf as inputsOf, quietStackHooks, settle, withStack } from '../testUtils/pulumiMocks';
import { captureResourceParents } from '../testUtils/pulumiParentSpy';

/**
 * DRK-1864 acceptance test S7: StorageAccount reads its account keys inside
 * `listStorageAccountKeysOutput(...).apply`, which hands the key values over as plain strings, and writes
 * them to Key Vault through `VaultSecrets`. Every key value must reach the `drunk:azure:VaultSecrets` and
 * `drunk:azure:VaultSecret` component registrations secret-marked, never bare.
 */

const STORAGE_KEYS_TOKEN = 'azure-native:storage:listStorageAccountKeys';
const VAULT_SECRETS_COMPONENT_TYPE = 'drunk:azure:VaultSecrets';
const VAULT_SECRET_COMPONENT_TYPE = 'drunk:azure:VaultSecret';

const vaultInfo = { resourceGroupName: 'rg-vault', resourceName: 'kv1', id: 'kv1_id' };

async function deployAndSettle(extra: (pulumi: typeof import('@pulumi/pulumi')) => object) {
  const { pulumi, sa, spy, captured } = withStack(
    'dev',
    (pulumi) => {
      const spy = captureResourceParents();
      const {
        StorageAccount,
      }: typeof import('../../src/storage/StorageAccount') = require('../../src/storage/StorageAccount');
      const sa = new StorageAccount('sa1', {
        rsGroup: { resourceGroupName: 'rg' },
        vaultInfo,
        ...extra(pulumi),
      } as any);
      return { pulumi, sa, spy };
    },
    undefined,
    (args) =>
      args.token === STORAGE_KEYS_TOKEN
        ? {
            keys: [
              { keyName: 'key1', value: 'STG-KEY-SECRET-1' },
              { keyName: 'key2', value: 'STG-KEY-SECRET-2' },
            ],
          }
        : undefined,
  );
  await settle(pulumi, sa.id);
  spy.restore();
  return {
    registered: spy.captured,
    account: inputsOf(captured, 'azure-native:storage:StorageAccount', 'sa1'),
    components: captured.filter(
      (c) => c.type === VAULT_SECRETS_COMPONENT_TYPE || c.type === VAULT_SECRET_COMPONENT_TYPE,
    ),
  };
}

describe('StorageAccount — account key vault write (DRK-1864)', () => {
  quietStackHooks();

  test('S7 — storage account key values reach the VaultSecrets and VaultSecret registrations secret-marked', async () => {
    const { account, components } = await deployAndSettle(() => ({ allowSharedKeyAccess: true }));

    expect(account.allowSharedKeyAccess).toBe(true);

    expect(inputsOf(components, VAULT_SECRETS_COMPONENT_TYPE, 'sa1').secrets).toEqual(
      asSecret({
        'sa1-key1': { value: 'STG-KEY-SECRET-1', contentType: 'StorageAccount key1' },
        'sa1-key2': { value: 'STG-KEY-SECRET-2', contentType: 'StorageAccount key2' },
      }),
    );
    expect(inputsOf(components, VAULT_SECRET_COMPONENT_TYPE, 'sa1-key1').value).toEqual(asSecret('STG-KEY-SECRET-1'));
    expect(inputsOf(components, VAULT_SECRET_COMPONENT_TYPE, 'sa1-key2').value).toEqual(asSecret('STG-KEY-SECRET-2'));
  }, 30000);

  test('turning shared keys off later deletes the keys from the vault: they are not retained', async () => {
    const { registered } = await deployAndSettle(() => ({ allowSharedKeyAccess: true }));

    const secrets = registered.filter((r) => r.type === 'drunk-pulumi:vault:VaultSecretResourceMock');
    expect(secrets.map((s) => s.opts.retainOnDelete)).toEqual([false, false]);
  }, 30000);

  // Azure reads an unset `allowSharedKeyAccess` as enabled, so the default must be sent as an explicit `false`.
  test.each<[string, (pulumi: typeof import('@pulumi/pulumi')) => object]>([
    ['unset', () => ({})],
    ['undefined', () => ({ allowSharedKeyAccess: undefined })],
    ['false', () => ({ allowSharedKeyAccess: false })],
    ['an Output of false', (pulumi) => ({ allowSharedKeyAccess: pulumi.output(false) })],
  ])('allowSharedKeyAccess %s turns shared keys off and writes no key to the vault', async (_case, extra) => {
    const { account, components } = await deployAndSettle(extra);

    expect(account.allowSharedKeyAccess).toBe(false);
    expect(account.defaultToOAuthAuthentication).toBe(true);
    expect(components).toEqual([]);
  }, 30000);

  test('allowSharedKeyAccess as an Output of true still writes the keys', async () => {
    const { components } = await deployAndSettle((pulumi) => ({ allowSharedKeyAccess: pulumi.output(true) }));

    expect(components.map((c) => c.name).sort()).toEqual(['sa1', 'sa1-key1', 'sa1-key2']);
  }, 30000);
});
