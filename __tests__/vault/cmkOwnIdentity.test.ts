import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { deploySandbox, kvSandbox, onlyOf, rsGroup } from '../testUtils/vaultAccess';

/** DRK-2806 input domain D4: storage and SQL turn their own identity on only for a vault key; with no key, no default and own off, none. */
describe.each([
  {
    module: 'storage/StorageAccount',
    exportName: 'StorageAccount',
    name: 'stsandbox',
    type: 'azure-native:storage:StorageAccount',
    extra: {},
  },
  {
    module: 'database/AzSql',
    exportName: 'AzSql',
    name: 'sql-sandbox',
    type: 'azure-native:sql:Server',
    extra: { administrators: { azureAdOnlyAuthentication: true }, vulnerabilityAssessment: { enabled: false } },
  },
])('$exportName identity', ({ module, exportName, name, type, extra }) => {
  quietStackHooks();
  dropExitListenerHooks();

  test('no key, no shared default identity and its own identity off: no identity at all', async () => {
    const { captured } = await deploySandbox(module, exportName, name, { rsGroup, vaultInfo: kvSandbox, ...extra });

    expect(onlyOf(captured, type).inputs.identity).toBeUndefined();
  });
});
