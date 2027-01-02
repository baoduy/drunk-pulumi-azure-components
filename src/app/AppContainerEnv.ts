import * as app from '@pulumi/azure-native/app';
import * as pulumi from '@pulumi/pulumi';
import * as types from '../types';
import { AppContainer, AppContainerArgs, AppCustomDomainArgs, resolveCustomDomains } from './AppContainer';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { azureEnv } from '../helpers';
import * as enums from '@pulumi/azure-native/types/enums';
import * as inputs from '@pulumi/azure-native/types/input';
import { AppJob, AppJobArgs } from './AppJob';

export interface ScheduledEntryArgs {
  /**
   * Length of maintenance window range from 8 to 24 hours.
   */
  durationHours: pulumi.Input<number>;
  /**
   * Start hour after which managed environment maintenance can start from 0 to 23 hour.
   */
  startHourUtc: pulumi.Input<number>;
  /**
   * Day of the week when a managed environment can be patched.
   */
  weekDay: pulumi.Input<enums.app.WeekDay>;
}

type EnvChild<T, K extends keyof T> = Omit<T, K | 'environmentName' | 'resourceGroupName'>;

export type EnvCertificateArgs = Omit<inputs.app.CertificatePropertiesArgs, 'certificateKeyVaultProperties'> & {
  /** `identity` defaults to the environment's identity (`defaultUAssignedId`, else `System`). */
  certificateKeyVaultProperties?: { keyVaultUrl: pulumi.Input<string>; identity?: pulumi.Input<string> };
};

export type EnvDaprComponentArgs = EnvChild<app.DaprComponentArgs, 'componentName'> & {
  /** Inbound/outbound resiliency for this component (preview API). */
  resiliency?: EnvChild<app.DaprComponentResiliencyPolicyArgs, 'componentName' | 'name'>;
};

export type EnvHttpRouteArgs = {
  /** Domains served by this route; `certificateName` refers to an environment certificate. */
  customDomains?: AppCustomDomainArgs[];
  /** A target's `containerApp` may be a `containerApps` key: it resolves to that app's Azure name. */
  rules?: Array<Omit<inputs.app.HttpRouteRuleArgs, 'targets'> & { targets?: inputs.app.HttpRouteTargetArgs[] }>;
};

export type ContainerAppsArgs = Omit<AppContainerArgs, types.CommonProps | 'managedEnvironmentId'>;
export type ContainerJobsArgs = Omit<AppJobArgs, types.CommonProps | 'managedEnvironmentId'>;
/**
 * Azure Container Apps Managed Environment component providing isolated hosting
 * environment for container apps with networking, monitoring, and scaling features.
 */
export interface AppContainerEnvArgs
  extends
    CommonBaseArgs,
    Partial<
      Pick<
        app.ManagedEnvironmentArgs,
        | 'daprAIConnectionString'
        | 'daprAIInstrumentationKey'
        | 'customDomainConfiguration'
        | 'infrastructureResourceGroup'
        | 'peerAuthentication'
        | 'peerTrafficConfiguration'
        | 'workloadProfiles'
        | 'zoneRedundant'
        | 'publicNetworkAccess'
      >
    > {
  logs?: Omit<types.LogsInputs, 'storage'> & {
    enableOpenTelemetry?: boolean;
  };
  /** VNet configuration for internal networking */
  vnetConfiguration?: {
    /** Subnet resource info for infrastructure components */
    infrastructureSubnet: types.SubResourceInputs;
    /** Internal-only environment (no public IP). Default `true`. Outbound follows the subnet's route table / NAT gateway. */
    internal?: boolean;
    /** Platform-reserved CIDR (e.g., '10.0.0.0/23') - must not overlap with infrastructure subnet */
    platformReservedCidr?: pulumi.Input<string>;
    /** Platform-reserved DNS IP (must be within platformReservedCidr) */
    platformReservedDnsIP?: pulumi.Input<string>;
  };

  /** Dapr configuration */
  dapr?: {
    /** Application Insights connection string for Dapr telemetry */
    connectionString?: pulumi.Input<string>;
    /** Application Insights instrumentation key for Dapr telemetry */
    instrumentationKey?: pulumi.Input<string>;
  };

  /** Environment storages keyed by storage name; apps/jobs mount them via `volumes[].storageName`. */
  storages?: Record<string, pulumi.Input<inputs.app.ManagedEnvironmentStoragePropertiesArgs>>;
  /** Dapr components keyed by component name; `scopes` lists the Dapr app ids allowed to use each one. */
  daprComponents?: Record<string, EnvDaprComponentArgs>;
  /** Declarative Dapr pub/sub subscriptions keyed by name (preview API). */
  daprSubscriptions?: Record<string, EnvChild<app.DaprSubscriptionArgs, 'name'>>;
  /** Uploaded certificates (Key Vault reference or PFX value) keyed by name; apps use them via `certificateName`. */
  certificates?: Record<string, EnvCertificateArgs>;
  /**
   * Free managed certificates keyed by name. Azure issues one only for a hostname already on an app or route,
   * so these are created after both: add the domain there with `bindingType: 'Auto'` and no certificate.
   */
  managedCertificates?: Record<string, pulumi.Input<inputs.app.ManagedCertificatePropertiesArgs>>;
  /** Managed Java components (Eureka, Config Server, Gateway, ...) keyed by name. */
  javaComponents?: Record<string, EnvChild<app.JavaComponentArgs, 'name'>>;
  /** Managed .NET components (Aspire Dashboard) keyed by name (preview API). */
  dotNetComponents?: Record<string, EnvChild<app.DotNetComponentArgs, 'name'>>;
  /** Environment-level HTTP routing (path rules across apps) keyed by route name. Created after the apps. */
  httpRoutes?: Record<string, EnvHttpRouteArgs>;
  containerApps?: Record<string, ContainerAppsArgs>;
  containerJobs?: Record<string, ContainerJobsArgs>;
  maintenanceSchedules?: pulumi.Input<ScheduledEntryArgs>[];
}

export class AppContainerEnv extends BaseResourceComponent<AppContainerEnvArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;
  public readonly defaultDomain: pulumi.Output<string>;
  public readonly staticIp: pulumi.Output<string>;

  constructor(name: string, args: AppContainerEnvArgs, opts?: pulumi.ComponentResourceOptions) {
    super('AppContainerEnv', name, args, opts);

    const managedEnv = this.createManagedEnvironment();
    this.createMaintenance(managedEnv);
    // Apps and jobs reference these by name only, so they must exist before any revision deploys.
    const envResources = [
      ...this.createStorages(managedEnv),
      ...this.createDapr(managedEnv),
      ...this.createCertificates(managedEnv),
      ...this.createComponents(managedEnv),
    ];
    const apps = this.createApps(managedEnv, envResources);
    this.createJobs(managedEnv, envResources);
    const routes = this.createHttpRoutes(managedEnv, apps);
    this.createManagedCertificates(managedEnv, [...Object.values(apps), ...routes]);

    this.id = managedEnv.id;
    this.resourceName = managedEnv.name;
    this.defaultDomain = managedEnv.defaultDomain;
    this.staticIp = managedEnv.staticIp;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs & {
    defaultDomain: pulumi.Output<string>;
    staticIp: pulumi.Output<string>;
  } {
    return {
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      id: this.id,
      defaultDomain: this.defaultDomain,
      staticIp: this.staticIp,
    };
  }

  private createManagedEnvironment() {
    const {
      rsGroup,
      enableResourceIdentity,
      defaultUAssignedId,
      vnetConfiguration,
      dapr,
      logs,
      workloadProfiles,
      zoneRedundant,
      publicNetworkAccess,
      customDomainConfiguration,
      infrastructureResourceGroup,
      peerAuthentication,
      peerTrafficConfiguration,
    } = this.args;

    return new app.ManagedEnvironment(
      this.name,
      {
        // Listed, not spread: the args also carry apps, certificates and Dapr secrets that are not environment inputs.
        customDomainConfiguration,
        infrastructureResourceGroup,
        peerAuthentication,
        peerTrafficConfiguration,
        publicNetworkAccess: publicNetworkAccess ?? 'Disabled',
        ...rsGroup,

        workloadProfiles: workloadProfiles ?? [
          {
            name: 'Consumption',
            workloadProfileType: 'Consumption',
          },
        ],

        identity:
          enableResourceIdentity || defaultUAssignedId
            ? {
                type: identityType(enableResourceIdentity, Boolean(defaultUAssignedId)),
                userAssignedIdentities: defaultUAssignedId ? [defaultUAssignedId.id] : undefined,
              }
            : undefined,

        // VNet integration
        vnetConfiguration: vnetConfiguration
          ? {
              infrastructureSubnetId: vnetConfiguration.infrastructureSubnet.id,
              // Internal: no public IP, and no asymmetric return path when the subnet routes egress to a firewall.
              internal: vnetConfiguration.internal ?? true,
              platformReservedCidr: vnetConfiguration.platformReservedCidr,
              platformReservedDnsIP: vnetConfiguration.platformReservedDnsIP,
            }
          : undefined,

        // Dapr telemetry
        daprAIConnectionString: dapr?.connectionString ?? this.args.daprAIConnectionString,
        daprAIInstrumentationKey: dapr?.instrumentationKey ?? this.args.daprAIInstrumentationKey,
        zoneRedundant: zoneRedundant ?? (azureEnv.isPrd && !!vnetConfiguration),

        appLogsConfiguration: logs?.workspace
          ? {
              destination: 'log-analytics',
              logAnalyticsConfiguration: {
                customerId: logs.workspace.customerId,
              },
            }
          : { destination: 'azure-monitor' },
        openTelemetryConfiguration: logs?.enableOpenTelemetry
          ? {
              logsConfiguration: {
                destinations: ['appInsights'],
              },
            }
          : undefined,
        appInsightsConfiguration: logs?.appInsight ? { connectionString: logs.appInsight.connectionString } : undefined,
      },
      { ...this.opts, parent: this, deleteBeforeReplace: true },
    );
  }

  private createMaintenance(env: app.ManagedEnvironment) {
    const { rsGroup, maintenanceSchedules } = this.args;

    new app.MaintenanceConfiguration(
      `${this.name}-maintenance`,
      {
        configName: 'default',
        environmentName: env.name,
        resourceGroupName: rsGroup.resourceGroupName,
        scheduledEntries: maintenanceSchedules ?? [
          {
            weekDay: 'Sunday',
            durationHours: 8,
            startHourUtc: 0,
          },
        ],
      },
      { dependsOn: env, deletedWith: env, parent: this, deleteBeforeReplace: true },
    );
  }

  /** One child per record entry, named `<env>-<key>`, created after the environment and `dependsOn`. */
  private createChildren<T, R extends pulumi.Resource>(
    env: app.ManagedEnvironment,
    record: Record<string, T> | undefined,
    create: (key: string, value: T, name: string, opts: pulumi.CustomResourceOptions) => R,
    dependsOn: pulumi.Resource[] = [],
  ) {
    return Object.entries(record ?? {}).map(([key, value]) =>
      create(key, value, `${this.name}-${key}`, { dependsOn: [env, ...dependsOn], deletedWith: env, parent: this }),
    );
  }

  private createStorages(env: app.ManagedEnvironment) {
    const { rsGroup, storages } = this.args;
    return this.createChildren(
      env,
      storages,
      (storageName, properties, name, opts) =>
        new app.ManagedEnvironmentsStorage(
          name,
          { resourceGroupName: rsGroup.resourceGroupName, environmentName: env.name, storageName, properties },
          opts,
        ),
    );
  }

  private createDapr(env: app.ManagedEnvironment) {
    const { rsGroup, daprComponents, daprSubscriptions } = this.args;
    const resourceGroupName = rsGroup.resourceGroupName;

    const components = this.createChildren(
      env,
      daprComponents,
      (componentName, { resiliency, ...props }, name, opts) => {
        const component = new app.DaprComponent(
          name,
          { ...props, resourceGroupName, environmentName: env.name, componentName },
          opts,
        );
        if (resiliency)
          new app.DaprComponentResiliencyPolicy(
            name,
            {
              ...resiliency,
              name: 'default',
              componentName,
              environmentName: env.name,
              resourceGroupName,
            },
            { dependsOn: component, deletedWith: component, parent: this },
          );
        return component;
      },
    );

    // A subscription names its pub/sub component, so it waits for the components.
    const subscriptions = this.createChildren(
      env,
      daprSubscriptions,
      (subscriptionName, props, name, opts) =>
        new app.DaprSubscription(
          name,
          { ...props, name: subscriptionName, resourceGroupName, environmentName: env.name },
          opts,
        ),
      components,
    );

    return [...components, ...subscriptions];
  }

  private createCertificates(env: app.ManagedEnvironment) {
    const { rsGroup, certificates, defaultUAssignedId, enableResourceIdentity } = this.args;
    // The environment's own identity reads the Key Vault certificate; it needs Key Vault read access already.
    const identity = defaultUAssignedId?.id ?? (enableResourceIdentity ? 'System' : undefined);

    return this.createChildren(
      env,
      certificates,
      (certificateName, { certificateKeyVaultProperties: kv, ...props }, name, opts) =>
        new app.Certificate(
          name,
          {
            ...rsGroup,
            environmentName: env.name,
            certificateName,
            properties: {
              ...props,
              certificateKeyVaultProperties: kv ? { ...kv, identity: kv.identity ?? identity } : undefined,
            },
          },
          opts,
        ),
    );
  }

  private createManagedCertificates(env: app.ManagedEnvironment, hosts: pulumi.Resource[]) {
    const { rsGroup, managedCertificates } = this.args;
    return this.createChildren(
      env,
      managedCertificates,
      (managedCertificateName, properties, name, opts) =>
        new app.ManagedCertificate(
          name,
          { ...rsGroup, environmentName: env.name, managedCertificateName, properties },
          opts,
        ),
      hosts,
    );
  }

  private createComponents(env: app.ManagedEnvironment) {
    const { rsGroup, javaComponents, dotNetComponents } = this.args;
    const parentArgs = { resourceGroupName: rsGroup.resourceGroupName, environmentName: env.name };

    return [
      ...this.createChildren(
        env,
        javaComponents,
        (key, props, name, opts) => new app.JavaComponent(name, { ...props, ...parentArgs, name: key }, opts),
      ),
      ...this.createChildren(
        env,
        dotNetComponents,
        (key, props, name, opts) => new app.DotNetComponent(name, { ...props, ...parentArgs, name: key }, opts),
      ),
    ];
  }

  private createHttpRoutes(env: app.ManagedEnvironment, apps: Record<string, AppContainer>) {
    const { rsGroup, httpRoutes } = this.args;
    return this.createChildren(
      env,
      httpRoutes,
      (httpRouteName, { customDomains, rules }, name, opts) =>
        new app.HttpRouteConfig(
          name,
          {
            resourceGroupName: rsGroup.resourceGroupName,
            environmentName: env.name,
            httpRouteName,
            properties: {
              customDomains: resolveCustomDomains(env.id, customDomains),
              rules: rules?.map((rule) => ({
                ...rule,
                targets: rule.targets?.map((t) => ({
                  ...t,
                  containerApp:
                    (typeof t.containerApp === 'string' && apps[t.containerApp]?.resourceName) || t.containerApp,
                })),
              })),
            },
          },
          opts,
        ),
      Object.values(apps),
    );
  }

  private createApps(env: app.ManagedEnvironment, envResources: pulumi.Resource[]): Record<string, AppContainer> {
    const { containerApps, rsGroup, vaultInfo, defaultUAssignedId, groupRoles, enableResourceIdentity } = this.args;
    if (!containerApps) return {};

    return Object.fromEntries(
      Object.entries(containerApps).map(([appName, appArgs]) => [
        appName,
        new AppContainer(
          appName,
          {
            enableResourceIdentity,
            ...appArgs,
            rsGroup,
            vaultInfo,
            groupRoles,
            defaultUAssignedId: appArgs.defaultUAssignedId ?? defaultUAssignedId,
            managedEnvironmentId: env.id,
          },
          { dependsOn: [env, ...envResources], parent: this },
        ),
      ]),
    );
  }

  private createJobs(env: app.ManagedEnvironment, envResources: pulumi.Resource[]) {
    const { containerJobs, rsGroup, vaultInfo, defaultUAssignedId, groupRoles, enableResourceIdentity } = this.args;
    if (!containerJobs) return undefined;

    return Object.entries(containerJobs).forEach(
      ([appName, appArgs]) =>
        new AppJob(
          appName,
          {
            enableResourceIdentity,
            ...appArgs,
            rsGroup,
            vaultInfo,
            groupRoles,
            defaultUAssignedId: appArgs.defaultUAssignedId ?? defaultUAssignedId,
            managedEnvironmentId: env.id,
          },
          { dependsOn: [env, ...envResources], parent: this },
        ),
    );
  }
}

/** The identity type: both identities, the user-assigned one only, or the system-assigned one only. */
function identityType(enableResourceIdentity: boolean | undefined, userAssigned: boolean) {
  if (!userAssigned) return app.ManagedServiceIdentityType.SystemAssigned;
  return enableResourceIdentity
    ? app.ManagedServiceIdentityType.SystemAssigned_UserAssigned
    : app.ManagedServiceIdentityType.UserAssigned;
}
