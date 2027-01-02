import * as apim from '@pulumi/azure-native/apimanagement';
import * as certHelpers from '../helpers/certHelpers';
import * as inputs from '@pulumi/azure-native/types/input';
import * as pulumi from '@pulumi/pulumi';
import * as types from '../types';

import { ApimProduct, ApimProductArgs } from './ApimProduct';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { azureEnv, stackInfo, zoneHelper } from '../helpers';

import { AppRegistration } from '../azAd';
import { PrivateEndpoint } from '../vnet';
import { vaultHelpers } from '../vault';

export type ApimCertType = certHelpers.CertType | certHelpers.VaultCertType | certHelpers.CertFile;
export type ApimProductType = Omit<ApimProductArgs, 'rsGroup' | 'serviceName' | 'groupRoles' | 'enableDiagnostic'> &
  Required<types.WithName>;

export interface ApimArgs
  extends
    CommonBaseArgs,
    types.WithNetworkArgs,
    types.WithLogs,
    types.WithDiagnosticLogs,
    Omit<
      apim.ApiManagementServiceArgs,
      | types.CommonProps
      | 'serviceName'
      | 'sku'
      | 'additionalLocations'
      | 'certificates'
      | 'hostnameConfigurations'
      | 'publicNetworkAccess'
      | 'virtualNetworkType'
      | 'virtualNetworkConfiguration'
      | 'publisherName'
      | 'publisherEmail'
      | 'customProperties'
    > {
  network?: types.NetworkArgs & {
    /** Inject the service into the VNet in Internal mode instead of External. Applies only when `vnetRules` is non-empty. */
    internal?: boolean;
  };
  publisherEmail?: pulumi.Input<string>;
  publisherName?: pulumi.Input<string>;
  customProperties?: string[];
  hostnameConfigurations?: Array<{
    hostName: pulumi.Input<string>;
    negotiateClientCertificate?: boolean;
    defaultSslBinding?: boolean;
    /** A vault cert binds by reference; a file or encoded PFX is uploaded to the service. */
    cert: ApimCertType;
  }>;
  additionalLocations?: inputs.apimanagement.AdditionalLocationArgs[] | undefined;
  certificates?: {
    caCerts?: Array<ApimCertType>;
    rootCerts?: Array<ApimCertType>;
  };
  /** The pricing tier. When omitted, the service is created on `Consumption` with capacity 0. */
  sku?: {
    capacity: pulumi.Input<number>;
    /** `PremiumV2` is not yet in the `SkuType` enum of `@pulumi/azure-native`, so it is added here. */
    name: apim.SkuType | 'PremiumV2';
  };
  disableSignIn: boolean;
  permissions?: Array<Omit<types.GrantIdentityRoles, 'identity'>>;
  products?: Array<ApimProductType>;
}

export class Apim extends BaseResourceComponent<ApimArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;
  public readonly outboundPublicIPAddresses?: pulumi.Output<string[]>;

  constructor(name: string, args: ApimArgs, opts?: pulumi.ComponentResourceOptions) {
    super('Apim', name, args, opts);

    const apim = this.createApim();
    this.createDiagnosticSetting(`${name}-diag`, apim.id, ['GatewayLogs'], args);
    this.buildEntraID(apim);
    this.buildDisableSigIn(apim);
    this.buildPrivateLink(apim);
    this.buildLogs(apim);
    this.buildProducts(apim);
    this.buildGroupRoles(apim);

    this.outboundPublicIPAddresses = apim.outboundPublicIPAddresses;

    this.id = apim.id;
    this.resourceName = apim.name;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs & { outboundPublicIPAddresses?: pulumi.Output<string[]> } {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      outboundPublicIPAddresses: this.outboundPublicIPAddresses,
    };
  }

  private getCerts() {
    const { vaultInfo, certificates = {} } = this.args;
    const caCerts = certificates.caCerts
      ? certificates.caCerts.map((c) => {
          const crt = certHelpers.getCertOutputs(c, vaultInfo);
          return crt.apply((c) => ({ ...c, storeName: 'CertificateAuthority' }));
        })
      : [];

    const rootCerts = certificates.rootCerts
      ? certificates.rootCerts.map((c) => {
          const crt = certHelpers.getCertOutputs(c, vaultInfo);
          return crt.apply((c) => ({ ...c, storeName: 'Root' }));
        })
      : [];

    return [...caCerts, ...rootCerts];
  }

  private createApim() {
    const {
      defaultUAssignedId,
      enableResourceIdentity,
      vaultInfo,
      groupRoles,
      rsGroup,
      sku = { name: 'Consumption', capacity: 0 },
      publisherName,
      publisherEmail,
      notificationSenderEmail,
      apiVersionConstraint,
      additionalLocations,
      hostnameConfigurations = [],
      customProperties = {},
      zones,
      network,
      logWorkspace,
      logStorage,
      logCategories,
      metricCategories,
      ...others
    } = this.args;

    return new apim.ApiManagementService(
      this.name,
      {
        ...rsGroup,
        ...others,
        publisherName: publisherName ?? stackInfo.organization,
        publisherEmail: publisherEmail ?? 'apimgmt-noreply@mail.windowsazure.com',
        notificationSenderEmail: notificationSenderEmail ?? 'apimgmt-noreply@mail.windowsazure.com',

        identity:
          enableResourceIdentity || defaultUAssignedId
            ? {
                type: identityType(enableResourceIdentity, Boolean(defaultUAssignedId)),

                userAssignedIdentities: defaultUAssignedId
                  ? pulumi.output(defaultUAssignedId).apply((d) => ({ [d.id]: {} }))
                  : undefined,
              }
            : undefined,

        sku,

        apiVersionConstraint: apiVersionConstraint ?? {
          minApiVersion: '2019-12-01',
        },
        certificates: this.getCerts(),

        hostnameConfigurations: hostnameConfigurations.map((config) => {
          const { cert, ...props } = config;
          const base = { ...props, type: 'Proxy' };

          if ('vaultCertName' in cert)
            return {
              ...base,
              certificateSource: apim.CertificateSource.KeyVault,
              identityClientId: defaultUAssignedId?.clientId,
              keyVaultId: vaultHelpers.getVaultId({
                name: cert.vaultCertName,
                version: cert.version,
                vaultInfo: vaultInfo!,
                type: 'secrets',
              }),
            };

          //A file or encoded cert is a PKCS#12 blob uploaded to the service, so it carries no vault identity.
          return certHelpers.getCertOutputs(cert).apply((c) => ({
            ...base,
            certificateSource: apim.CertificateSource.Custom,
            encodedCertificate: pulumi.secret(c.encodedCertificate),
            certificatePassword: c.certificatePassword ? pulumi.secret(c.certificatePassword) : undefined,
          }));
        }),

        //Only support when linking to a virtual network
        //publicIpAddressId: this._apimVnet ? this._ipAddressInstances[this.commonProps.name]?.id : undefined,
        //natGatewayState: this._apimVnet?.enableGateway ? 'Enabled' : 'Disabled',
        publicNetworkAccess:
          !network?.publicNetworkAccess && network?.privateLink
            ? apim.PublicNetworkAccess.Disabled
            : apim.PublicNetworkAccess.Enabled,

        //NATGateway
        virtualNetworkType: virtualNetworkType(network),
        virtualNetworkConfiguration: network?.vnetRules?.length
          ? {
              subnetResourceId: network.vnetRules[0].subnetId,
            }
          : undefined,

        //PRD default zones only on the tiers Azure supports zones on; other tiers keep the caller's zones
        zones: apimZones(sku.name, zones),

        //Only available for Premium
        additionalLocations:
          sku.name === 'Premium'
            ? additionalLocations?.map((a) => ({
                ...a,
                sku,
                zones: zoneHelper.getDefaultZones(zones),
              }))
            : undefined,

        customProperties: {
          'Microsoft.WindowsAzure.ApiManagement.Gateway.Protocols.Server.Http2': 'true',
          'Microsoft.WindowsAzure.ApiManagement.Gateway.Security.Backend.Protocols.Ssl30': 'false',
          'Microsoft.WindowsAzure.ApiManagement.Gateway.Security.Backend.Protocols.Tls10': 'false',
          'Microsoft.WindowsAzure.ApiManagement.Gateway.Security.Backend.Protocols.Tls11': 'false',
          ...customProperties,
        },
      },
      {
        dependsOn: this.opts?.dependsOn,
        deleteBeforeReplace: true,
        parent: this,
      },
    );
  }

  private buildEntraID(service: apim.ApiManagementService) {
    const { disableSignIn, rsGroup, vaultInfo } = this.args;
    if (disableSignIn) return;

    const identity = new AppRegistration(
      `${this.name}-apim`,
      {
        vaultInfo,
        enableClientSecret: true,
        // Entra ID may already have created it on first sign-in.
        servicePrincipal: { useExisting: true },
      },
      // No deletedWith: Entra ID keeps the app (and its vaulted secret) when the APIM service is deleted.
      { dependsOn: service, parent: this },
    );

    return new apim.IdentityProvider(
      this.name,
      {
        ...rsGroup,
        serviceName: service.name,
        clientId: identity.clientId,
        clientSecret: identity.clientSecret!,
        authority: azureEnv.entraIdAuthorityUrl,
        type: 'aad',
        identityProviderName: 'aad',
        allowedTenants: [azureEnv.tenantId],
        signinTenant: azureEnv.tenantId,
      },
      // Deleted with the APIM service, not with the Entra app.
      { dependsOn: identity, deletedWith: service, parent: this },
    );
  }

  private buildDisableSigIn(service: apim.ApiManagementService) {
    const { disableSignIn } = this.args;
    if (!disableSignIn) return;

    //Turn off Sign upsetting
    // return new ApimSignUpSettingsResource(
    //   this.name,
    //   {
    //     ...rsGroup,
    //     serviceName: service.name,
    //     subscriptionId,
    //     enabled: false,
    //     termsOfService: {
    //       consentRequired: false,
    //       enabled: false,
    //       text: 'Terms & Conditions Of Service',
    //     },
    //   },
    //   { dependsOn: service, deletedWith: service, parent: this },
    // );
  }

  private buildPrivateLink(service: apim.ApiManagementService) {
    const { network, rsGroup } = this.args;
    if (!network?.privateLink) return;

    return new PrivateEndpoint(
      this.name,
      {
        ...network.privateLink,
        rsGroup,
        type: 'azApi',
        resourceInfo: service,
      },
      { dependsOn: service, parent: this },
    );
  }

  private buildLogs(service: apim.ApiManagementService) {
    const { logs, rsGroup } = this.args;
    if (!logs?.appInsight) return;

    //App Insight Logs
    return new apim.Logger(
      `${this.name}-insight`,
      {
        ...rsGroup,
        serviceName: service.name,
        loggerType: apim.LoggerType.ApplicationInsights,
        description: 'App Insight Logger',
        loggerId: pulumi.interpolate`${service.name}-appInsight`,
        resourceId: logs!.appInsight.id,
        credentials: {
          //This credential will be added to NameValue automatically.
          instrumentationKey: logs!.appInsight.instrumentationKey!,
        },
      },
      { dependsOn: service, deletedWith: service, parent: this },
    );
  }

  private buildProducts(service: apim.ApiManagementService) {
    const { products, rsGroup, vaultInfo, groupRoles, logs } = this.args;
    if (!products?.length) return;

    return products.map(
      (p) =>
        new ApimProduct(
          p.name,
          {
            vaultInfo,
            ...p,
            rsGroup,
            groupRoles,
            serviceName: service.name,
            enableDiagnostic: Boolean(logs?.appInsight),
          },
          {
            dependsOn: service,
            deletedWith: service,
            parent: this,
          },
        ),
    );
  }

  private buildGroupRoles(service: apim.ApiManagementService) {
    const { permissions } = this.args;
    if (!permissions?.length) return;

    return permissions.map((p) =>
      this.grantPermissionsToIdentity({
        ...p,
        identity: service.identity,
      }),
    );
  }
}

/** The identity type: both identities, the user-assigned one only, or the system-assigned one only. */
function identityType(enableResourceIdentity: boolean | undefined, userAssigned: boolean) {
  if (!userAssigned) return apim.ApimIdentityType.SystemAssigned;
  return enableResourceIdentity
    ? apim.ApimIdentityType.SystemAssigned_UserAssigned
    : apim.ApimIdentityType.UserAssigned;
}

/** `None` without VNet rules, else injection in `Internal` or `External` mode. */
function virtualNetworkType(network: ApimArgs['network']) {
  if (!network?.vnetRules?.length) return 'None';
  return network.internal ? 'Internal' : 'External';
}

/** No zones on Basic and Consumption, the PRD default zones on the tiers Azure supports zones on, else the caller's zones. */
function apimZones(skuName: NonNullable<ApimArgs['sku']>['name'], zones: ApimArgs['zones']) {
  if (skuName === apim.SkuType.Basic || skuName === apim.SkuType.Consumption) return undefined;
  return ['Premium', 'StandardV2', 'PremiumV2'].includes(skuName) ? zoneHelper.getDefaultZones(zones) : zones;
}
