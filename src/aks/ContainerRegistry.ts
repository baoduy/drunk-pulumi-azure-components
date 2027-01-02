import * as pulumi from '@pulumi/pulumi';
import * as registry from '@pulumi/azure-native/containerregistry';
import * as types from '../types';

import { BaseResourceComponent, CommonBaseArgs } from '../base';

import { PrivateEndpoint } from '../vnet';

export interface ContainerRegistryArgs
  extends
    CommonBaseArgs,
    types.WithEncryptionEnabler,
    types.WithUserAssignedIdentity,
    Partial<Pick<registry.RegistryArgs, 'dataEndpointEnabled' | 'zoneRedundancy'>> {
  sku: registry.SkuName;
  retentionDaysPolicy?: number;
  /**
   * Turns on Docker Content Trust (`policies.trustPolicy`) on a Premium registry. Off by default.
   * @deprecated Azure Container Registry retires Docker Content Trust on 2028-03-31. Sign and verify
   * images with Notary Project / Notation instead.
   */
  enableContentTrust?: boolean;
  network?: Omit<types.NetworkArgs, 'vnetRules'>;
}

/** The identity type for a resource with a user-assigned identity and/or its own system-assigned one. */
function getIdentityType(userAssigned: boolean, systemAssigned: boolean) {
  if (!userAssigned) return registry.ResourceIdentityType.SystemAssigned;
  return systemAssigned
    ? registry.ResourceIdentityType.SystemAssigned_UserAssigned
    : registry.ResourceIdentityType.UserAssigned;
}

/** Public access is off only for a registry reached through a private link that did not ask for public access. */
function getPublicNetworkAccess(network: ContainerRegistryArgs['network']) {
  if (network?.publicNetworkAccess) return registry.PublicNetworkAccess.Enabled;
  return network?.privateLink ? registry.PublicNetworkAccess.Disabled : registry.PublicNetworkAccess.Enabled;
}

export class ContainerRegistry extends BaseResourceComponent<ContainerRegistryArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;

  constructor(name: string, args: ContainerRegistryArgs, opts?: pulumi.ComponentResourceOptions) {
    super('ContainerRegistry', name, args, opts);

    const acr = this.createAcr();
    this.createPrivateLink(acr);

    this.id = acr.id;
    this.resourceName = acr.name;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    };
  }

  private createAcr() {
    const {
      rsGroup,
      enableEncryption,
      enableResourceIdentity,
      defaultUAssignedId,
      retentionDaysPolicy,
      enableContentTrust,
      sku,
      network,
      ...props
    } = this.args;
    const encryptionKey = sku === 'Premium' && enableEncryption ? this.getEncryptionKey() : undefined;
    const alphanumericString = (this.name.match(/[a-zA-Z0-9]+/g) || []).join('');

    return new registry.Registry(
      alphanumericString,
      {
        ...props,
        ...rsGroup,

        sku: { name: sku },
        adminUserEnabled: false,
        anonymousPullEnabled: false,
        zoneRedundancy: sku != 'Basic' && props.zoneRedundancy ? 'Enabled' : 'Disabled',

        identity: this.getIdentity(),

        encryption:
          encryptionKey && defaultUAssignedId
            ? {
                keyVaultProperties: {
                  identity: defaultUAssignedId.clientId,
                  keyIdentifier: encryptionKey.urlWithoutVersion,
                },
              }
            : undefined,

        policies:
          sku === 'Premium'
            ? {
                exportPolicy: {
                  status: registry.ExportPolicyStatus.Disabled,
                },
                quarantinePolicy: { status: registry.PolicyStatus.Enabled },
                retentionPolicy: {
                  days: retentionDaysPolicy ?? 90,
                  status: registry.PolicyStatus.Enabled,
                },
                trustPolicy: {
                  status: enableContentTrust ? registry.PolicyStatus.Enabled : registry.PolicyStatus.Disabled,
                  type: registry.TrustPolicyType.Notary,
                },
              }
            : undefined,

        publicNetworkAccess: getPublicNetworkAccess(network),

        networkRuleBypassOptions: network?.bypass,

        networkRuleSet:
          sku === 'Premium' && network
            ? {
                defaultAction: network.defaultAction ?? registry.DefaultAction.Allow,
                ipRules: network.ipRules
                  ? pulumi.output(network.ipRules).apply((ips) =>
                      ips.map((ip) => ({
                        iPAddressOrRange: ip,
                      })),
                    )
                  : undefined,
              }
            : undefined,
      },
      { ...this.opts, parent: this },
    );
  }

  private getIdentity() {
    const { enableResourceIdentity, defaultUAssignedId } = this.args;
    if (!enableResourceIdentity && !defaultUAssignedId) return undefined;
    return {
      type: getIdentityType(Boolean(defaultUAssignedId), Boolean(enableResourceIdentity)),

      userAssignedIdentities: defaultUAssignedId
        ? pulumi.output(defaultUAssignedId).apply((id) => ({ [id.id]: {} }))
        : undefined,
    };
  }

  private createPrivateLink(acr: registry.Registry) {
    const { rsGroup, network } = this.args;
    if (!network?.privateLink) return;

    return new PrivateEndpoint(
      this.name,
      { ...network.privateLink, resourceInfo: acr, rsGroup, type: 'azurecr' },
      { dependsOn: acr, parent: this },
    );
  }
}
