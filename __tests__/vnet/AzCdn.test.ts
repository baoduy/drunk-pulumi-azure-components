import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { deploySandbox, kvSandbox, ofType, onlyOf, rsGroup, uidSandbox } from '../testUtils/vaultAccess';

/**
 * DRK-3118: the CDN profile keeps its identity type after the nested ternary was split out, and every custom
 * domain still gets its domain and HTTPS resources, in the order given.
 */

const endpoint = { originHost: 'stsandbox.z23.web.core.windows.net' };
const deployCdn = (args: object) => deploySandbox('vnet/AzCdn', 'AzCdn', 'cdn-sandbox', { rsGroup, endpoint, ...args });

describe('AzCdn', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test('a profile with no identity asked for has no identity', async () => {
    const { captured } = await deployCdn({});
    expect(onlyOf(captured, 'azure-native:cdn:Profile').inputs.identity).toBeUndefined();
  });

  test('a profile with only its own identity is SystemAssigned with no user identities', async () => {
    const { captured } = await deployCdn({ vaultInfo: kvSandbox, enableResourceIdentity: true });
    expect(onlyOf(captured, 'azure-native:cdn:Profile').inputs.identity).toEqual({ type: 'SystemAssigned' });
  });

  test('a profile with only the shared identity is UserAssigned and lists that identity', async () => {
    const { captured } = await deployCdn({ defaultUAssignedId: uidSandbox });
    expect(onlyOf(captured, 'azure-native:cdn:Profile').inputs.identity).toEqual({
      type: 'UserAssigned',
      userAssignedIdentities: ['uid-sandbox_id'],
    });
  });

  test('a profile with both identities is "SystemAssigned,UserAssigned" (the CDN enum has no space) and lists the shared identity', async () => {
    const { captured } = await deployCdn({ defaultUAssignedId: uidSandbox, enableResourceIdentity: true });
    expect(onlyOf(captured, 'azure-native:cdn:Profile').inputs.identity).toEqual({
      type: 'SystemAssigned,UserAssigned',
      userAssignedIdentities: ['uid-sandbox_id'],
    });
  });

  test('each custom domain gets a custom domain and an HTTPS enabler, in the order given', async () => {
    const { captured } = await deployCdn({
      endpoint: { ...endpoint, domainNames: ['www.contoso.com', 'api.contoso.com'] },
    });

    expect(
      ofType(captured, 'azure-native:cdn:CustomDomain').map((c) => [
        c.name,
        c.inputs.customDomainName,
        c.inputs.hostName,
      ]),
    ).toEqual([
      ['cdn-sandbox-www.contoso.com', 'www-contoso-com', 'www.contoso.com'],
      ['cdn-sandbox-api.contoso.com', 'api-contoso-com', 'api.contoso.com'],
    ]);
    expect(captured.filter((c) => c.type.startsWith('pulumi-nodejs:dynamic')).map((c) => c.name)).toEqual([
      'azure-native:custom:CdnHttpsEnableProvider:cdn-sandbox-www.contoso.com',
      'azure-native:custom:CdnHttpsEnableProvider:cdn-sandbox-api.contoso.com',
    ]);
  });
  test('an endpoint with response headers and CORS gets those rules after the HTTPS and cache rules, numbered in order', async () => {
    const { captured } = await deployCdn({
      endpoint: { ...endpoint, securityResponseHeaders: { 'X-Frame-Options': 'DENY' }, cors: ['https://contoso.com'] },
    });

    const rules = onlyOf(captured, 'azure-native:cdn:Endpoint').inputs.deliveryPolicy.rules;
    expect(rules.map((r: any) => [r.name, r.order])).toEqual([
      ['enforceHttps', 1],
      ['indexCache', 2],
      ['defaultResponseHeaders', 3],
      ['allowsCors1', 4],
    ]);
    expect(rules[2].actions.map((a: any) => [a.parameters.headerName, a.parameters.value])).toEqual([
      ['X-Frame-Options', 'DENY'],
    ]);
  });
});
