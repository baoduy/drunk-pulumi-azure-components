import { withStack, settle, registrationOf, quietStackHooks, dropExitListenerHooks } from '../testUtils/pulumiMocks';

// AppContainerEnv creates the environment's sub-resources from its props, and resolves names to Azure ids:
// a custom domain's `certificateName` and a route target's `containerApp` key.

const T = (name: string) => `azure-native:app:${name}`;
const ENV_ID = 'cae_id';

async function buildEnv(props: any) {
  const { pulumi, AppContainerEnv, captured } = withStack(
    'dev',
    (p) => {
      const mod: typeof import('../../src/app/AppContainerEnv') = require('../../src/app/AppContainerEnv');
      return { pulumi: p, AppContainerEnv: mod.AppContainerEnv };
    },
    // Azure names differ from the Pulumi keys (autonaming), so key → name resolution is observable.
    ({ type, name }) => (type === T('ContainerApp') ? { name: `${name}-x1` } : {}),
  );
  const env = new AppContainerEnv('cae', { rsGroup: { resourceGroupName: 'rg', location: 'eastus' }, ...props });
  await settle(pulumi, env.id);
  return captured;
}

const app = (extra: any = {}) => ({ template: { containers: [{ image: 'nginx' }] }, ...extra });

describe('AppContainerEnv sub-resources', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test('an env with none of the new props creates only the environment, maintenance and apps', async () => {
    const captured = await buildEnv({ containerApps: { api: app() } });

    expect(new Set(captured.map((c) => c.type))).toEqual(
      new Set([
        'drunk:azure:AppContainerEnv',
        T('ManagedEnvironment'),
        T('MaintenanceConfiguration'),
        'drunk:azure:AppContainer',
        T('ContainerApp'),
      ]),
    );
  });

  test('the environment is private by default and gets no app, certificate or Dapr props', async () => {
    const captured = await buildEnv({
      vnetConfiguration: { infrastructureSubnet: { id: 'subnet_id' } },
      certificates: { wildcard: { value: 'pfx', password: 'pw' } },
      daprComponents: { pubsub: { componentType: 'pubsub.azure.servicebus', secrets: [{ name: 's', value: 'v' }] } },
      containerApps: { api: app() },
    });

    const env = registrationOf(captured, T('ManagedEnvironment'), 'cae');
    expect(env.publicNetworkAccess).toBe('Disabled');
    expect(env.vnetConfiguration.internal).toBe(true);
    for (const key of ['certificates', 'daprComponents', 'containerApps', 'vaultInfo']) expect(env).not.toHaveProperty(key);
  });

  test('explicit public access and an external VNet are kept', async () => {
    const captured = await buildEnv({
      publicNetworkAccess: 'Enabled',
      vnetConfiguration: { infrastructureSubnet: { id: 'subnet_id' }, internal: false },
    });

    const env = registrationOf(captured, T('ManagedEnvironment'), 'cae');
    expect(env.publicNetworkAccess).toBe('Enabled');
    expect(env.vnetConfiguration.internal).toBe(false);
  });

  test('a custom domain certificateName resolves to the environment certificate id; a raw id passes through', async () => {
    const captured = await buildEnv({
      certificates: { wildcard: { value: 'pfx', password: 'pw' } },
      containerApps: {
        api: app({
          configuration: {
            ingress: {
              customDomains: [
                { name: 'api.example.com', certificateName: 'wildcard' },
                { name: 'raw.example.com', certificateId: 'some/cert/id', bindingType: 'Disabled' },
              ],
            },
          },
        }),
      },
    });

    const [byName, raw] = registrationOf(captured, T('ContainerApp'), 'api').configuration.ingress.customDomains;
    expect(byName).toEqual({
      name: 'api.example.com',
      certificateId: `${ENV_ID}/certificates/wildcard`,
      bindingType: 'SniEnabled',
    });
    expect(raw).toEqual({ name: 'raw.example.com', certificateId: 'some/cert/id', bindingType: 'Disabled' });
    expect(registrationOf(captured, T('Certificate'), 'cae-wildcard').certificateName).toBe('wildcard');
  });

  test('a route target key resolves to the app Azure name; an unknown target is kept as written', async () => {
    const captured = await buildEnv({
      certificates: { wildcard: { value: 'pfx' } },
      containerApps: { api: app() },
      httpRoutes: {
        edge: {
          customDomains: [{ name: 'www.example.com', certificateName: 'wildcard' }],
          rules: [{ targets: [{ containerApp: 'api' }, { containerApp: 'external-app' }] }],
        },
      },
    });

    const route = registrationOf(captured, T('HttpRouteConfig'), 'cae-edge');
    expect(route.httpRouteName).toBe('edge');
    expect(route.properties.rules[0].targets).toEqual([{ containerApp: 'api-x1' }, { containerApp: 'external-app' }]);
    expect(route.properties.customDomains[0].certificateId).toBe(`${ENV_ID}/certificates/wildcard`);
  });

  test.each([
    ['the default user-assigned identity', { defaultUAssignedId: { id: 'uaid_id' } }, undefined, 'uaid_id'],
    ['System when only the resource identity is on', { enableResourceIdentity: true }, undefined, 'System'],
    ['an explicit identity over the default', { defaultUAssignedId: { id: 'uaid_id' } }, 'explicit_id', 'explicit_id'],
  ])('a Key Vault certificate reads with %s', async (_label, identityProps, identity, expected) => {
    const captured = await buildEnv({
      ...identityProps,
      certificates: { kv: { certificateKeyVaultProperties: { keyVaultUrl: 'https://kv/secrets/c', identity } } },
    });

    expect(registrationOf(captured, T('Certificate'), 'cae-kv').properties.certificateKeyVaultProperties.identity).toBe(
      expected,
    );
  });

  test('Dapr resiliency becomes its own policy, not a component input; subscriptions and app auth are created', async () => {
    const captured = await buildEnv({
      daprComponents: {
        pubsub: {
          componentType: 'pubsub.redis',
          version: 'v1',
          resiliency: { outboundPolicy: { timeoutPolicy: { responseTimeoutInSeconds: 5 } } },
        },
      },
      daprSubscriptions: { orders: { pubsubName: 'pubsub', topic: 'orders', routes: { default: '/orders' } } },
      containerApps: { api: app({ authConfig: { platform: { enabled: true } } }) },
    });

    const component = registrationOf(captured, T('DaprComponent'), 'cae-pubsub');
    expect(component.componentName).toBe('pubsub');
    expect(component.resiliency).toBeUndefined();
    expect(registrationOf(captured, T('DaprComponentResiliencyPolicy'), 'cae-pubsub')).toMatchObject({
      componentName: 'pubsub',
      name: 'default',
    });
    expect(registrationOf(captured, T('DaprSubscription'), 'cae-orders')).toMatchObject({
      name: 'orders',
      topic: 'orders',
    });
    expect(registrationOf(captured, T('ContainerAppsAuthConfig'), 'api-auth')).toMatchObject({
      authConfigName: 'current',
      containerAppName: 'api-x1',
    });
  });

  test('a service bind javaComponentName resolves to the environment Java component id', async () => {
    const captured = await buildEnv({
      javaComponents: { eureka: { properties: { componentType: 'SpringCloudEureka' } } },
      containerApps: {
        api: app({
          template: {
            containers: [{ image: 'nginx' }],
            serviceBinds: [
              { name: 'eureka', javaComponentName: 'eureka' },
              { name: 'raw', serviceId: 'raw/id' },
            ],
          },
        }),
      },
    });

    expect(registrationOf(captured, T('ContainerApp'), 'api').template.serviceBinds).toEqual([
      { name: 'eureka', serviceId: `${ENV_ID}/javaComponents/eureka` },
      { name: 'raw', serviceId: 'raw/id' },
    ]);
    expect(registrationOf(captured, T('JavaComponent'), 'cae-eureka').name).toBe('eureka');
  });

  test('referenced resources come before the apps; managed certificates come after apps and routes', async () => {
    const captured = await buildEnv({
      storages: { uploads: { azureFile: { accountName: 'sa', shareName: 'uploads', accessMode: 'ReadWrite' } } },
      certificates: { wildcard: { value: 'pfx' } },
      javaComponents: { eureka: { properties: { componentType: 'SpringCloudEureka' } } },
      dotNetComponents: { aspire: { componentType: 'AspireDashboard' } },
      managedCertificates: { www: { subjectName: 'www.example.com', domainControlValidation: 'CNAME' } },
      containerApps: { api: app({ resiliency: { timeoutPolicy: { responseTimeoutInSeconds: 10 } } }) },
      httpRoutes: { edge: { rules: [{ targets: [{ containerApp: 'api' }] }] } },
    });

    const at = (type: string) => captured.findIndex((c) => c.type === T(type));
    const app_ = at('ContainerApp');
    for (const before of ['ManagedEnvironmentsStorage', 'Certificate', 'JavaComponent', 'DotNetComponent'])
      expect(at(before)).toBeLessThan(app_);
    expect(at('ManagedCertificate')).toBeGreaterThan(Math.max(app_, at('HttpRouteConfig')));

    expect(registrationOf(captured, T('ManagedEnvironmentsStorage'), 'cae-uploads').storageName).toBe('uploads');
    expect(registrationOf(captured, T('DotNetComponent'), 'cae-aspire').name).toBe('aspire');
    expect(registrationOf(captured, T('ManagedCertificate'), 'cae-www').managedCertificateName).toBe('www');
    expect(registrationOf(captured, T('AppResiliency'), 'api-resiliency')).toMatchObject({
      name: 'default',
      appName: 'api-x1',
    });
  });
});
