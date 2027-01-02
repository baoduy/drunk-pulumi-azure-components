import { dropExitListenerHooks, quietStackHooks, settle, withStack } from '../testUtils/pulumiMocks';
import { deploySandbox, kvSandbox, onlyOf, rsGroup, uidSandbox } from '../testUtils/vaultAccess';

// DRK-3119 D3: every branch of the storage account's managed identity and public network access.

jest.setTimeout(30000);

const STORAGE_TYPE = 'azure-native:storage:StorageAccount';

describe('StorageAccount — managed identity (DRK-3119)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test.each([
    ['no flag and no key', {}, undefined],
    ['enableResourceIdentity only', { enableResourceIdentity: true }, { type: 'SystemAssigned' }],
    [
      'defaultUAssignedId only',
      { defaultUAssignedId: uidSandbox },
      { type: 'UserAssigned', userAssignedIdentities: ['uid-sandbox_id'] },
    ],
    [
      'both identity flags',
      { enableResourceIdentity: true, defaultUAssignedId: uidSandbox },
      { type: 'SystemAssigned,UserAssigned', userAssignedIdentities: ['uid-sandbox_id'] },
    ],
    // A CMK key without the shared default identity is unwrapped by the account's own identity.
    ['a vault key only', { enableEncryption: true }, { type: 'SystemAssigned' }],
  ])('%s', async (_label, props, expected) => {
    const { captured } = await deploySandbox('storage/StorageAccount', 'StorageAccount', 'stid', {
      rsGroup,
      vaultInfo: kvSandbox,
      ...props,
    });

    expect(onlyOf(captured, STORAGE_TYPE).inputs.identity).toEqual(expected);
  });
});

describe('StorageAccount — public network access (DRK-3119)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  const privateLink = { subnetInfo: { subnetId: 'snet' } };

  test.each([
    ['no network', undefined, 'Enabled'],
    ['a private link only', { privateLink }, 'Disabled'],
    ['a private link with public access', { privateLink, publicNetworkAccess: true }, 'Enabled'],
    ['public access without a private link', { publicNetworkAccess: true }, 'Enabled'],
  ])('%s gives %s', async (_label, network, expected) => {
    const { pulumi, StorageAccount, captured } = withStack(
      'dev',
      (p) => ({ pulumi: p, StorageAccount: require('../../src/storage/StorageAccount').StorageAccount }),
      // PrivateEndpoint reads customDnsConfigs[].ipAddresses back off its own resource state.
      (a) =>
        a.type === 'azure-native:network:PrivateEndpoint' ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] } : {},
    );
    const stg = new StorageAccount('stpna', { rsGroup: { resourceGroupName: 'rg' }, network } as any);
    await settle(pulumi, stg.id);

    expect(captured.find((c) => c.type === STORAGE_TYPE)!.inputs.publicNetworkAccess).toBe(expected);
  });
});
