import { withStack, settle, quietStackHooks, dropExitListenerHooks, Captured } from '../testUtils/pulumiMocks';

/**
 * DRK-2602 — `StorageAccount` static websites build Azure Front Door Standard/Premium (`AzFrontDoor`) instead of
 * the retiring classic CDN (`AzCdn`). Design decision 2 (drunkcoding, 2026-12-29), brief DRK-2788 §3 rows 10–11,
 * §6a D8, §7 S1–S2. S3 (`enabled` without `endpoint`) extends `StorageAccount.test.ts`.
 */

const ORIGIN_HOST = 'sa1.z23.web.core.windows.net';

describe('StorageAccount — static website on Azure Front Door (DRK-2602)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  async function deploy(staticWebsite: object) {
    const { pulumi, StorageAccount, captured } = withStack('dev', (p) => ({
      pulumi: p,
      StorageAccount: require('../../src/storage').StorageAccount,
    }));
    const sa = new StorageAccount('sa1', { rsGroup: { resourceGroupName: 'rg' }, policies: { staticWebsite } });
    await settle(pulumi, sa.id);
    const byType = (type: string) => captured.filter((c: Captured) => c.type === type);
    return { byType };
  }

  test('S1 endpoint set → Front Door profile in the account resource group, no classic cdn:Endpoint', async () => {
    const { byType } = await deploy({ enabled: true, endpoint: { originHost: ORIGIN_HOST } });

    expect(byType('azure-native:cdn:Endpoint')).toEqual([]);
    const profiles = byType('azure-native:cdn:Profile');
    expect(profiles).toHaveLength(1);
    expect(profiles[0].inputs.sku).toEqual({ name: 'Standard_AzureFrontDoor' });
    expect(profiles[0].inputs.resourceGroupName).toBe('rg');

    const endpoints = byType('azure-native:cdn:AFDEndpoint');
    expect(endpoints).toHaveLength(1);
    expect(endpoints[0].inputs.resourceGroupName).toBe('rg');
    expect(endpoints[0].inputs.profileName).toBe(profiles[0].name);
    expect(byType('azure-native:cdn:AFDOrigin').map((o) => o.inputs.hostName)).toEqual([ORIGIN_HOST]);
  });

  test('S2 existingProfile and its rsGroup reach Front Door; no profile is created', async () => {
    const { byType } = await deploy({
      enabled: true,
      endpoint: { originHost: ORIGIN_HOST },
      existingProfile: {
        resourceName: 'afd-shared',
        resourceGroupName: 'rg-shared',
        id: 'afd-shared_id',
        rsGroup: { resourceGroupName: 'rg-shared' },
      },
    });

    expect(byType('azure-native:cdn:Profile')).toEqual([]);
    expect(byType('azure-native:cdn:Endpoint')).toEqual([]);
    const endpoints = byType('azure-native:cdn:AFDEndpoint');
    expect(endpoints).toHaveLength(1);
    expect(endpoints[0].inputs.profileName).toBe('afd-shared');
    expect(endpoints[0].inputs.resourceGroupName).toBe('rg-shared');
  });
});
