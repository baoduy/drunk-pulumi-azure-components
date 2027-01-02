import * as app from '@pulumi/azure-native/app';
import * as inputs from '@pulumi/azure-native/types/input';
import * as pulumi from '@pulumi/pulumi';
import crypto from 'node:crypto';

import { BaseResourceComponent, CommonBaseArgs } from '../base';
import * as types from '../types';

export type AppSecretArgs = {
  name: string;
  /** Plain value OR keyVaultUrl (prefer Key Vault) */
  value?: pulumi.Input<string>;
  keyVaultUrl?: pulumi.Input<string>;
  identity?: pulumi.Input<string>;
};

export type AppCustomDomainArgs = Omit<inputs.app.CustomDomainArgs, 'certificateId'> & {
  certificateId?: pulumi.Input<string>;
  /** Name of a certificate uploaded to the managed environment (e.g. an `AppContainerEnv.certificates` key). */
  certificateName?: pulumi.Input<string>;
};

/** Resolves `certificateName` to the environment certificate's id and binds it with SNI unless told otherwise. */
export const resolveCustomDomains = (managedEnvironmentId: pulumi.Input<string>, domains?: AppCustomDomainArgs[]) =>
  domains?.map(({ certificateName, ...domain }) => {
    const certificateId =
      domain.certificateId ??
      (certificateName ? pulumi.interpolate`${managedEnvironmentId}/certificates/${certificateName}` : undefined);
    return { ...domain, certificateId, bindingType: domain.bindingType ?? (certificateId ? 'SniEnabled' : undefined) };
  });
/**
 * Azure Container App component providing secure, serverless container execution
 * with auto-scaling, ingress, and managed environment integration.
 */
export interface AppContainerArgs
  extends
    CommonBaseArgs,
    types.WithDiagnosticLogs,
    Partial<Pick<app.ContainerAppArgs, 'workloadProfileName' | 'extendedLocation'>> {
  /** Resource ID of the Container Apps Managed Environment */
  managedEnvironmentId: pulumi.Input<string>;

  /** Container configuration */
  template: {
    /** Container definitions (at least one required) */
    containers: Array<
      Partial<Pick<inputs.app.ContainerArgs, 'args' | 'command' | 'env' | 'probes' | 'volumeMounts' | 'resources'>> & {
        /** Container name */
        name?: string;
        /** Container image (e.g., 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest') */
        image: pulumi.Input<string>;
      }
    >;
    /** Init containers */
    initContainers?: Array<
      Partial<Pick<inputs.app.InitContainerArgs, 'args' | 'command' | 'env' | 'volumeMounts' | 'resources'>> & {
        name?: string;
        image: pulumi.Input<string>;
      }
    >;
    /** Scaling configuration */
    scale?: inputs.app.ScaleArgs;
    /** Volume definitions */
    volumes?: pulumi.Input<pulumi.Input<inputs.app.VolumeArgs>[]>;
    /** Revision suffix */
    revisionSuffix?: pulumi.Input<string>;
    /** Service bindings */
    serviceBinds?: Array<
      inputs.app.ServiceBindArgs & {
        /** Name of a Java component on the managed environment (e.g. an `AppContainerEnv.javaComponents` key). */
        javaComponentName?: pulumi.Input<string>;
      }
    >;
    /** Graceful termination period (seconds) */
    terminationGracePeriodSeconds?: pulumi.Input<number>;
  };

  /** Configuration settings */
  configuration?: {
    /** Revisions mode: 'Single' or 'Multiple' */
    activeRevisionsMode?: app.ActiveRevisionsMode;
    /** Ingress settings */
    ingress?: Partial<
      Pick<
        inputs.app.IngressArgs,
        | 'allowInsecure'
        | 'clientCertificateMode'
        | 'corsPolicy'
        | 'exposedPort'
        | 'ipSecurityRestrictions'
        | 'stickySessions'
        | 'targetPortHttpScheme'
        | 'transport'
        | 'additionalPortMappings'
      >
    > & {
      /** Enable external ingress */
      external?: boolean;
      /** Target port */
      targetPort?: number;
      /** Custom domains; `certificateName` refers to an environment certificate by name. */
      customDomains?: AppCustomDomainArgs[];
      /** Traffic weights */
      traffic?: pulumi.Input<pulumi.Input<inputs.app.TrafficWeightArgs>[]>;
    };
    /** Dapr configuration */
    dapr?: Partial<
      Pick<
        inputs.app.DaprArgs,
        | 'appHealth'
        | 'appId'
        | 'appPort'
        | 'appProtocol'
        | 'enableApiLogging'
        | 'httpMaxRequestSize'
        | 'httpReadBufferSize'
        | 'logLevel'
        | 'maxConcurrency'
      >
    > & {
      enabled?: boolean;
    };
    /** Registry credentials */
    registries?: pulumi.Input<pulumi.Input<inputs.app.RegistryCredentialsArgs>[]>;
    /** Secrets for environment variables or registry auth */
    secrets?: Array<AppSecretArgs>;
    /** Max inactive revisions */
    maxInactiveRevisions?: pulumi.Input<number>;
  };

  /** Built-in authentication (Easy Auth), created as the app's `current` auth config. */
  authConfig?: Omit<app.ContainerAppsAuthConfigArgs, 'authConfigName' | 'containerAppName' | 'resourceGroupName'>;
  /** Service-discovery resiliency policy (preview API), created as the app's `default` policy. */
  resiliency?: Omit<app.AppResiliencyArgs, 'appName' | 'name' | 'resourceGroupName'>;
}

export class AppContainer extends BaseResourceComponent<AppContainerArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;
  public readonly fqdn: pulumi.Output<string | undefined>;
  public readonly latestRevisionName: pulumi.Output<string>;
  public readonly outboundIpAddresses: pulumi.Output<string[]>;

  constructor(name: string, args: AppContainerArgs, opts?: pulumi.ComponentResourceOptions) {
    super('AppContainer', name, args, opts);

    const containerApp = this.createContainerApp();
    this.createAuthConfig(containerApp);
    this.createResiliency(containerApp);
    // Apps have no log categories: their console and system logs come from the environment.
    this.createDiagnosticSetting(`${name}-diag`, containerApp.id, [], args, ['AllMetrics']);

    this.id = containerApp.id;
    this.resourceName = containerApp.name;
    this.fqdn = containerApp.configuration.apply((c) => c?.ingress?.fqdn);
    this.latestRevisionName = containerApp.latestRevisionName;
    this.outboundIpAddresses = containerApp.outboundIpAddresses;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs & {
    fqdn: pulumi.Output<string | undefined>;
    latestRevisionName: pulumi.Output<string>;
    outboundIpAddresses: pulumi.Output<string[]>;
  } {
    return {
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      id: this.id,
      fqdn: this.fqdn,
      latestRevisionName: this.latestRevisionName,
      outboundIpAddresses: this.outboundIpAddresses,
    };
  }

  private createContainerApp() {
    const {
      rsGroup,
      enableResourceIdentity,
      defaultUAssignedId,
      managedEnvironmentId,
      template,
      configuration,
      authConfig,
      resiliency,
      logWorkspace,
      logStorage,
      logCategories,
      metricCategories,
      ...props
    } = this.args;

    // Secrets live in `configuration`, and Azure starts no new revision when only they change: running replicas keep
    // the old values. Their hash in the template forces a new revision. A Key Vault secret is tracked by its versioned
    // keyVaultUrl, which changes with the value; an unversioned URL is not covered.
    const secretsHash = configuration?.secrets?.length
      ? pulumi
          .all(configuration.secrets.map((s) => s.keyVaultUrl ?? s.value))
          .apply((v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16))
      : undefined;
    const withSecretsHash = (env: inputs.app.ContainerArgs['env']) =>
      secretsHash
        ? pulumi.all([env, secretsHash]).apply(([e, h]) => [...(e ?? []), { name: 'SECRETS_HASH', value: h }])
        : env;

    return new app.ContainerApp(
      this.name,
      {
        ...props,
        ...rsGroup,
        managedEnvironmentId,
        identity:
          enableResourceIdentity || defaultUAssignedId
            ? {
                type: identityType(enableResourceIdentity, Boolean(defaultUAssignedId)),
                userAssignedIdentities: defaultUAssignedId ? [defaultUAssignedId.id] : undefined,
              }
            : undefined,

        configuration: configuration
          ? {
              activeRevisionsMode: configuration.activeRevisionsMode ?? app.ActiveRevisionsMode.Single,
              ingress: configuration.ingress
                ? {
                    ...configuration.ingress,
                    external: configuration.ingress.external ?? false,
                    targetPort: configuration.ingress.targetPort ?? 80,
                    allowInsecure: configuration.ingress.allowInsecure ?? false,
                    traffic: configuration.ingress.traffic,
                    customDomains: resolveCustomDomains(managedEnvironmentId, configuration.ingress.customDomains),
                  }
                : undefined,
              dapr: configuration.dapr?.enabled
                ? {
                    ...configuration.dapr,
                    enabled: true,
                  }
                : undefined,
              registries: configuration.registries,
              secrets: configuration.secrets?.map((s) => ({
                name: s.name,
                value: s.value,
                keyVaultUrl: s.keyVaultUrl,
                identity: s.identity ?? defaultUAssignedId?.id,
              })),
              maxInactiveRevisions: configuration.maxInactiveRevisions,
            }
          : undefined,

        template: {
          containers: template.containers.map((c) => ({
            ...c,
            name: c.name ?? this.name,
            image: c.image,
            imageType: 'ContainerImage',
            resources: c.resources ?? {
              cpu: 0.25,
              memory: '0.5Gi',
            },
            env: withSecretsHash(
              c.env ??
                configuration?.secrets?.map((s) => ({
                  name: s.name,
                  secretRef: s.name,
                })),
            ),
          })),

          initContainers: template.initContainers?.map((ic) => ({
            ...ic,
            name: ic.name ?? `${this.name}-init`,
            image: ic.image,
            imageType: 'ContainerImage',
          })),

          scale: template.scale,
          volumes: template.volumes,
          revisionSuffix: template.revisionSuffix,
          serviceBinds: template.serviceBinds?.map(({ javaComponentName, ...bind }) => ({
            ...bind,
            serviceId:
              bind.serviceId ??
              (javaComponentName
                ? pulumi.interpolate`${managedEnvironmentId}/javaComponents/${javaComponentName}`
                : undefined),
          })),
          terminationGracePeriodSeconds: template.terminationGracePeriodSeconds ?? 30,
        },
      },
      { ...this.opts, parent: this },
    );
  }

  private createAuthConfig(containerApp: app.ContainerApp) {
    const { rsGroup, authConfig } = this.args;
    if (!authConfig) return;

    new app.ContainerAppsAuthConfig(
      `${this.name}-auth`,
      {
        ...authConfig,
        authConfigName: 'current',
        containerAppName: containerApp.name,
        resourceGroupName: rsGroup.resourceGroupName,
      },
      { dependsOn: containerApp, deletedWith: containerApp, parent: this },
    );
  }

  private createResiliency(containerApp: app.ContainerApp) {
    const { rsGroup, resiliency } = this.args;
    if (!resiliency) return;

    new app.AppResiliency(
      `${this.name}-resiliency`,
      { ...resiliency, name: 'default', appName: containerApp.name, resourceGroupName: rsGroup.resourceGroupName },
      { dependsOn: containerApp, deletedWith: containerApp, parent: this },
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
