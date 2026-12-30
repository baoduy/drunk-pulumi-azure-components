import * as cdn from '@pulumi/azure-native/cdn';
import * as inputs from '@pulumi/azure-native/types/input';
import * as pulumi from '@pulumi/pulumi';
import { BaseArgs, BaseResourceComponent } from '../base';
import * as types from '../types';

type ProfileResourceType = { resourceName: pulumi.Input<string> };
type RuleArgs = Pick<cdn.RuleArgs, 'ruleName' | 'order' | 'conditions' | 'actions'>;

export interface AzFrontDoorArgs extends BaseArgs, types.WithResourceGroupInputs {
  /** A Front Door Standard/Premium profile to add the endpoint to. If not provided a new profile is created. */
  existingProfile?: ProfileResourceType;
  /** Defaults to `Standard_AzureFrontDoor`. */
  sku?: pulumi.Input<cdn.SkuName | string>;
  /** The endpoint of the Front Door profile */
  endpoint: {
    /** The original endpoint of storage account */
    originHost: pulumi.Input<string>;
    cors?: string[];
    /** Custom domains, each with a Front Door managed certificate. Create the DNS records from `customDomains`. */
    domainNames?: string[];
    securityResponseHeaders?: Record<string, string>;
  };
}

/** DNS records the caller creates for a custom domain: TXT `_dnsauth.<hostName>` = `validationToken`, CNAME `hostName` → `cnameTarget`. */
export type AzFrontDoorCustomDomain = {
  hostName: pulumi.Output<string>;
  validationToken: pulumi.Output<string>;
  cnameTarget: pulumi.Output<string>;
};

const COMPRESSED_CONTENT_TYPES = [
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

/**
 * Azure Front Door Standard/Premium for a static origin: profile, endpoint, origin group, origin, route and rule set
 * (HTTPS redirect, 8-hour `index.html` cache, security response headers, CORS), plus custom domains with managed
 * certificates. The replacement for the classic `AzCdn`.
 */
export class AzFrontDoor extends BaseResourceComponent<AzFrontDoorArgs> {
  public profile?: pulumi.Output<{ resourceName: string; id: string }>;
  public readonly endpoint: pulumi.Output<{ resourceName: string; id: string; hostName: string }>;
  public readonly customDomains: AzFrontDoorCustomDomain[];
  public readonly rsGroup: pulumi.Output<types.ResourceGroupType>;

  constructor(name: string, args: AzFrontDoorArgs, opts?: pulumi.ComponentResourceOptions) {
    super('AzFrontDoor', name, args, opts);

    const profileName = this.createProfile();
    const childArgs = { resourceGroupName: args.rsGroup.resourceGroupName, profileName };

    const endpoint = new cdn.AFDEndpoint(
      `${name}-endpoint`,
      { ...childArgs, location: 'global', enabledState: 'Enabled' },
      { ...opts, parent: this },
    );

    const originGroup = new cdn.AFDOriginGroup(
      `${name}-origins`,
      // A single origin needs no health probe.
      { ...childArgs, loadBalancingSettings: { sampleSize: 4, successfulSamplesRequired: 3 } },
      { parent: this },
    );

    const origin = new cdn.AFDOrigin(
      `${name}-origin`,
      {
        ...childArgs,
        originGroupName: originGroup.name,
        hostName: args.endpoint.originHost,
        originHostHeader: args.endpoint.originHost,
        httpsPort: 443,
        enforceCertificateNameCheck: true,
      },
      { parent: this },
    );

    const ruleSet = this.createRuleSet(childArgs);
    const domains = this.createCustomDomains(childArgs);

    new cdn.Route(
      `${name}-route`,
      {
        ...childArgs,
        endpointName: endpoint.name,
        originGroup: { id: originGroup.id },
        ruleSets: [{ id: ruleSet.id }],
        customDomains: domains.map((d) => ({ id: d.id })),
        patternsToMatch: ['/*'],
        supportedProtocols: ['Http', 'Https'],
        forwardingProtocol: 'HttpsOnly',
        linkToDefaultDomain: 'Enabled',
        cacheConfiguration: {
          queryStringCachingBehavior: 'IgnoreQueryString',
          compressionSettings: { isCompressionEnabled: true, contentTypesToCompress: COMPRESSED_CONTENT_TYPES },
        },
      },
      // Azure rejects a route whose origin group has no origin yet.
      { dependsOn: [origin], parent: this },
    );

    this.endpoint = pulumi.output({ resourceName: endpoint.name, id: endpoint.id, hostName: endpoint.hostName });
    this.customDomains = domains.map((d) => ({
      hostName: d.hostName,
      validationToken: d.validationProperties.validationToken,
      cnameTarget: endpoint.hostName,
    }));
    this.rsGroup = pulumi.output({
      resourceGroupName: args.rsGroup.resourceGroupName,
      location: args.rsGroup.location,
    });

    this.registerOutputs();
  }

  public getOutputs() {
    return {
      profile: this.profile,
      endpoint: this.endpoint,
      customDomains: this.customDomains,
      rsGroup: this.rsGroup,
    };
  }

  private createProfile(): pulumi.Input<string> {
    const { existingProfile, rsGroup, sku } = this.args;
    if (existingProfile) return existingProfile.resourceName;

    const profile = new cdn.Profile(
      `${this.name}-pfl`,
      {
        resourceGroupName: rsGroup.resourceGroupName,
        location: 'global',
        sku: { name: sku ?? cdn.SkuName.Standard_AzureFrontDoor },
      },
      { parent: this },
    );

    this.profile = pulumi.output({ resourceName: profile.name, id: profile.id });
    return profile.name;
  }

  private createCustomDomains(childArgs: {
    resourceGroupName: pulumi.Input<string>;
    profileName: pulumi.Input<string>;
  }) {
    return (this.args.endpoint.domainNames ?? []).map(
      (d) =>
        new cdn.AFDCustomDomain(
          `${this.name}-${d}`,
          {
            ...childArgs,
            customDomainName: d.replace(/\./g, '-'),
            hostName: d,
            tlsSettings: { certificateType: 'ManagedCertificate', minimumTlsVersion: 'TLS12' },
          },
          { parent: this },
        ),
    );
  }

  private createRuleSet(childArgs: { resourceGroupName: pulumi.Input<string>; profileName: pulumi.Input<string> }) {
    const ruleSet = new cdn.RuleSet(
      `${this.name}-rules`,
      // AFD names allow letters and digits only.
      { ...childArgs, ruleSetName: `${this.name.replace(/[^A-Za-z0-9]/g, '')}Rules` },
      { parent: this },
    );

    const { cors, securityResponseHeaders } = this.args.endpoint;
    const rules: RuleArgs[] = [getEnforceHttpsRule(), getIndexFileCacheRule()];
    // Azure rejects a rule with no actions, so an empty header map adds no rule.
    if (securityResponseHeaders && Object.keys(securityResponseHeaders).length > 0)
      rules.push(getResponseHeadersRule(securityResponseHeaders));
    if (cors) rules.push(...getCorsRules(cors));

    rules.forEach(
      (r, i) =>
        new cdn.Rule(
          `${this.name}-${r.ruleName}`,
          { ...childArgs, ...r, ruleSetName: ruleSet.name, order: i + 1 },
          { parent: this },
        ),
    );

    return ruleSet;
  }
}

const getEnforceHttpsRule = (): RuleArgs => ({
  ruleName: 'enforceHttps',
  conditions: [
    {
      name: 'RequestScheme',
      parameters: {
        typeName: 'DeliveryRuleRequestSchemeConditionParameters',
        operator: 'Equal',
        negateCondition: false,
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
});

const getIndexFileCacheRule = (): RuleArgs => ({
  ruleName: 'indexCache',
  conditions: [
    {
      name: 'UrlFileName',
      parameters: {
        typeName: 'DeliveryRuleUrlFilenameConditionParameters',
        operator: 'Contains',
        negateCondition: false,
        matchValues: ['index.html'],
        transforms: ['Lowercase'],
      },
    },
  ],
  actions: [
    {
      // AFD does not accept `CacheExpiration`; the override replaces the route's cache settings for this file,
      // so it repeats the route's query-string and compression behaviour.
      name: 'RouteConfigurationOverride',
      parameters: {
        typeName: 'DeliveryRuleRouteConfigurationOverrideActionParameters',
        cacheConfiguration: {
          cacheBehavior: 'OverrideAlways',
          cacheDuration: '08:00:00',
          queryStringCachingBehavior: 'IgnoreQueryString',
          isCompressionEnabled: 'Enabled',
        },
      },
    },
  ],
});

const getResponseHeadersRule = (headers: Record<string, string>): RuleArgs => ({
  ruleName: 'defaultResponseHeaders',
  conditions: [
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
  ],
  actions: Object.entries(headers).map(([headerName, value]): inputs.cdn.DeliveryRuleResponseHeaderActionArgs => ({
    name: 'ModifyResponseHeader',
    parameters: { typeName: 'DeliveryRuleHeaderActionParameters', headerAction: 'Overwrite', headerName, value },
  })),
});

const getCorsRules = (cors: string[]): RuleArgs[] =>
  cors.map((origin, i) => ({
    ruleName: `allowsCors${i + 1}`,
    conditions: [
      {
        name: 'RequestHeader',
        parameters: {
          typeName: 'DeliveryRuleRequestHeaderConditionParameters',
          selector: 'Origin',
          operator: 'Contains',
          negateCondition: false,
          matchValues: [origin],
          transforms: [],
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
  }));
