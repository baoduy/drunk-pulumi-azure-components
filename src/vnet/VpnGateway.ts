import * as nw from '@pulumi/azure-native/network';
import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import { azureEnv } from '../helpers';
import * as types from '../types';

const VPN_GATEWAY_SKUS = ['VpnGw1AZ', 'VpnGw2AZ', 'VpnGw3AZ', 'VpnGw4AZ', 'VpnGw5AZ'] as const;

/** The zone-redundant VPN gateway SKUs; Azure retires the non-AZ and legacy ones. */
export type VpnGatewaySku = (typeof VPN_GATEWAY_SKUS)[number];

export interface VpnGatewayArgs
  extends
    types.WithResourceGroupInputs,
    Omit<
      nw.VirtualNetworkGatewayArgs,
      'id' | 'location' | 'ipConfigurations' | 'resourceGroupName' | 'sku' | 'virtualNetworkGatewayName'
    > {
  /**
   * Zone-redundant SKUs only (`VpnGw1AZ`–`VpnGw5AZ`); any other value throws at construction.
   * Replace a non-AZ `VpnGwN` with `VpnGwNAZ`. An existing non-AZ gateway must be migrated on Azure first.
   */
  sku: VpnGatewaySku;
  publicIPAddress: types.SubResourceInputs;
  subnetId: pulumi.Input<string>;
}

export class VpnGateway extends BaseComponent<VpnGatewayArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;

  constructor(name: string, args: VpnGatewayArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('VpnGateway'), name, args, opts);

    const { rsGroup, sku, publicIPAddress, subnetId, ...props } = args;
    // Casts and JS callers bypass the type, so check the value too.
    if (!VPN_GATEWAY_SKUS.includes(sku))
      throw new Error(
        `VpnGateway '${name}': sku '${String(sku)}' is not allowed. Use one of ${VPN_GATEWAY_SKUS.join(', ')}.`,
      );

    const vpn = new nw.VirtualNetworkGateway(
      name,
      {
        ...rsGroup,
        ...props,
        sku: { name: sku, tier: sku },

        gatewayType: props.gatewayType ?? 'Vpn',
        vpnType: props.vpnType ?? 'RouteBased',

        ipConfigurations: [
          {
            name: 'vnetGatewayConfig',
            publicIPAddress: { id: publicIPAddress.id },
            subnet: {
              id: subnetId,
            },
          },
        ],

        vpnClientConfiguration: props.vpnClientConfiguration ?? {
          vpnClientProtocols: ['OpenVPN'],
          vpnClientAddressPool: {
            addressPrefixes: ['172.16.100.0/24'],
          },

          vpnAuthenticationTypes: [nw.VpnAuthenticationType.AAD],
          aadTenant: pulumi.interpolate`https://login.microsoftonline.com/${azureEnv.tenantId}`,
          aadAudience: '41b23e61-6c1e-4545-b367-cd054e0ed4b4',
          aadIssuer: pulumi.interpolate`https://sts.windows.net/${azureEnv.tenantId}/`,
        },
      },
      { ...opts, parent: this },
    );

    this.id = vpn.id;
    this.resourceName = vpn.name;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    };
  }
}
