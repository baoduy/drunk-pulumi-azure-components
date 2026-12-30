import * as pulumi from '@pulumi/pulumi';
import * as ss from '@pulumi/azure-native/signalrservice';
import * as types from '../types';

import { RoleAssignment } from '../azAd/RoleAssignment';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { VaultSecrets } from '../vault';

import { PrivateEndpoint } from '../vnet';
import { SecretItemArgs } from '../vault';

export interface SignalRArgs
  extends CommonBaseArgs, Partial<Pick<ss.SignalRArgs, 'kind' | 'cors' | 'features' | 'tls' | 'identity'>> {
  sku: {
    /**
     * Optional, integer. The unit count of the resource.
     * 1 for Free_F1/Standard_S1/Premium_P1, 100 for Premium_P2 by default.
     *
     * If present, following values are allowed:
     *     Free_F1: 1;
     *     Standard_S1: 1,2,3,4,5,6,7,8,9,10,20,30,40,50,60,70,80,90,100;
     *     Premium_P1:  1,2,3,4,5,6,7,8,9,10,20,30,40,50,60,70,80,90,100;
     *     Premium_P2:  100,200,300,400,500,600,700,800,900,1000;
     */
    capacity?: pulumi.Input<number>;
    /**
     * The name of the SKU. Required.
     *
     * Allowed values: Standard_S1, Free_F1, Premium_P1, Premium_P2
     */
    name: 'Standard_S1' | 'Free_F1' | 'Premium_P1' | 'Premium_P2';
    /**
     * Optional tier of this particular SKU. 'Standard' or 'Free'.
     *
     * `Basic` is deprecated, use `Standard` instead.
     */
    tier?: ss.SignalRSkuTier;
  };

  disableAadAuth?: boolean;
  disableLocalAuth?: boolean;
  network?: Pick<types.NetworkArgs, 'defaultAction' | 'ipRules' | 'privateLink' | 'publicNetworkAccess'>;
}

export class SignalR extends BaseResourceComponent<SignalRArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;

  constructor(name: string, args: SignalRArgs, opts?: pulumi.ComponentResourceOptions) {
    super('SignalR', name, args, opts);

    const { rsGroup, network, sku, enableResourceIdentity, defaultUAssignedId, ...props } = args;
    if (props.disableAadAuth && props.disableLocalAuth)
      throw new Error(
        `SignalR '${name}': disableAadAuth and disableLocalAuth cannot both be true - the service would have no way to authenticate.`,
      );
    const isFreeTier = sku.name === 'Free_F1';

    const service = new ss.SignalR(
      name,
      {
        ...props,
        ...rsGroup,
        sku,

        // platform limit: ss.ManagedIdentityType has no SystemAssigned_UserAssigned,
        // so with both set the user-assigned identity wins. A caller-supplied `identity` overrides all of it.
        identity:
          props.identity ??
          (enableResourceIdentity || defaultUAssignedId
            ? {
                type: defaultUAssignedId ? ss.ManagedIdentityType.UserAssigned : ss.ManagedIdentityType.SystemAssigned,
                userAssignedIdentities: defaultUAssignedId ? [defaultUAssignedId.id] : undefined,
              }
            : undefined),

        publicNetworkAccess: network?.publicNetworkAccess ? 'Enabled' : network?.privateLink ? 'Disabled' : 'Enabled',

        networkACLs: isFreeTier
          ? undefined
          : network?.privateLink
            ? {
                defaultAction: ss.ACLAction.Allow,
                publicNetwork: {
                  allow: [ss.SignalRRequestType.ClientConnection],
                  deny: [ss.SignalRRequestType.ServerConnection, ss.SignalRRequestType.RESTAPI],
                },
                privateEndpoints: [
                  {
                    name: '',
                    allow: [ss.SignalRRequestType.ClientConnection, ss.SignalRRequestType.ServerConnection],
                    deny: [ss.SignalRRequestType.RESTAPI],
                  },
                ],
              }
            : {
                defaultAction: ss.ACLAction.Allow,
                publicNetwork: {
                  allow: [ss.SignalRRequestType.ClientConnection, ss.SignalRRequestType.ServerConnection],
                  deny: [ss.SignalRRequestType.RESTAPI],
                },
              },
      },
      { ...opts, parent: this },
    );

    this.createPrivateLink(service);
    this.addSecretsToVault(service);
    this.grantAppServer(service);

    this.id = service.id;
    this.resourceName = service.name;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    };
  }

  /**
   * `SignalR App Server` to the shared default identity, on this SignalR only. A caller's own `identity` gets nothing:
   * the caller grants it.
   */
  private grantAppServer(service: ss.SignalR) {
    const { defaultUAssignedId } = this.args;
    if (!defaultUAssignedId) return;

    new RoleAssignment(
      `${this.name}-app-server`,
      {
        principalId: defaultUAssignedId.principalId,
        principalType: 'ServicePrincipal',
        roleName: 'SignalR App Server',
        scope: service.id,
      },
      { dependsOn: service, deletedWith: service, parent: this },
    );
  }

  private createPrivateLink(service: ss.SignalR) {
    const { rsGroup, network } = this.args;
    if (!network?.privateLink) return;

    return new PrivateEndpoint(
      this.name,
      { ...network.privateLink, resourceInfo: service, rsGroup, type: 'signalR' },
      { dependsOn: service, parent: this },
    );
  }

  /** Access keys reach the vault only while local auth is on; the AAD connection strings always do. */
  private addSecretsToVault(service: ss.SignalR) {
    const { rsGroup, defaultUAssignedId, vaultInfo, disableLocalAuth } = this.args;
    if (!vaultInfo) return;
    return pulumi.output([service.name, rsGroup.resourceGroupName]).apply(async ([svName, rgName]) => {
      if (!svName) return;

      const keys = disableLocalAuth
        ? undefined
        : await ss.listSignalRKeys({
            resourceName: svName,
            resourceGroupName: rgName,
          });

      const secrets: Record<string, SecretItemArgs> = {
        ...(keys
          ? {
              [`${this.name}-signalR-primary-conn`]: {
                value: keys.primaryConnectionString!,
                contentType: `${this.name} SignalR`,
              },
              [`${this.name}-signalR-secondary-conn`]: {
                value: keys.secondaryConnectionString!,
                contentType: `${this.name} SignalR`,
              },
            }
          : {}),
        [`${this.name}-signalR-default-system-id`]: {
          value: pulumi.interpolate`Endpoint=https://${service.name}.service.signalr.net;AuthType=azure.msi;Version=1.0;`,
          contentType: `${this.name} SignalR`,
        },
      };

      if (defaultUAssignedId) {
        secrets[`${this.name}-signalR-default-user-assigned-id`] = {
          value: pulumi.interpolate`Endpoint=https://${service.name}.service.signalr.net;AuthType=azure.msi;ClientId=${defaultUAssignedId.clientId};Version=1.0;`,
          contentType: `${this.name} SignalR`,
        };
      }

      // if (defaultAppIdentity) {
      //   secrets[`${this.name}-default-app-id`] =
      //     pulumi.interpolate`Endpoint=https://${service.name}.service.signalr.net;AuthType=azure.app;ClientId=${defaultAppIdentity.clientId};ClientSecret=789;TenantId=${azureEnv.tenantId};Version=1.0;`;
      // }

      return new VaultSecrets(
        `${this.name}-signalR`,
        {
          vaultInfo,
          secrets,
        },
        // Not retained, so turning local auth off later deletes the key-based strings from the vault.
        { dependsOn: service, deletedWith: service, parent: this, retainOnDelete: false },
      );
    });
  }
}
