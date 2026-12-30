import { withStack, settle, quietStackHooks, dropExitListenerHooks, Captured } from '../testUtils/pulumiMocks';
import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';

/**
 * DRK-2602 — Azure Front Door Standard/Premium component (`AzFrontDoor`), the replacement for the classic `AzCdn`.
 * Scope: DRK-2602 `## Design decisions` 1–6 (drunkcoding, 2026-12-29), brief DRK-2788 §3, §6 rules R1–R7,
 * §6a input domain D1–D7 and §7 scenarios F1–F10.
 *
 * Resource tokens, property names and enum values are those of `@pulumi/azure-native` 3.32.2 (`cdn` module):
 * `AFDEndpoint`, `AFDOriginGroup`, `AFDOrigin`, `Route`, `RuleSet`, `Rule`, `AFDCustomDomain`.
 * The `index.html` cache uses `RouteConfigurationOverride` (brief §9 Q1 default): AFD rejects `CacheExpiration`.
 */

const PROFILE = 'azure-native:cdn:Profile';
const AFD_ENDPOINT = 'azure-native:cdn:AFDEndpoint';
const ORIGIN_GROUP = 'azure-native:cdn:AFDOriginGroup';
const ORIGIN = 'azure-native:cdn:AFDOrigin';
const ROUTE = 'azure-native:cdn:Route';
const RULE_SET = 'azure-native:cdn:RuleSet';
const RULE = 'azure-native:cdn:Rule';
const CUSTOM_DOMAIN = 'azure-native:cdn:AFDCustomDomain';
// `CdnHttpsEnable` is a Pulumi dynamic provider; every dynamic resource registers under this token.
const DYNAMIC = 'pulumi-nodejs:dynamic:Resource';

const ORIGIN_HOST = 'site1.z23.web.core.windows.net';
const ENDPOINT_HOST = 'web1-abc123.z01.azurefd.net';
const rsGroup = { resourceGroupName: 'rg-web', location: 'southeastasia' };
const vaultInfo = {
  resourceName: 'kv1',
  resourceGroupName: 'rg-vault',
  id: 'kv1_id',
  groupRoles: { readOnly: { objectId: 'grp-read' }, contributor: { objectId: 'grp-contrib' } },
};

const COMPRESSED_TYPES = [
  'text/plain',
  'text/html',
  'text/xml',
  'text/css',
  'application/xml',
  'application/xhtml+xml',
  'application/rss+xml',
  'application/javascript',
  'application/x-javascript',
];

const ENFORCE_HTTPS = {
  ruleName: 'enforceHttps',
  order: 1,
  conditions: [
    {
      name: 'RequestScheme',
      parameters: {
        typeName: 'DeliveryRuleRequestSchemeConditionParameters',
        operator: 'Equal',
        matchValues: ['HTTP'],
      },
    },
  ],
  actions: [
    {
      name: 'UrlRedirect',
      parameters: {
        typeName: 'DeliveryRuleUrlRedirectActionParameters',
        redirectType: 'Found',
        destinationProtocol: 'Https',
      },
    },
  ],
};

const INDEX_CACHE = {
  ruleName: 'indexCache',
  order: 2,
  conditions: [
    {
      name: 'UrlFileName',
      parameters: {
        typeName: 'DeliveryRuleUrlFilenameConditionParameters',
        operator: 'Contains',
        matchValues: ['index.html'],
        transforms: ['Lowercase'],
      },
    },
  ],
  actions: [
    {
      name: 'RouteConfigurationOverride',
      parameters: {
        typeName: 'DeliveryRuleRouteConfigurationOverrideActionParameters',
        cacheConfiguration: { cacheBehavior: 'OverrideAlways', cacheDuration: '08:00:00' },
      },
    },
  ],
};

const corsRule = (ruleName: string, order: number, origin: string) => ({
  ruleName,
  order,
  conditions: [
    {
      name: 'RequestHeader',
      parameters: {
        typeName: 'DeliveryRuleRequestHeaderConditionParameters',
        selector: 'Origin',
        operator: 'Contains',
        matchValues: [origin],
      },
    },
  ],
  actions: [
    {
      name: 'ModifyResponseHeader',
      parameters: {
        typeName: 'DeliveryRuleHeaderActionParameters',
        headerAction: 'Overwrite',
        headerName: 'Access-Control-Allow-Origin',
        value: origin,
      },
    },
  ],
});

// Output-only state Azure would return; the mock echoes inputs, so these are filled in here.
const state = (args: { type: string; inputs: any }) => ({
  ...(args.type === AFD_ENDPOINT ? { hostName: ENDPOINT_HOST } : {}),
  ...(args.type === CUSTOM_DOMAIN
    ? { validationProperties: { validationToken: `tok-${args.inputs.hostName}`, expirationDate: '2027-01-06' } }
    : {}),
});

const resolve = <T>(pulumi: typeof import('@pulumi/pulumi'), value: T) =>
  new Promise<any>((done) => pulumi.output(value).apply(done));

describe('AzFrontDoor (DRK-2602)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  let spy: ReturnType<typeof captureResourceParents> | undefined;
  afterEach(() => spy?.restore());

  /** Deploys `AzFrontDoor('web1', { rsGroup, endpoint: { originHost, ...endpoint }, ...args })` through the `vnet` barrel. */
  async function deploy(endpoint: object = {}, args: object = {}) {
    const { pulumi, AzFrontDoor, captured } = withStack(
      'dev',
      (p) => {
        spy = captureResourceParents();
        return { pulumi: p, AzFrontDoor: require('../../src/vnet').AzFrontDoor };
      },
      state,
    );
    const component = new AzFrontDoor('web1', { rsGroup, endpoint: { originHost: ORIGIN_HOST, ...endpoint }, ...args });
    const outputs = await resolve(pulumi, component.getOutputs());
    await settle(pulumi, pulumi.output('settled'));

    const byType = (type: string) => captured.filter((c: Captured) => c.type === type);
    const one = (type: string) => {
      expect(byType(type)).toHaveLength(1);
      return byType(type)[0];
    };
    const registered = (type: string) => spy!.captured.filter((c: RegisteredResource) => c.type === type);
    const rules = () => byType(RULE).sort((a, b) => a.inputs.order - b.inputs.order);
    return { pulumi, component, outputs, captured, byType, one, registered, rules };
  }

  describe('F1/F2 — profile SKU (R1, D1)', () => {
    test.each([
      ['F1 no sku → Standard_AzureFrontDoor', {}, 'Standard_AzureFrontDoor'],
      ['F2 sku Premium_AzureFrontDoor passes through', { sku: 'Premium_AzureFrontDoor' }, 'Premium_AzureFrontDoor'],
    ])('%s, location global, no identity', async (_label, args, expectedSku) => {
      const { one, outputs } = await deploy({}, args);

      const profile = one(PROFILE);
      expect(profile.inputs.sku).toEqual({ name: expectedSku });
      expect(profile.inputs.location).toBe('global');
      expect(profile.inputs.resourceGroupName).toBe('rg-web');
      expect(profile.inputs.identity).toBeUndefined();
      expect(outputs.profile).toBeDefined();
    });

    test('F1 every child of a new profile is created in it and its resource group (R2 presence)', async () => {
      const { one, byType } = await deploy();

      const profileName = one(PROFILE).name;
      const children = [AFD_ENDPOINT, ORIGIN_GROUP, ORIGIN, ROUTE, RULE_SET, RULE].flatMap(byType);
      expect(children.length).toBeGreaterThanOrEqual(6);
      children.forEach((c) => {
        expect(c.inputs.profileName).toBe(profileName);
        expect(c.inputs.resourceGroupName).toBe('rg-web');
      });
    });
  });

  test('F3 existingProfile creates no profile; every child uses its resourceName (R2, D2)', async () => {
    const { byType, outputs } = await deploy({}, { existingProfile: { resourceName: 'afd-shared' } });

    expect(byType(PROFILE)).toEqual([]);
    expect(outputs.profile).toBeUndefined();
    const children = [AFD_ENDPOINT, ORIGIN_GROUP, ORIGIN, ROUTE, RULE_SET, RULE].flatMap(byType);
    expect(children.length).toBeGreaterThanOrEqual(6);
    children.forEach((c) => expect(c.inputs.profileName).toBe('afd-shared'));
  });

  test('F4 one enabled global endpoint; one origin group without health probe; one HTTPS origin on originHost', async () => {
    const { one } = await deploy();

    const endpoint = one(AFD_ENDPOINT);
    expect(endpoint.inputs.location).toBe('global');
    expect(endpoint.inputs.enabledState).toBe('Enabled');

    const group = one(ORIGIN_GROUP);
    expect(group.inputs.loadBalancingSettings).toBeDefined();
    expect(group.inputs.healthProbeSettings).toBeUndefined();

    const origin = one(ORIGIN);
    expect(origin.inputs.originGroupName).toBe(group.name);
    expect(origin.inputs.hostName).toBe(ORIGIN_HOST);
    expect(origin.inputs.originHostHeader).toBe(ORIGIN_HOST);
    expect(origin.inputs.httpsPort).toBe(443);
    expect(origin.inputs.enforceCertificateNameCheck).toBe(true);
  });

  test('F5 route: /*, Http + Https, HttpsOnly forwarding, default domain, IgnoreQueryString, compression, rule set, after the origin', async () => {
    const { one, registered } = await deploy();

    const route = one(ROUTE);
    expect(route.inputs.endpointName).toBe(one(AFD_ENDPOINT).name);
    expect(route.inputs.patternsToMatch).toEqual(['/*']);
    expect(route.inputs.supportedProtocols).toEqual(['Http', 'Https']);
    expect(route.inputs.forwardingProtocol).toBe('HttpsOnly');
    expect(route.inputs.linkToDefaultDomain).toBe('Enabled');
    expect(route.inputs.originGroup).toEqual({ id: `${one(ORIGIN_GROUP).name}_id` });
    expect(route.inputs.ruleSets).toEqual([{ id: `${one(RULE_SET).name}_id` }]);
    expect(route.inputs.cacheConfiguration).toMatchObject({
      queryStringCachingBehavior: 'IgnoreQueryString',
      compressionSettings: { isCompressionEnabled: true, contentTypesToCompress: COMPRESSED_TYPES },
    });

    const [routeReg] = registered(ROUTE);
    const [originReg] = registered(ORIGIN);
    expect(([] as unknown[]).concat(routeReg.opts.dependsOn ?? [])).toContain(originReg.res);
  });

  describe('F6 — default rules are enforceHttps and indexCache only (R3, D3, D4)', () => {
    test.each([
      ['no securityResponseHeaders, no cors', {}],
      ['securityResponseHeaders {} and cors []', { securityResponseHeaders: {}, cors: [] }],
    ])('%s', async (_label, endpoint) => {
      const { rules, one } = await deploy(endpoint);

      const ruleSetName = one(RULE_SET).name;
      const all = rules();
      expect(all.map((r) => [r.inputs.ruleName, r.inputs.order])).toEqual([
        ['enforceHttps', 1],
        ['indexCache', 2],
      ]);
      all.forEach((r) => expect(r.inputs.ruleSetName).toBe(ruleSetName));
      expect(all[0].inputs).toMatchObject(ENFORCE_HTTPS);
      expect(all[1].inputs).toMatchObject(INDEX_CACHE);
    });
  });

  test('F7 securityResponseHeaders → one defaultResponseHeaders rule, one Overwrite action per key (R4, D3)', async () => {
    const { rules } = await deploy({
      securityResponseHeaders: { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff' },
    });

    const all = rules();
    expect(all.map((r) => [r.inputs.ruleName, r.inputs.order])).toEqual([
      ['enforceHttps', 1],
      ['indexCache', 2],
      ['defaultResponseHeaders', 3],
    ]);
    expect(all[2].inputs.actions).toEqual([
      {
        name: 'ModifyResponseHeader',
        parameters: {
          typeName: 'DeliveryRuleHeaderActionParameters',
          headerAction: 'Overwrite',
          headerName: 'X-Frame-Options',
          value: 'DENY',
        },
      },
      {
        name: 'ModifyResponseHeader',
        parameters: {
          typeName: 'DeliveryRuleHeaderActionParameters',
          headerAction: 'Overwrite',
          headerName: 'X-Content-Type-Options',
          value: 'nosniff',
        },
      },
    ]);
  });

  describe('F8 — CORS rules, one per origin in input order, orders 1..n (R5, R6, D4, D5, D7)', () => {
    test('headers + 2 origins → orders 1–5', async () => {
      const { rules } = await deploy({
        securityResponseHeaders: { 'X-Frame-Options': 'DENY' },
        cors: ['https://app.contoso.com', 'https://admin.contoso.com'],
      });

      const all = rules();
      expect(all.map((r) => [r.inputs.ruleName, r.inputs.order])).toEqual([
        ['enforceHttps', 1],
        ['indexCache', 2],
        ['defaultResponseHeaders', 3],
        ['allowsCors1', 4],
        ['allowsCors2', 5],
      ]);
      expect(all[3].inputs).toMatchObject(corsRule('allowsCors1', 4, 'https://app.contoso.com'));
      expect(all[4].inputs).toMatchObject(corsRule('allowsCors2', 5, 'https://admin.contoso.com'));
      // D7: AFD accepts only letters and digits in a rule name, whatever the input looks like.
      all.forEach((r) => expect(r.inputs.ruleName).toMatch(/^[A-Za-z0-9]+$/));
    });

    test('2 origins without headers → orders 1–4, no gap', async () => {
      const { rules } = await deploy({ cors: ['https://app.contoso.com', 'https://admin.contoso.com'] });

      expect(rules().map((r) => [r.inputs.ruleName, r.inputs.order])).toEqual([
        ['enforceHttps', 1],
        ['indexCache', 2],
        ['allowsCors1', 3],
        ['allowsCors2', 4],
      ]);
    });
  });

  test('F9 custom domains: managed cert TLS 1.2, on the route, validation outputs, no CdnHttpsEnable, no vault role (D6)', async () => {
    const { byType, one, captured, outputs } = await deploy(
      { domainNames: ['www.contoso.com', 'static.contoso.com'] },
      { vaultInfo },
    );

    const domains = byType(CUSTOM_DOMAIN);
    expect(domains.map((d) => d.inputs.hostName)).toEqual(['www.contoso.com', 'static.contoso.com']);
    domains.forEach((d) => {
      expect(d.inputs.tlsSettings).toEqual({ certificateType: 'ManagedCertificate', minimumTlsVersion: 'TLS12' });
      expect(d.inputs.profileName).toBe(one(PROFILE).name);
      expect(d.inputs.resourceGroupName).toBe('rg-web');
    });
    expect(one(ROUTE).inputs.customDomains).toEqual(domains.map((d) => ({ id: `${d.name}_id` })));

    expect(outputs.endpoint.hostName).toBe(ENDPOINT_HOST);
    expect(outputs.endpoint.resourceName).toEqual(expect.any(String));
    expect(outputs.endpoint.id).toEqual(expect.any(String));
    expect(outputs.customDomains).toEqual([
      { hostName: 'www.contoso.com', validationToken: 'tok-www.contoso.com', cnameTarget: ENDPOINT_HOST },
      { hostName: 'static.contoso.com', validationToken: 'tok-static.contoso.com', cnameTarget: ENDPOINT_HOST },
    ]);
    expect(outputs.rsGroup).toMatchObject({ resourceGroupName: 'rg-web' });

    expect(byType(DYNAMIC)).toEqual([]);
    expect(captured.filter((c) => c.type.startsWith('azuread:'))).toEqual([]);
  });

  describe('F10 — no domains → no custom domain, route has none (R7, D6)', () => {
    test.each([
      ['domainNames unset', {}],
      ['domainNames []', { domainNames: [] }],
    ])('%s', async (_label, endpoint) => {
      const { byType, one, outputs } = await deploy(endpoint);

      expect(byType(CUSTOM_DOMAIN)).toEqual([]);
      expect(one(ROUTE).inputs.customDomains ?? []).toEqual([]);
      expect(outputs.customDomains).toEqual([]);
    });
  });
});
