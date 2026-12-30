import { withStack, settle, quietStackHooks, dropExitListenerHooks } from '../testUtils/pulumiMocks';
import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';

/**
 * DRK-2602 Build — what the `AzFrontDoor` acceptance tests leave open: parent chain, the names Azure accepts,
 * the origin group's load balancing, the profile output, every rule's full conditions and actions, and the
 * resource options `StorageAccount` passes to its Front Door (brief §3 row 11).
 */
const CDN = 'azure-native:cdn:';

describe('AzFrontDoor — child resources and options (DRK-2602)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  let spy: ReturnType<typeof captureResourceParents> | undefined;
  afterEach(() => spy?.restore());

  function load<T>(path: string, member: string) {
    return withStack('dev', (p) => {
      spy = captureResourceParents();
      return { pulumi: p, Component: require(path)[member] as T };
    });
  }

  async function deploy(name: string, endpoint: object = {}) {
    const { pulumi, Component, captured } = load<any>('../../src/vnet', 'AzFrontDoor');
    const component = new Component(name, {
      rsGroup: { resourceGroupName: 'rg-web' },
      endpoint: { originHost: 'site1.z23.web.core.windows.net', ...endpoint },
    });
    const outputs = await new Promise<any>((done) => pulumi.output(component.getOutputs()).apply(done));
    await settle(pulumi, pulumi.output('settled'));
    const inputsOf = (type: string) => captured.filter((c) => c.type === CDN + type).map((c) => c.inputs);
    const rule = (ruleName: string) => inputsOf('Rule').find((r) => r.ruleName === ruleName);
    return { component, outputs, inputsOf, rule };
  }

  test('the component is drunk:azure:AzFrontDoor and parents every Front Door resource', async () => {
    const { component } = await deploy('web1', { domainNames: ['www.contoso.com'] });

    expect(spy!.captured.filter((c) => c.type === 'drunk:azure:AzFrontDoor').map((c) => c.res)).toEqual([component]);
    const children = spy!.captured.filter((c: RegisteredResource) => c.type.startsWith(CDN));
    expect(children.map((c) => c.type.slice(CDN.length)).sort()).toEqual([
      'AFDCustomDomain',
      'AFDEndpoint',
      'AFDOrigin',
      'AFDOriginGroup',
      'Profile',
      'Route',
      'Rule',
      'Rule',
      'RuleSet',
    ]);
    children.forEach((c) => expect(c.parent).toBe(component));
  });

  test('names: rule set letters and digits only, custom domain dots to dashes; profile output; load balancing', async () => {
    const { inputsOf, outputs } = await deploy('web-site.1', { domainNames: ['www.contoso.com'] });

    expect(inputsOf('RuleSet').map((r) => r.ruleSetName)).toEqual(['website1Rules']);
    expect(inputsOf('AFDCustomDomain').map((d) => d.customDomainName)).toEqual(['www-contoso-com']);
    expect(outputs.profile).toEqual({ resourceName: 'web-site.1-pfl', id: 'web-site.1-pfl_id' });
    expect(inputsOf('AFDOriginGroup')[0].loadBalancingSettings).toEqual({
      sampleSize: 4,
      successfulSamplesRequired: 3,
    });
  });

  test('every rule carries its full condition and action set', async () => {
    const { rule } = await deploy('web1', {
      securityResponseHeaders: { 'X-Frame-Options': 'DENY' },
      cors: ['https://a.io'],
    });

    expect(rule('enforceHttps')!.conditions).toEqual([
      {
        name: 'RequestScheme',
        parameters: {
          typeName: 'DeliveryRuleRequestSchemeConditionParameters',
          operator: 'Equal',
          negateCondition: false,
          matchValues: ['HTTP'],
        },
      },
    ]);
    expect(rule('indexCache')!.conditions[0].parameters.negateCondition).toBe(false);
    expect(rule('indexCache')!.actions[0].parameters.cacheConfiguration).toEqual({
      cacheBehavior: 'OverrideAlways',
      cacheDuration: '08:00:00',
      queryStringCachingBehavior: 'IgnoreQueryString',
      isCompressionEnabled: 'Enabled',
    });
    expect(rule('defaultResponseHeaders')!.conditions).toEqual([
      {
        name: 'UrlPath',
        parameters: {
          typeName: 'DeliveryRuleUrlPathMatchConditionParameters',
          operator: 'Any',
          negateCondition: false,
          matchValues: [],
          transforms: [],
        },
      },
    ]);
    expect(rule('allowsCors1')!.conditions).toEqual([
      {
        name: 'RequestHeader',
        parameters: {
          typeName: 'DeliveryRuleRequestHeaderConditionParameters',
          selector: 'Origin',
          operator: 'Contains',
          negateCondition: false,
          matchValues: ['https://a.io'],
          transforms: [],
        },
      },
    ]);
  });

  test('StorageAccount builds its Front Door after the account and static website, and deletes it with the account', async () => {
    const { pulumi, Component } = load<any>('../../src/storage', 'StorageAccount');
    const sa = new Component('sa1', {
      rsGroup: { resourceGroupName: 'rg' },
      policies: { staticWebsite: { enabled: true, endpoint: { originHost: 'sa1.z23.web.core.windows.net' } } },
    });
    await settle(pulumi, sa.id);

    const of = (type: string) => spy!.captured.filter((c: RegisteredResource) => c.type === type);
    const [afd] = of('drunk:azure:AzFrontDoor');
    const [account] = of('azure-native:storage:StorageAccount');
    const [staticWeb] = of('azure-native:storage:StorageAccountStaticWebsite');
    expect(afd.name).toBe('sa1-afd');
    expect(afd.parent).toBe(sa);
    expect(afd.opts.dependsOn).toEqual([account.res, staticWeb.res]);
    expect(afd.opts.deletedWith).toBe(account.res);
  });
});
