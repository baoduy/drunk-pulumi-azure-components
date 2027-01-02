import * as network from '@pulumi/azure-native/network';
import * as inputs from '@pulumi/azure-native/types/input';
import * as pulumi from '@pulumi/pulumi';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { dictReduce } from '../helpers/rsHelpers';
import * as types from '../types';
import { Basion, BasionArgs } from './Basion';
import { Firewall, FirewallArgs, FirewallOutputs } from './Firewall';
import * as helpers from './helpers';
import { NetworkPeering, NetworkPeeringArgs } from './NetworkPeering';
import { RouteTable, RouteTableArgs } from './RouteTable';
import { getBasionSecurityRules } from './securityRules';
import { VpnGateway, VpnGatewayArgs } from './VpnGateway';
import { IpAddresses, IpAddressesArgs } from './IpAddresses';
import * as privateDns from '@pulumi/azure-native/privatedns';
import { azureEnv, prdGuard, rsHelpers, zoneHelper } from '../helpers';
import { azRegions } from '../helpers/Location/LocationBuiltIn';

/**
 * The Azure region code for a region name or display name: the known region's code, else the input without
 * whitespace, lower-cased. Unlike `getRegionCode` it never falls back to a fixed region.
 */
const toRegionCode = (location: string) => {
  const code = location.replace(/\s+/g, '').toLowerCase();
  return azRegions.find((r) => r.display_name.replace(/\s+/g, '').toLowerCase() === code)?.name ?? code;
};

type ServiceEndpointTypes =
  | 'Microsoft.Storage'
  | 'Microsoft.Sql'
  | 'Microsoft.AzureActiveDirectory'
  | 'Microsoft.AzureCosmosDB'
  | 'Microsoft.Web'
  | 'Microsoft.NetworkServiceEndpointTest'
  | 'Microsoft.KeyVault'
  | 'Microsoft.EventHub'
  | 'Microsoft.ServiceBus'
  | 'Microsoft.ContainerRegistry'
  | 'Microsoft.CognitiveServices'
  | 'Microsoft.Storage.Global';

export type SubnetArgs = Partial<
  Pick<
    network.SubnetArgs,
    | 'applicationGatewayIPConfigurations'
    | 'delegations'
    | 'ipamPoolPrefixAllocations'
    | 'privateEndpointNetworkPolicies'
    | 'privateLinkServiceNetworkPolicies'
    | 'serviceEndpointPolicies'
    | 'sharingScope'
  >
> & {
  serviceEndpoints?: ServiceEndpointTypes[];
  subnetName: string;
  addressPrefix: pulumi.Input<string>;
  disableSecurityGroup?: boolean;
  disableRouteTable?: boolean;
  disableNatGateway?: boolean;
  defaultOutboundAccess?: boolean;
};

type PublicIpCreateType = Omit<IpAddressesArgs, 'rsGroup' | 'vaultInfo' | 'groupRoles'>;
export interface VnetArgs extends CommonBaseArgs {
  /**
   * An array of public ip addresses associated with the nat gateway resource.
   */
  publicIpAddresses?: types.ResourceInputs[];
  publicIpCreate?: PublicIpCreateType;

  securityGroupCreate?: Partial<Pick<network.NetworkSecurityGroupArgs, 'flushConnection'>> & {
    securityRules?: pulumi.Input<inputs.network.SecurityRuleArgs>[];
  };
  routeTableCreate?: Omit<RouteTableArgs, 'rsGroup'>;
  natGatewayCreate?: Partial<Pick<network.NatGatewayArgs, 'idleTimeoutInMinutes' | 'zones'>> & {
    sku: network.NatGatewaySkuName | string;
  };
  vpnGatewayCreate?: Omit<VpnGatewayArgs, 'rsGroup' | 'subnetId'> & { subnetPrefix: pulumi.Input<string> };
  basion?: Omit<BasionArgs, 'rsGroup' | 'subnetId'> & {
    subnetPrefix: pulumi.Input<string>;
  };
  firewallCreate?: Omit<
    FirewallArgs,
    'managementIpConfiguration' | 'ipConfigurations' | 'hubIPAddresses' | 'rsGroup'
  > & {
    subnetPrefix: pulumi.Input<string>;
    managementSubnetPrefix?: pulumi.Input<string>;
    managementPublicIpAddress?: types.SubResourceInputs;
  };

  vnet: Omit<
    network.VirtualNetworkArgs,
    | 'addressSpace'
    | 'enableVmProtection'
    | 'encryption'
    | 'subnets'
    | 'id'
    | 'location'
    | 'resourceGroupName'
    | 'virtualNetworkName'
    | 'virtualNetworkPeerings'
  > & {
    addressPrefixes?: pulumi.Input<string>[];
    subnets: Array<SubnetArgs>;
    peeringCreate?: Omit<NetworkPeeringArgs, 'firstVnet' | 'secondVnet'> & {
      vnet: types.ResourceInputs;
    };
    /** The Private DNS Zone that will be linked to this Vnet */
    privateZonesLinks?: Array<types.ResourceInputs>;
  };
  /** VNet flow logs. Off by default; a prd stack without them logs a warning. */
  flowLog?: {
    /** The storage account that receives the flow logs. It must be in the VNet's region. */
    storageAccountId: pulumi.Input<string>;
    /** Days the logs are kept. Defaults to 90. */
    retentionDays?: number;
    /** The Network Watcher to use. Defaults to Azure's `NetworkWatcher_<location>` in `NetworkWatcherRG`. */
    networkWatcher?: { name: pulumi.Input<string>; resourceGroupName: pulumi.Input<string> };
    /** Traffic analytics into a Log Analytics workspace. Off unless given. */
    trafficAnalytics?: {
      /** `location` is the workspace's region. Defaults to the VNet's region. */
      workspace: types.ResourceInputs & { customerId?: pulumi.Input<string>; location?: pulumi.Input<string> };
      /** Processing interval in minutes. Defaults to 60. */
      intervalInMinutes?: 10 | 60;
    };
  };
}

export type VnetOutputs = {
  basion?: types.ResourceOutputs;
  securityGroup?: types.ResourceOutputs;
  routeTable: types.ResourceOutputs;
  ipAddresses: types.AsInput<types.ResourceType>[];
  natGateway?: types.ResourceOutputs;
  vpnGateway?: types.ResourceOutputs;
  firewall?: FirewallOutputs;
  vnet: types.ResourceOutputs;
  subnets: Record<string, types.ResourceOutputs>;
};

/** `{ id }` of the resource a subnet links to, unless the subnet opts out of it or there is none. */
function getSubnetLink(optOut: boolean | undefined, linked: { id: pulumi.Output<string> } | undefined) {
  if (optOut || !linked) return undefined;
  return { id: linked.id };
}

export class Vnet extends BaseResourceComponent<VnetArgs> {
  public readonly basion?: types.ResourceOutputs;
  public readonly securityGroup?: types.ResourceOutputs;
  public readonly routeTable: types.ResourceOutputs;
  public readonly natGateway?: types.ResourceOutputs;
  public readonly vpnGateway?: types.ResourceOutputs;
  public readonly firewall?: FirewallOutputs;
  public readonly vnet: types.ResourceOutputs;
  public readonly subnets: Record<string, types.ResourceOutputs>;
  public readonly ipAddresses: types.AsInput<types.ResourceType>[] = [];
  private ipAddressInstance: IpAddresses | undefined;

  constructor(name: string, args: VnetArgs, opts?: pulumi.ComponentResourceOptions) {
    super('Vnet', name, args, opts);

    const securityGroup = this.createSecurityGroup();
    const routeTable = this.createRouteTable();
    const ipAddresses = this.createPublicIpAddresses();
    const natGateway = this.createNatGateway(ipAddresses);
    const { vnet, subnets } = this.createVnet({ natGateway, routeTable, securityGroup });
    this.createFlowLog(vnet);
    const firewall = this.createFirewall(subnets);
    const basion = this.createBasion(subnets);
    const vpnGateway = this.createVpnGateway(subnets);

    //this.createOutboundRoute({ router: routeTable!, natGateway, firewall });
    this.createPeering(vnet);

    if (basion)
      this.basion = {
        id: basion.id,
        resourceName: basion.resourceName,
        resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      };
    if (securityGroup)
      this.securityGroup = {
        id: securityGroup.id,
        resourceName: securityGroup.name,
        resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      };
    this.routeTable = {
      id: routeTable.id,
      resourceName: routeTable.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    };
    if (natGateway)
      this.natGateway = {
        id: natGateway.id,
        resourceName: natGateway.name,
        resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      };
    if (vpnGateway)
      this.vpnGateway = {
        id: vpnGateway.id,
        resourceName: vpnGateway.resourceName,
        resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      };
    if (firewall) this.firewall = firewall.getOutputs();
    this.vnet = {
      id: vnet.id,
      resourceName: vnet.name,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    };
    this.subnets = dictReduce(subnets, (name, s) => ({
      id: s.id,
      resourceName: s.name.apply((n) => n!),
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    }));
    this.ipAddresses = ipAddresses;
    this.createPrivateZonesLinks(vnet);

    this.registerOutputs();
  }

  public getOutputs(): VnetOutputs {
    return {
      basion: this.basion,
      securityGroup: this.securityGroup,
      routeTable: this.routeTable,
      ipAddresses: this.ipAddresses,
      natGateway: this.natGateway,
      vpnGateway: this.vpnGateway,
      firewall: this.firewall,
      vnet: this.vnet,
      subnets: this.subnets,
    };
  }

  private createSecurityGroup() {
    const { rsGroup, securityGroupCreate, basion } = this.args;
    if (!securityGroupCreate) return undefined;
    const { securityRules = [], ...props } = securityGroupCreate;

    if (basion) {
      securityRules.push(...getBasionSecurityRules({ bastionAddressPrefix: basion.subnetPrefix }));
    }

    return new network.NetworkSecurityGroup(
      `${this.name}-nsg`,
      {
        ...rsGroup,
        ...props,
        securityRules,
      },
      { ...this.childOpts, parent: this },
    );
  }

  private createRouteTable() {
    const { rsGroup, firewallCreate, routeTableCreate = {} } = this.args;
    const { routes = [], ...routeProps } = routeTableCreate;

    if (firewallCreate) {
      routes.push({
        name: 'Internet',
        ...helpers.defaultRouteRules.defaultInternetRoute,
      });
    }

    return new RouteTable(
      `${this.name}-tb`,
      {
        rsGroup,
        ...routeProps,
        routes,
      },
      { ...this.childOpts, parent: this },
    );
  }

  /** Create a public IP address for NatGateway or Firewall and retain it when resource is deleting */
  private createPublicIpAddresses(): types.ResourceInputs[] {
    const { publicIpCreate, publicIpAddresses, rsGroup, natGatewayCreate, firewallCreate } = this.args;
    if (publicIpAddresses) return publicIpAddresses;

    const ipCreate: PublicIpCreateType | undefined =
      (natGatewayCreate || firewallCreate) && !publicIpCreate
        ? {
            sku: { name: 'Standard', tier: 'Regional' },
            ipAddresses: [{ name: 'default-ip' }],
          }
        : publicIpCreate;

    if (!ipCreate) return [];

    this.ipAddressInstance = new IpAddresses(
      `${this.name}-ip`,
      { ...ipCreate, rsGroup },
      {
        ...this.childOpts,
        parent: this,
        retainOnDelete: true,
      },
    );

    return Object.values(this.ipAddressInstance.ipAddresses).map((ip) => ({
      ...ip,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    }));
  }

  private createManagePublicIpAddress(): types.SubResourceInputs | undefined {
    const { firewallCreate, rsGroup } = this.args;
    if (firewallCreate?.managementPublicIpAddress) return firewallCreate.managementPublicIpAddress;

    if (firewallCreate?.sku.tier == 'Basic') {
      this.ipAddressInstance = new IpAddresses(
        `${this.name}-mag-ip`,
        { sku: { name: 'Standard', tier: 'Regional' }, ipAddresses: [{ name: 'mag-ip' }], rsGroup },
        {
          ...this.childOpts,
          parent: this,
        },
      );
      return this.ipAddressInstance.ipAddresses['mag-ip'];
    }
  }

  private createNatGateway(ipAddresses: types.ResourceInputs[]) {
    const { rsGroup, natGatewayCreate } = this.args;
    if (!natGatewayCreate) return undefined;
    if (!ipAddresses || ipAddresses.length <= 0)
      throw new Error('PublicIpAddresses is required when NatGateway is created');

    return new network.NatGateway(
      `${this.name}-ngw`,
      {
        ...rsGroup,
        ...natGatewayCreate,
        sku: { name: natGatewayCreate.sku },
        zones:
          natGatewayCreate.sku == 'Standard'
            ? natGatewayCreate.zones
            : zoneHelper.getDefaultZones(natGatewayCreate.zones),
        publicIpAddresses: ipAddresses,
      },
      { ...this.childOpts, dependsOn: this.ipAddressInstance ?? this.opts?.dependsOn, parent: this },
    );
  }

  private createVpnGateway(subnets: Record<string, network.Subnet>) {
    const { rsGroup, vpnGatewayCreate } = this.args;
    if (!vpnGatewayCreate) return undefined;

    const vpnSubnet = subnets[helpers.AzureSubnetNames.GatewaySubnetName];
    return new VpnGateway(
      `${this.name}-vpn`,
      {
        ...vpnGatewayCreate,
        rsGroup,
        subnetId: vpnSubnet.id,
      },
      { ...this.childOpts, dependsOn: vpnSubnet, parent: this },
    );
  }

  private createFirewall(subnets: Record<string, network.Subnet>) {
    const { rsGroup, natGatewayCreate, publicIpAddresses, firewallCreate } = this.args;
    if (!firewallCreate) return undefined;

    const magIp = this.createManagePublicIpAddress();
    const firewallSubnet = subnets[helpers.AzureSubnetNames.AzFirewallSubnet];
    const firewallManageSubnet = subnets[helpers.AzureSubnetNames.AzFirewallManagementSubnet];

    return new Firewall(
      `${this.name}-fw`,
      {
        ...firewallCreate,
        rsGroup,
        managementIpConfiguration:
          firewallManageSubnet && magIp
            ? {
                name: `${this.name}-fw-management`,
                publicIPAddress: magIp,
                subnet: { id: firewallManageSubnet.id },
              }
            : undefined,

        ipConfigurations: publicIpAddresses
          ? pulumi.output(publicIpAddresses).apply((ips) =>
              ips.map((i, index) => ({
                name: `${this.name}-${i.resourceName}-ip-config`,
                //Only link the public Ip Address when nateGateway not created.
                publicIPAddress: natGatewayCreate ? undefined : i,
                //Only link the subnet to the first ipConfigurations
                subnet: index === 0 ? { id: firewallSubnet.id } : undefined,
              })),
            )
          : [
              {
                name: `${this.name}-ip-config`,
                subnet: { id: firewallSubnet.id },
              },
            ],
      },
      {
        ...this.childOpts,
        dependsOn: firewallManageSubnet ? [firewallManageSubnet, firewallSubnet] : firewallSubnet,
        parent: this,
      },
    );
  }

  private createBasion(subnets: Record<string, network.Subnet>) {
    const { rsGroup, basion } = this.args;
    if (!basion) return undefined;
    const basionSubnet = subnets[helpers.AzureSubnetNames.AzBastionSubnetName];

    return new Basion(
      `${this.name}-bastion`,
      {
        ...basion,
        rsGroup,
        subnetId: basionSubnet.id,
        network: { ...basion.network },
      },
      { ...this.childOpts, dependsOn: basionSubnet, parent: this },
    );
  }

  private createVnet({
    natGateway,
    routeTable,
    securityGroup,
  }: {
    natGateway?: network.NatGateway;
    routeTable: RouteTable;
    securityGroup?: network.NetworkSecurityGroup;
  }) {
    const { rsGroup, firewallCreate, basion, vpnGatewayCreate, vnet } = this.args;
    const subnets = vnet.subnets ?? [];
    const dependsOn: pulumi.Input<pulumi.Resource>[] = [];

    if (firewallCreate) {
      //If NateGateway is together with Firewall, then NatGateway must be link to the Firewall Subnet only.
      if (natGateway) {
        subnets.forEach((s) => {
          s.disableNatGateway = true;
        });
      }

      subnets.push({
        subnetName: helpers.AzureSubnetNames.AzFirewallSubnet,
        addressPrefix: firewallCreate.subnetPrefix,
        disableSecurityGroup: true,
        disableRouteTable: false,
        disableNatGateway: false,
      });

      if (firewallCreate.managementSubnetPrefix) {
        subnets.push({
          subnetName: helpers.AzureSubnetNames.AzFirewallManagementSubnet,
          addressPrefix: firewallCreate.managementSubnetPrefix,
          disableSecurityGroup: true,
          disableRouteTable: true,
          disableNatGateway: true,
        });
      }
    }
    if (basion) {
      subnets.push({
        subnetName: helpers.AzureSubnetNames.AzBastionSubnetName,
        addressPrefix: basion.subnetPrefix,
        disableSecurityGroup: false,
        disableRouteTable: true,
        disableNatGateway: true,
      });
    }
    if (vpnGatewayCreate) {
      subnets.push({
        subnetName: helpers.AzureSubnetNames.GatewaySubnetName,
        addressPrefix: vpnGatewayCreate.subnetPrefix,
        disableSecurityGroup: true,
        disableRouteTable: true,
        disableNatGateway: true,
      });
    }

    if (natGateway) dependsOn.push(natGateway);
    if (routeTable) dependsOn.push(routeTable);
    if (securityGroup) dependsOn.push(securityGroup);

    const vn = new network.VirtualNetwork(
      `${this.name}-vnet`,
      {
        ...rsGroup,
        ...vnet,
        addressSpace: {
          addressPrefixes: vnet.addressPrefixes ?? subnets.map((s) => s.addressPrefix!),
        },

        subnets: [],
        virtualNetworkPeerings: [],

        enableVmProtection: true,
        encryption: {
          enabled: true,
          enforcement: network.VirtualNetworkEncryptionEnforcement.AllowUnencrypted,
        },
      },
      { ...this.opts, dependsOn, ignoreChanges: ['virtualNetworkPeerings', 'subnets'], parent: this },
    );

    const subs = this.createSubnets({
      subnets,
      vnet: vn,
      natGateway,
      routeTable,
      securityGroup,
    });

    return { vnet: vn, subnets: subs };
  }

  private createSubnets({
    subnets,
    vnet,
    natGateway,
    routeTable,
    securityGroup,
  }: {
    subnets: Array<SubnetArgs>;
    vnet: network.VirtualNetwork;
    natGateway?: network.NatGateway;
    routeTable: RouteTable;
    securityGroup?: network.NetworkSecurityGroup;
  }) {
    const { rsGroup } = this.args;
    const rs: Record<string, network.Subnet> = {};

    // In place, as before: the caller's array is left sorted.
    subnets.sort((a, b) => a.subnetName.localeCompare(b.subnetName));
    subnets.forEach((s) => {
      rs[s.subnetName] = new network.Subnet(
        `${this.name}-${s.subnetName}`,
        {
          ...s,
          ...rsGroup,
          serviceEndpoints: s.serviceEndpoints ? s.serviceEndpoints.map((s) => ({ service: s })) : undefined,
          virtualNetworkName: vnet.name,

          //Not allows outbound by default and it will be controlling by NatGateway or Firewall
          defaultOutboundAccess: s.defaultOutboundAccess ?? false,
          routeTable: getSubnetLink(s.disableRouteTable, routeTable),
          networkSecurityGroup: getSubnetLink(s.disableSecurityGroup, securityGroup),
          natGateway: getSubnetLink(s.disableNatGateway, natGateway),
        },
        { dependsOn: vnet, deleteBeforeReplace: true, parent: this },
      );
    });

    return rs;
  }

  // private createOutboundRoute({
  //   router,
  //   firewall,
  //   natGateway,
  // }: {
  //   router: RouteTable;
  //   natGateway?: network.NatGateway;
  //   firewall?: Firewall;
  // }) {
  //   if (natGateway && !firewall) {
  //     return router.addRoute('Internet-via-Gateway', helpers.defaultRouteRules.defaultGatewayRoute);
  //   }
  // }

  /** VNet flow log into the caller's storage account when `flowLog` is set; in prd a missing one only warns. */
  private createFlowLog(vnet: network.VirtualNetwork) {
    const { flowLog } = this.args;
    if (!flowLog) {
      prdGuard.warnPrdMissing('Vnet', this.name, 'VNet flow logs', 'flowLog');
      return undefined;
    }
    const { trafficAnalytics } = flowLog;
    // Region code as Azure names it (`southeastasia`), from the VNet itself rather than the caller's spelling.
    const region = vnet.location.apply((l) => toRegionCode(l ?? azureEnv.currentRegionName));

    return new network.FlowLog(
      `${this.name}-flowlog`,
      {
        // Azure auto-creates one watcher per region as `NetworkWatcher_<location>` in `NetworkWatcherRG`.
        networkWatcherName: flowLog.networkWatcher?.name ?? pulumi.interpolate`NetworkWatcher_${region}`,
        resourceGroupName: flowLog.networkWatcher?.resourceGroupName ?? 'NetworkWatcherRG',
        location: region,
        targetResourceId: vnet.id,
        storageId: flowLog.storageAccountId,
        enabled: true,
        retentionPolicy: { enabled: true, days: flowLog.retentionDays ?? 90 },
        flowAnalyticsConfiguration: trafficAnalytics
          ? {
              networkWatcherFlowAnalyticsConfiguration: {
                enabled: true,
                workspaceResourceId: trafficAnalytics.workspace.id,
                workspaceId: trafficAnalytics.workspace.customerId,
                workspaceRegion: trafficAnalytics.workspace.location
                  ? pulumi.output(trafficAnalytics.workspace.location).apply(toRegionCode)
                  : region,
                trafficAnalyticsInterval: trafficAnalytics.intervalInMinutes ?? 60,
              },
            }
          : undefined,
      },
      { ...this.childOpts, dependsOn: vnet, deletedWith: vnet, parent: this },
    );
  }

  private createPeering(vnet: network.VirtualNetwork) {
    const {
      vnet: { peeringCreate },
    } = this.args;
    if (!peeringCreate) return undefined;

    return new NetworkPeering(
      `${this.name}-peering`,
      {
        ...peeringCreate,
        firstVnet: {
          id: vnet.id,
          resourceName: vnet.name,
          resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
        },
        secondVnet: peeringCreate.vnet,
      },
      { ...this.childOpts, dependsOn: vnet, parent: this },
    );
  }

  private createPrivateZonesLinks(vnet: network.VirtualNetwork) {
    const {
      vnet: { privateZonesLinks },
    } = this.args;
    if (!privateZonesLinks) return undefined;
    return pulumi.output(privateZonesLinks).apply((links) =>
      links.map((pz) => {
        const info = rsHelpers.getRsInfoFromId(pz.id);
        return new privateDns.VirtualNetworkLink(
          `${this.name}-${info.resourceName}`.substring(0, 55),
          {
            privateZoneName: info.resourceName,
            resourceGroupName: info.resourceGroupName,
            location: 'global',
            registrationEnabled: false,
            virtualNetwork: { id: vnet.id },
          },
          { ...this.childOpts, dependsOn: vnet, deletedWith: vnet, parent: this },
        );
      }),
    );
  }
}
