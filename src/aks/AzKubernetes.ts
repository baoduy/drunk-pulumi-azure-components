import * as ccs from '@pulumi/azure-native/containerservice';
import * as inputs from '@pulumi/azure-native/types/input';
import * as pulumi from '@pulumi/pulumi';
import * as types from '../types';
import * as mid from '@pulumi/azure-native/managedidentity';
import * as resources from '@pulumi/azure-native/resources';

import { AppRegistration, AzRole, GroupRole, RoleAssignment, rsRoleDefinitions, UserAssignedIdentity } from '../azAd';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { azureEnv, computeHelper, prdGuard, rsHelpers, zoneHelper } from '../helpers';

import { DiskEncryptionSet } from '../vm';
import { SshGenerator } from '../common';
import { ArgoCDExtensionArgs, createArgoCDExtension, getAksClusterOutput } from './helpers';
import { getPrivateRecordSetOutput } from '../vnet/helpers';
import * as azAd from '@pulumi/azuread';
import { AKS_AUTOMATIC_API_VERSION, automaticUpgradeProfile, checkAutomaticArgs } from './automatic';

type AgentPoolProfile = inputs.containerservice.ManagedClusterAgentPoolProfileArgs & {
  vmSize?: pulumi.Input<string>;
  vnetSubnetID: pulumi.Input<string>;
  enableEncryptionAtHost: pulumi.Input<boolean>;
  osDiskSizeGB: pulumi.Input<number>;
  retainOnDelete?: boolean;
} & { name: string };

type LegacyMaintenanceArgs = Pick<ccs.MaintenanceConfigurationArgs, 'timeInWeek' | 'notAllowedTime'>;

type AutoUpgradeScheduleArgs = inputs.containerservice.MaintenanceWindowArgs & {
  configName?: pulumi.Input<string>;
};

type MaintenanceArgs =
  | LegacyMaintenanceArgs
  | { default?: LegacyMaintenanceArgs; autoUpgrade?: AutoUpgradeScheduleArgs; nodeOS?: AutoUpgradeScheduleArgs };

const isLegacyMaintenanceArgs = (maintenance: MaintenanceArgs | undefined): maintenance is LegacyMaintenanceArgs => {
  if (!maintenance) return false;
  return 'timeInWeek' in maintenance || 'notAllowedTime' in maintenance;
};

const getDefaultMaintenanceArgs = (maintenance: MaintenanceArgs | undefined): LegacyMaintenanceArgs | undefined => {
  if (!maintenance) return undefined;
  if (isLegacyMaintenanceArgs(maintenance)) return maintenance;
  return maintenance.default;
};

const getAutoUpgradeWindow = (maintenance: MaintenanceArgs | undefined): AutoUpgradeScheduleArgs | undefined => {
  if (!maintenance || isLegacyMaintenanceArgs(maintenance)) return undefined;
  return maintenance.autoUpgrade;
};

const getNodeOSWindow = (maintenance: MaintenanceArgs | undefined): AutoUpgradeScheduleArgs | undefined => {
  if (!maintenance || isLegacyMaintenanceArgs(maintenance)) return undefined;
  return maintenance.nodeOS;
};

/** What the component reads from its cluster once created: a Base `ManagedCluster` or an Automatic generic resource. */
type AksCluster = {
  resource: pulumi.CustomResource & { name: pulumi.Output<string> };
  id: pulumi.Output<string>;
  name: pulumi.Output<string>;
  systemIdentityId: pulumi.Output<string>;
  oidcIssuerProfile: ccs.ManagedCluster['oidcIssuerProfile'];
  nodeResourceGroup: ccs.ManagedCluster['nodeResourceGroup'];
  privateFQDN: ccs.ManagedCluster['privateFQDN'];
  addonProfiles: ccs.ManagedCluster['addonProfiles'];
};

export interface AzKubernetesArgs
  extends
    CommonBaseArgs,
    types.WithDiagnosticLogs,
    types.WithEncryptionEnabler,
    types.WithGroupRolesArgs,
    types.WithUserAssignedIdentity,
    types.WithDiskEncryptSet,
    Partial<
      Pick<
        ccs.ManagedClusterArgs,
        'dnsPrefix' | 'supportPlan' | 'autoScalerProfile' | 'autoUpgradeProfile' | 'storageProfile'
      >
    > {
  sku?: {
    /**
     * The cluster SKU name. Left out, it resolves to `Automatic` in a prd stack and to `Base` in every other stack; a
     * given name always wins. An `Automatic` cluster needs the three `network` subnet IDs and takes no node pool.
     *
     * Warning: removing `sku.name` from an existing prd stack requests Automatic. Azure cannot migrate a Base cluster to
     * Automatic, so keep `sku.name: 'Base'` on every existing prd cluster.
     */
    name?: ccs.ManagedClusterSKUName;
    tier?: ccs.ManagedClusterSKUTier;
  };
  nodeResourceGroup?: pulumi.Input<string>;
  namespaces?: Record<string, ccs.NamespaceArgs['properties']>;
  /**
   * This only allows when cluster creating. For additional agent pool after cluster created please use extraAgentPools.
   * Required for a `Base` cluster (an empty list is sent as is); an `Automatic` cluster takes none.
   */
  agentPoolProfiles?: AgentPoolProfile[];
  extraAgentPoolProfiles?: AgentPoolProfile[];
  attachToAcr?: types.ResourceInputs;
  extensions?: {
    argoCd?: Omit<ArgoCDExtensionArgs, 'aks' | 'identity' | 'rsGroup'>;
  };
  features: {
    enablePrivateCluster: boolean;
    enablePrivateClusterPublicFQDN?: boolean;
    enableVerticalPodAutoscaler?: boolean;
    /** KEDA (Kubernetes Event-driven Autoscaling) settings for the workload auto-scaler profile. */
    enableKeda?: boolean;
    /** Enable workload identity and OIDC issuer for the AKS cluster */
    enableWorkloadIdentity?: boolean;
    enableAzurePolicy?: boolean;
    enableAzureKeyVault?: boolean;
    enableNodeAutoProvisioning?: boolean;
    /**
     * AKS cost analysis add-on. Off by default; a prd stack without it logs a warning.
     * Needs the `Standard` or `Premium` tier: on the `Free` tier it is skipped with a warning.
     */
    enableCostAnalysis?: boolean;
  };

  network?: Omit<
    inputs.containerservice.ContainerServiceNetworkProfileArgs,
    'networkMode' | 'networkPolicy' | 'networkPlugin' | 'loadBalancerSku' | 'loadBalancerProfile'
  > & {
    networkPolicy?: ccs.NetworkPolicy;
    networkDataplane?: ccs.NetworkDataplane;
    outboundType?: ccs.OutboundType;
    loadBalancerProfile?: inputs.containerservice.ManagedClusterLoadBalancerProfileArgs & {
      backendPoolType?: ccs.BackendPoolType;
    };
    /** Link the private DNS of AKS to these VNets */
    extraPrivateDnsVnets?: types.ResourceInputs[];
    authorizedIPRanges?: pulumi.Input<string>[];
    virtualHostSubnetName?: pulumi.Input<string>;
    /** `Automatic` only, and required there: the API server subnet (at least /28, delegated to `Microsoft.ContainerService/managedClusters`). Its VNet scopes the cluster identity's `Network Contributor` grant. */
    apiServerSubnetId?: pulumi.Input<string>;
    /** `Automatic` only, and required there: the subnet of the AKS-managed system nodes (at least /26), in the same VNet. */
    systemNodeSubnetId?: pulumi.Input<string>;
    /** `Automatic` only, and required there: the subnet of the auto-provisioned workload nodes, in the same VNet. */
    workloadNodeSubnetId?: pulumi.Input<string>;
  };
  maintenance?: MaintenanceArgs;
  logWorkspace?: types.ResourceInputs & {
    defenderEnabled?: boolean;
  };
  /** An existing storage account that receives the cluster's resource logs. It must be in the same region as the cluster. */
  logStorage?: types.ResourceInputs;
  /** Members of the cluster's own admin/contributor/readOnly groups. They are never linked to the env `groupRoles`. */
  groupMembers?: types.GroupMembersArgs<types.GroupRoleTypes | 'admin'>;
}

export class AzKubernetes extends BaseResourceComponent<AzKubernetesArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;
  public readonly namespaces: Record<string, types.ResourceOutputs>;
  public readonly privateDnsZone?: types.ResourceOutputs;
  public readonly privateIpAddress?: pulumi.Output<string | undefined>;
  public readonly azAppIdentity: ReturnType<AppRegistration['getOutputs']>;
  public readonly keyVaultSecretProviderIdentity?: types.IdentityOutputs;
  public readonly kubeletIdentity?: types.IdentityOutputs;
  public readonly systemIdentityId?: pulumi.Output<string>;
  public readonly oidcIssuerUrl?: pulumi.Output<string>;
  public readonly groups: types.GroupRoleOutputTypes;
  public readonly adminGroup: types.AsOutput<types.GroupRoleOutput>;
  private readonly skuName: ccs.ManagedClusterSKUName;

  constructor(name: string, args: AzKubernetesArgs, opts?: pulumi.ComponentResourceOptions) {
    super('AzKubernetes', name, args, opts);

    // Every refusal runs before the first child resource registers.
    this.skuName =
      args.sku?.name ?? (azureEnv.isPrd ? ccs.ManagedClusterSKUName.Automatic : ccs.ManagedClusterSKUName.Base);
    const automatic = this.skuName === ccs.ManagedClusterSKUName.Automatic ? checkAutomaticArgs(name, args) : undefined;
    if (!automatic && !args.agentPoolProfiles) {
      throw new Error(
        `AzKubernetes '${name}' is a Base cluster: \`agentPoolProfiles\` is required. Give the node pools, or an empty list for an existing cluster.`,
      );
    }

    ({ groups: this.groups, adminGroup: this.adminGroup } = this.createAksGroupRoles());
    const app = this.createIdentity();
    const cluster = this.createCluster(app, automatic);
    this.createExtraAgentPoolProfiles(cluster);
    this.createMaintenance(cluster);
    this.createExtensions(cluster, app);

    const nss = this.createNameSpaces(cluster);
    this.namespaces = rsHelpers.dictReduce(nss, (n, ns) => ({
      id: ns.id,
      resourceName: ns.name.apply((n) => n!),
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    }));

    const privateDns = this.getPrivateDNSZone(cluster);
    this.privateDnsZone = privateDns?.privateZone;
    this.privateIpAddress = privateDns?.privateIpAddress;

    this.azAppIdentity = app.getOutputs();
    this.id = cluster.id;
    this.resourceName = cluster.name;

    this.systemIdentityId = cluster.systemIdentityId;
    this.keyVaultSecretProviderIdentity = args.features.enableAzureKeyVault
      ? cluster.addonProfiles.apply((aa) => ({
          id: aa!.azureKeyvaultSecretsProvider.identity.resourceId!,
          clientId: aa!.azureKeyvaultSecretsProvider.identity.clientId!,
          objectId: aa!.azureKeyvaultSecretsProvider.identity.objectId!,
        }))
      : undefined;
    this.kubeletIdentity = this.getExtraAksOutputs(cluster);
    this.oidcIssuerUrl =
      args.features?.enableWorkloadIdentity || automatic
        ? cluster.oidcIssuerProfile.apply((o) => o?.issuerURL!)
        : undefined;

    this.assignPermission(cluster);
    this.assignGroupRoles(cluster);
    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs & {
    namespaces: Record<string, types.ResourceOutputs>;
    privateDnsZone?: types.ResourceOutputs;
    privateIpAddress?: pulumi.Output<string | undefined>;
    azAppIdentity: ReturnType<AppRegistration['getOutputs']>;
    keyVaultSecretProviderIdentity?: types.IdentityOutputs;
    kubeletIdentity?: types.IdentityOutputs;
    systemIdentityId?: pulumi.Output<string>;
    oidcIssuerUrl?: pulumi.Output<string>;
    groups: types.GroupRoleOutputTypes;
    adminGroup: types.AsOutput<types.GroupRoleOutput>;
  } {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),

      namespaces: this.namespaces,
      privateDnsZone: this.privateDnsZone,
      privateIpAddress: this.privateIpAddress,
      azAppIdentity: this.azAppIdentity,
      keyVaultSecretProviderIdentity: this.keyVaultSecretProviderIdentity,
      kubeletIdentity: this.kubeletIdentity,
      systemIdentityId: this.systemIdentityId,
      oidcIssuerUrl: this.oidcIssuerUrl,
      groups: this.groups,
      adminGroup: this.adminGroup,
    };
  }

  private createIdentity() {
    const { rsGroup, vaultInfo, groupRoles, extensions } = this.args;

    return new AppRegistration(
      `${this.name}-identity`,
      {
        web: {
          redirectUris: extensions?.argoCd
            ? [pulumi.interpolate`https://${extensions?.argoCd.argoCdDomain}/auth/callback`]
            : undefined,
        },
        vaultInfo,
        //memberof: groupRoles ? [groupRoles.readOnly] : undefined,
        enableClientSecret: true,
        servicePrincipal: {
          enable: true,
          appRoleAssignmentRequired: true,
          assignedGroupIds: groupRoles ? [groupRoles.readOnly.objectId] : undefined,
        },
        roleAssignments: [
          {
            scope: rsHelpers.getRsGroupIdFrom(rsGroup),
            roleName: 'Reader',
            description: 'Allows AKS have read access to the resource group',
          },
        ],
        optionalClaims: extensions?.argoCd ? { enableGroup: true, accessTokens: ['email'] } : undefined,
      },
      { ...this.childOpts, parent: this },
    );
  }

  /** Cost analysis needs a paid tier: Azure rejects it on `Free`, so it is skipped there with a warning. */
  private getMetricsProfile(tier: ccs.ManagedClusterSKUTier) {
    if (!this.args.features?.enableCostAnalysis) {
      prdGuard.warnPrdMissing('AzKubernetes', this.name, 'cost analysis', 'features.enableCostAnalysis');
      return undefined;
    }
    if (tier === ccs.ManagedClusterSKUTier.Free) {
      pulumi.log.warn(
        `AzKubernetes '${this.name}' is on the Free tier, so \`features.enableCostAnalysis\` is skipped. Use the Standard or Premium tier.`,
      );
      return undefined;
    }
    return { costAnalysis: { enabled: true } };
  }

  private createUserNameAndSshKeys() {
    const { vaultInfo } = this.args;
    const userName = this.createRandomString({ type: 'string', length: 8, vaultInfo }).value.apply((v) =>
      `${this.name}-admin-${v}`.substring(0, 32),
    );
    const password = this.createPassword({ length: 50 }).value;

    const ssh = new SshGenerator(
      `${this.name}-ssh`,
      {
        vaultInfo,
        password,
      },
      { ...this.childOpts, parent: this },
    );

    return { userName, sshPublicKey: ssh.publicKey };
  }

  private createDiskEncryptionSet() {
    const { rsGroup, enableEncryption, features, diskEncryptionSet, groupRoles, defaultUAssignedId, vaultInfo } =
      this.args;
    if (!enableEncryption || features.enableNodeAutoProvisioning === true) return undefined;
    if (diskEncryptionSet) return diskEncryptionSet;

    return new DiskEncryptionSet(
      `${this.name}-disk-encryption-set`,
      {
        rsGroup,
        vaultInfo,
        defaultUAssignedId,
        groupRoles,
        enableResourceIdentity: true,
        encryptionType: 'EncryptionAtRestWithPlatformAndCustomerKeys',
      },
      { ...this.childOpts, parent: this },
    ).getOutputs();
  }

  /**
   * One Entra group per access tier for this cluster, so access is "add someone to a group"
   * rather than "assign a role by hand".
   *
   * `GroupRole` mints contributor -> readOnly with the house `ROL <stack> <name>` naming; the
   * cluster's own admin `AzRole` is nested into contributor, so each tier inherits the one below it.
   * Admin is granted in-cluster through `aadProfile.adminGroupObjectIDs`; the other two get Azure
   * roles in `assignGroupRoles` once the cluster exists.
   */
  private createAksGroupRoles() {
    const n = this.name.toUpperCase().includes('AKS') ? this.name : `${this.name}-AKS`;
    const { groupMembers } = this.args;
    const groups = new GroupRole(
      n,
      {
        preventDuplicateNames: true,
        contributor: {
          members: groupMembers?.contributor,
          description: `Write access to cluster ${this.name}: changes core Kubernetes objects and secrets. Member of the cluster readOnly group.`,
        },
        readOnly: {
          members: groupMembers?.readOnly,
          description: `Read-only access to cluster ${this.name}: views Kubernetes objects.`,
        },
      },
      { ...this.childOpts, parent: this },
    );

    // The cluster's own admin group, named as before GroupRole so the live `ROL <stack> AKS-ADMIN` is kept.
    // The alias covers stacks deployed while it briefly lived inside `groups`.
    const admin = new AzRole(
      `${n}-ADMIN`,
      {
        preventDuplicateNames: true,
        description: `The Admin Group for AKS Cluster ${this.name}`,
        members: groupMembers?.admin,
      },
      { ...this.childOpts, parent: this, aliases: [{ parent: groups }] },
    );
    new azAd.GroupMember(
      `${n}-admin2contributor`,
      { groupObjectId: groups.contributor.objectId, memberObjectId: admin.group.objectId },
      { dependsOn: admin, parent: this, retainOnDelete: true, aliases: [{ parent: groups }] },
    );

    return { groups: groups.getOutputs(), adminGroup: admin.getOutputs() };
  }

  /**
   * The Azure roles behind the contributor and read-only groups, scoped to this cluster only.
   *
   * The role names come from `rsRoleDefinitions.aks`, the same map `RsGroup` uses for the
   * org-wide groups, so both move together. Admin is absent on purpose - `adminGroupObjectIDs`
   * already makes it cluster-admin inside Kubernetes.
   */
  private assignGroupRoles(aks: AksCluster) {
    const tiers = [
      { tier: 'readonly', group: this.groups.readOnly, roles: rsRoleDefinitions.aks.readOnly },
      { tier: 'contributor', group: this.groups.contributor, roles: rsRoleDefinitions.aks.contributor },
    ];

    tiers.forEach(({ tier, group, roles }) =>
      roles.forEach(
        (roleName) =>
          new RoleAssignment(
            `${this.name}-${tier}-${roleName.toLowerCase().replace(/\s+/g, '-')}`,
            {
              principalId: group.objectId,
              principalType: 'Group',
              roleName,
              scope: aks.id,
            },
            { dependsOn: aks.resource, deletedWith: aks.resource, parent: this },
          ),
      ),
    );
  }

  // NAP defaults on (mode: 'Auto') only when the engineer set no preference, no declared pool
  // (cluster-created or extra) autoscales (an autoscaling pool is an engineer-supplied value the
  // default must not reshape — Azure rejects mode: 'Auto' next to an autoscaling agent pool), and
  // no disk-encryption set is in play (Azure also rejects mode: 'Auto' alongside
  // diskEncryptionSetID: azure/aks#5345). An explicit engineer preference is always honoured
  // verbatim, either way. `enableAutoScaling` is pulumi.Input<boolean>, so a non-literal value
  // (an Output) can't be compared `=== true`/`=== false` — treat anything but a known `false` as
  // "can't tell it doesn't autoscale", which suppresses the default rather than misapply it.
  private getNodeProvisioningProfile(hasDiskEncryptionSet: boolean) {
    const { features, agentPoolProfiles, extraAgentPoolProfiles } = this.args;
    if (features?.enableNodeAutoProvisioning === true)
      return { defaultNodePools: 'Auto' as const, mode: 'Auto' as const };

    const autoScales = (pool: AgentPoolProfile) =>
      pool.enableAutoScaling !== undefined && pool.enableAutoScaling !== false;
    const hasAutoScalingPool = [...(agentPoolProfiles ?? []), ...(extraAgentPoolProfiles ?? [])].some(autoScales);
    if (features?.enableNodeAutoProvisioning === false || hasAutoScalingPool || hasDiskEncryptionSet) return undefined;
    return { defaultNodePools: 'None' as const, mode: 'Auto' as const };
  }

  // An explicit tier always wins. Otherwise PRD and every Automatic cluster (Azure preconfigures
  // Automatic to Standard) get the Standard (SLA-backed) tier, and everything else gets Free.
  private getDefaultSkuTier() {
    return azureEnv.isPrd || this.skuName === ccs.ManagedClusterSKUName.Automatic
      ? ccs.ManagedClusterSKUTier.Standard
      : ccs.ManagedClusterSKUTier.Free;
  }

  // platform limit: ccs.ResourceIdentityType has no SystemAssigned_UserAssigned, so with both set the
  // system identity wins — systemIdentityId and the role grants in assignPermission() need its principalId.
  private getIdentity() {
    const { enableResourceIdentity, defaultUAssignedId } = this.args;
    if (!enableResourceIdentity && !defaultUAssignedId) return undefined;
    return {
      type: enableResourceIdentity ? ccs.ResourceIdentityType.SystemAssigned : ccs.ResourceIdentityType.UserAssigned,
      userAssignedIdentities: !enableResourceIdentity && defaultUAssignedId ? [defaultUAssignedId.id] : undefined,
    };
  }

  private createCluster(appID: AppRegistration, automatic?: ReturnType<typeof checkAutomaticArgs>): AksCluster {
    const {
      rsGroup,
      vaultInfo,
      groupRoles,
      defaultUAssignedId,
      enableEncryption,
      enableResourceIdentity,
      nodeResourceGroup,
      features,
      network,
      logWorkspace,
      logStorage,
      logCategories,
      metricCategories,
      sku,
      autoScalerProfile,
      extraAgentPoolProfiles,
      agentPoolProfiles,
      attachToAcr,
      maintenance,
      namespaces,
      ...props
    } = this.args;
    const nodeRg = nodeResourceGroup ?? pulumi.interpolate`${rsGroup.resourceGroupName}-nodes`;
    const login = this.createUserNameAndSshKeys();
    const diskEncryptionSet = this.createDiskEncryptionSet();

    // Add default zones for PRD environment to agent pools
    const poolsWithZones = (agentPoolProfiles ?? []).map((pool) => ({
      ...pool,
      vmSize: pool.vmSize ?? computeHelper.DEFAULT_ARM_VM_SIZE,
      securityProfile: pool.securityProfile ?? { enableSecureBoot: true, enableVTPM: true },
      availabilityZones: zoneHelper.getDefaultZones(pool.availabilityZones),
    }));

    const nodeProvisioningProfile = this.getNodeProvisioningProfile(Boolean(diskEncryptionSet));

    const tier = sku?.tier ?? this.getDefaultSkuTier();
    const metricsProfile = this.getMetricsProfile(tier);

    // The three subnet IDs are Automatic-only inputs and never reach a Base `networkProfile`.
    const { apiServerSubnetId, systemNodeSubnetId, workloadNodeSubnetId, ...networkArgs } = network ?? {};

    const clusterArgs: ccs.ManagedClusterArgs = {
      ...props,
      ...rsGroup,
      sku: { ...sku, name: this.skuName, tier },
      metricsProfile,
      aadProfile: groupRoles
        ? {
            enableAzureRBAC: true,
            managed: true,
            adminGroupObjectIDs: [this.adminGroup.objectId],
            tenantID: azureEnv.tenantId,
          }
        : undefined,

      addonProfiles: {
        azureKeyvaultSecretsProvider: {
          config: features?.enableAzureKeyVault
            ? {
                enableSecretRotation: 'true',
              }
            : undefined,
          enabled: Boolean(features?.enableAzureKeyVault),
        },

        azurePolicy: { enabled: features?.enableAzurePolicy ?? azureEnv.isPrd },
        kubeDashboard: { enabled: false },
        httpApplicationRouting: { enabled: false },
        aciConnectorLinux: {
          enabled: Boolean(network?.virtualHostSubnetName),
          config: network?.virtualHostSubnetName ? { SubnetName: network.virtualHostSubnetName } : undefined,
        },
        // ingressApplicationGateway: {
        //   enabled: Boolean(addon.applicationGateway),
        //   config: addon.applicationGateway
        //     ? {
        //         gatewayName: `${name}-gateway`,
        //         subnetId: addon.applicationGateway.gatewaySubnetId,
        //       }
        //     : undefined,
        // },
        omsAgent: {
          enabled: Boolean(logWorkspace?.id),
          config: logWorkspace?.id
            ? {
                logAnalyticsWorkspaceResourceID: logWorkspace.id,
              }
            : undefined,
        },
      },

      apiServerAccessProfile: {
        authorizedIPRanges: features?.enablePrivateCluster ? undefined : (network?.authorizedIPRanges ?? []),
        disableRunCommand: true,
        enablePrivateCluster: features?.enablePrivateCluster,
        //TODO: to make the life simple we enable this to allows IP DNS query from public internet.
        enablePrivateClusterPublicFQDN: features?.enablePrivateClusterPublicFQDN ?? true,
        privateDNSZone: features?.enablePrivateCluster ? 'system' : undefined,
        //privateDNSZone: privateDnsZone?.id,
      },

      nodeProvisioningProfile,

      // Cluster-autoscaler tuning is meaningless once NAP owns provisioning — suppress the
      // default when NAP is on and the engineer supplied no autoScalerProfile of their own.
      // An engineer-supplied autoScalerProfile is always passed through verbatim.
      autoScalerProfile:
        autoScalerProfile ??
        (nodeProvisioningProfile
          ? undefined
          : {
              balanceSimilarNodeGroups: 'false',
              expander: 'random',
              maxEmptyBulkDelete: '10',
              maxGracefulTerminationSec: '600',
              maxNodeProvisionTime: '15m',
              maxTotalUnreadyPercentage: '45',
              newPodScaleUpDelay: '0s',
              okTotalUnreadyCount: '3',
              scaleDownDelayAfterAdd: '10m',
              scaleDownDelayAfterDelete: '10s',
              scaleDownDelayAfterFailure: '3m',
              scaleDownUnneededTime: '10m',
              scaleDownUnreadyTime: '20m',
              scaleDownUtilizationThreshold: '0.5',
              scanInterval: '10s',
              skipNodesWithLocalStorage: 'false',
              skipNodesWithSystemPods: 'true',
            }),
      agentPoolProfiles: poolsWithZones,

      autoUpgradeProfile: props.autoUpgradeProfile ?? {
        nodeOSUpgradeChannel: ccs.NodeOSUpgradeChannel.NodeImage,
        upgradeChannel: ccs.UpgradeChannel.Stable,
      },

      disableLocalAccounts: true,
      diskEncryptionSetID: diskEncryptionSet?.id,
      dnsPrefix: props.dnsPrefix ?? `${azureEnv.currentEnv}-${this.name}`,
      enableRBAC: true,

      identity: this.getIdentity(),

      //identityProfile: {},

      linuxProfile: {
        adminUsername: login.userName,
        ssh: { publicKeys: [{ keyData: login.sshPublicKey }] },
      },

      networkProfile: {
        ...networkArgs,
        //networkMode: ccs.NetworkMode.Transparent,
        networkPlugin: ccs.NetworkPlugin.Azure,
        networkPolicy: network?.networkPolicy ?? ccs.NetworkPolicy.Cilium,
        networkDataplane: network?.networkDataplane ?? ccs.NetworkDataplane.Cilium,
        networkPluginMode: ccs.NetworkPluginMode.Overlay,

        loadBalancerSku: ccs.LoadBalancerSku.Standard,
        outboundType: network?.outboundType ?? ccs.OutboundType.UserDefinedRouting,
      },

      nodeResourceGroup: nodeRg,
      oidcIssuerProfile: { enabled: Boolean(features?.enableWorkloadIdentity) },

      securityProfile: {
        // Defender for Containers: an explicit flag always wins; when absent it defaults on in PRD
        // whenever a log workspace is given.
        defender: Boolean(logWorkspace?.defenderEnabled ?? (azureEnv.isPrd && logWorkspace?.id))
          ? {
              logAnalyticsWorkspaceResourceId: logWorkspace?.id,
              securityMonitoring: { enabled: true },
            }
          : undefined,
        imageCleaner: { enabled: true, intervalHours: 24 },
        workloadIdentity: {
          enabled: Boolean(features?.enableWorkloadIdentity),
        },
      },

      servicePrincipalProfile: {
        clientId: appID.clientId,
        secret: appID.clientSecret,
      },

      windowsProfile: undefined,
      workloadAutoScalerProfile: {
        verticalPodAutoscaler: {
          enabled: features?.enableVerticalPodAutoscaler || false,
        },
        keda: { enabled: features?.enableKeda || false },
      },

      //azureMonitorProfile: { metrics: { enabled } },
      //Refer here for details https://learn.microsoft.com/en-us/azure/aks/use-managed-identity
      //enablePodSecurityPolicy: true,
    };

    const cluster = automatic
      ? this.createAutomaticCluster(clusterArgs, automatic)
      : toAksCluster(
          new ccs.ManagedCluster(this.name, clusterArgs, {
            ...this.childOpts,
            ignoreChanges: ['agentPoolProfiles', ...(this?.opts?.ignoreChanges || [])],
            dependsOn: appID,
            parent: this,
          }),
        );

    this.createDiagnosticSetting(
      `${this.name}-diag`,
      cluster.id,
      ['kube-audit-admin', 'guard', 'cluster-autoscaler'],
      this.args,
    );
    return cluster;
  }

  /**
   * An AKS Automatic cluster: the generic resource on Azure API `AKS_AUTOMATIC_API_VERSION`, in the caller's three
   * subnets, signed in with its own user-assigned identity. That identity holds `Network Contributor` on the API server
   * subnet's VNet only, granted before the cluster is created. The Automatic settings replace the Base ones; every
   * other property is the Base default.
   */
  private createAutomaticCluster(
    base: ccs.ManagedClusterArgs,
    { vnetId }: ReturnType<typeof checkAutomaticArgs>,
  ): AksCluster {
    const { rsGroup, network, autoUpgradeProfile } = this.args;
    const identity = new UserAssignedIdentity(
      `${this.name}-cluster-identity`,
      { rsGroup },
      { ...this.childOpts, parent: this },
    );
    const grant = this.roleAssignment({
      roleName: 'Network Contributor',
      principalId: identity.principalId,
      principalType: 'ServicePrincipal',
      scope: vnetId,
    });

    const properties = {
      metricsProfile: base.metricsProfile,
      aadProfile: base.aadProfile ?? { enableAzureRBAC: true, managed: true, tenantID: azureEnv.tenantId },
      addonProfiles: base.addonProfiles,
      apiServerAccessProfile: pulumi.output(base.apiServerAccessProfile).apply((p) => ({
        ...p,
        enableVnetIntegration: true,
        subnetId: network!.apiServerSubnetId,
      })),
      hostedSystemProfile: {
        enabled: true,
        systemNodeSubnetID: network!.systemNodeSubnetId,
        nodeSubnetID: network!.workloadNodeSubnetId,
      },
      nodeProvisioningProfile: { mode: 'Auto' },
      autoScalerProfile: base.autoScalerProfile,
      autoUpgradeProfile: automaticUpgradeProfile(autoUpgradeProfile),
      disableLocalAccounts: base.disableLocalAccounts,
      dnsPrefix: base.dnsPrefix,
      enableRBAC: base.enableRBAC,
      linuxProfile: base.linuxProfile,
      networkProfile: base.networkProfile,
      nodeResourceGroup: base.nodeResourceGroup,
      oidcIssuerProfile: { enabled: true },
      securityProfile: pulumi
        .output(base.securityProfile)
        .apply((p) => ({ ...p, workloadIdentity: { enabled: true } })),
      storageProfile: base.storageProfile,
      supportPlan: base.supportPlan,
      workloadAutoScalerProfile: { keda: { enabled: true }, verticalPodAutoscaler: { enabled: true } },
    };

    const cluster = new resources.Resource(
      this.name,
      {
        resourceGroupName: base.resourceGroupName,
        location: base.location,
        apiVersion: AKS_AUTOMATIC_API_VERSION,
        resourceProviderNamespace: 'Microsoft.ContainerService',
        parentResourcePath: '',
        resourceType: 'managedClusters',
        sku: base.sku,
        identity: { type: resources.ResourceIdentityType.UserAssigned, userAssignedIdentities: [identity.id] },
        properties,
      },
      { ...this.childOpts, dependsOn: grant, parent: this },
    );

    const clusterProperties = cluster.properties;
    return {
      resource: cluster,
      id: cluster.id,
      name: cluster.name,
      systemIdentityId: identity.principalId,
      oidcIssuerProfile: clusterProperties.apply((p) => p?.oidcIssuerProfile),
      nodeResourceGroup: clusterProperties.apply((p) => p?.nodeResourceGroup),
      privateFQDN: clusterProperties.apply((p): string => p?.privateFQDN),
      addonProfiles: clusterProperties.apply((p) => p?.addonProfiles),
    };
  }

  private createExtraAgentPoolProfiles(aks: AksCluster) {
    const { rsGroup, extraAgentPoolProfiles } = this.args;
    if (!extraAgentPoolProfiles || extraAgentPoolProfiles.length === 0) return;

    return extraAgentPoolProfiles.map(
      (profile) =>
        new ccs.AgentPool(
          `${this.name}-${profile.name}`,
          {
            ...rsGroup,
            ...profile,
            vmSize: profile.vmSize ?? computeHelper.DEFAULT_ARM_VM_SIZE,
            securityProfile: profile.securityProfile ?? { enableSecureBoot: true, enableVTPM: true },
            availabilityZones: zoneHelper.getDefaultZones(profile.availabilityZones),
            resourceName: aks.name,
            agentPoolName: profile.name,
          },
          { dependsOn: aks.resource, retainOnDelete: profile.retainOnDelete, parent: this },
        ),
    );
  }

  private createNameSpaces(aks: AksCluster) {
    const { rsGroup, namespaces } = this.args;
    if (!namespaces) return {} as Record<string, ccs.Namespace>;

    return rsHelpers.dictReduce(
      namespaces,
      (n, props) =>
        new ccs.Namespace(
          `${this.name}-ns-${n}`,
          {
            ...rsGroup,
            resourceName: aks.name,
            namespaceName: n,
            properties: props,
          },
          { dependsOn: aks.resource, parent: this, retainOnDelete: true },
        ),
    );
  }

  private createMaintenance(aks: AksCluster) {
    const { rsGroup, maintenance } = this.args;
    const defaultMaintenanceArgs = getDefaultMaintenanceArgs(maintenance);
    const autoUpgradeWindow = getAutoUpgradeWindow(maintenance) ?? this.getDefaultAutoUpgradeWindow();
    const nodeOSWindow = getNodeOSWindow(maintenance) ?? this.getDefaultAutoUpgradeWindow();

    const defaultMaintenance = new ccs.MaintenanceConfiguration(
      `${this.name}-MaintenanceConfiguration`,
      {
        ...rsGroup,
        configName: 'default',
        resourceName: aks.name,
        timeInWeek: defaultMaintenanceArgs?.timeInWeek ?? [
          {
            day: ccs.WeekDay.Sunday,
            hourSlots: [0, 23],
          },
        ],
        notAllowedTime: defaultMaintenanceArgs?.notAllowedTime,
      },
      { dependsOn: aks.resource, deletedWith: aks.resource, deleteBeforeReplace: true, parent: this },
    );

    const autoUpgradeMaintenance = new ccs.MaintenanceConfiguration(
      `${this.name}-AutoUpgradeSchedule`,
      {
        ...rsGroup,
        configName: autoUpgradeWindow.configName ?? 'aksManagedAutoUpgradeSchedule',
        resourceName: aks.name,
        maintenanceWindow: autoUpgradeWindow,
      },
      { dependsOn: aks.resource, deletedWith: aks.resource, deleteBeforeReplace: true, parent: this },
    );

    const nodeOSMaintenance = new ccs.MaintenanceConfiguration(
      `${this.name}-NodeOSUpgradeSchedule`,
      {
        ...rsGroup,
        configName: nodeOSWindow.configName ?? 'aksManagedNodeOSUpgradeSchedule',
        resourceName: aks.name,
        maintenanceWindow: nodeOSWindow,
      },
      { dependsOn: aks.resource, deletedWith: aks.resource, deleteBeforeReplace: true, parent: this },
    );

    return { default: defaultMaintenance, autoUpgrade: autoUpgradeMaintenance, nodeOS: nodeOSMaintenance };
  }

  private createExtensions(aks: AksCluster, identity: AppRegistration) {
    const { extensions, rsGroup, groupRoles } = this.args;
    if (extensions?.argoCd && groupRoles) {
      const { argoCd } = extensions;
      const ext = createArgoCDExtension(
        `${this.name}-argocd`,
        {
          ...argoCd,
          aks: aks.resource,
          rsGroup,
          identity,
        },
        { parent: this, retainOnDelete: true },
      );

      const issuer = aks.oidcIssuerProfile.apply((i) => i?.issuerURL!);
      //ArgoCD Service Accounts Federated Identity Credentials will be created into the AzureAD Identity
      ['argocd-server'].forEach(
        (f) =>
          new azAd.ApplicationFederatedIdentityCredential(
            `${this.name}-federated-${f}`,
            {
              applicationId: identity.applicationId,
              displayName: f,
              description: f,
              issuer: issuer,
              subject: `system:serviceaccount:argocd:${f}`,
              audiences: ['api://AzureADTokenExchange'],
            },
            {
              dependsOn: ext,
              deletedWith: ext,
              parent: this,
            },
          ),
      );
      //Other ArgoCD Service Accounts Federated Identity Credentials will be created into the User Assigned Identity
      ['argocd-repo-server', 'argocd-application-controller'].forEach(
        (f) =>
          new mid.FederatedIdentityCredential(
            `${this.name}-federated-${f}`,
            {
              resourceName: argoCd?.defaultUAssignedId.resourceName!,
              resourceGroupName: argoCd?.defaultUAssignedId.resourceGroupName!,
              federatedIdentityCredentialResourceName: f,
              issuer: issuer,
              subject: `system:serviceaccount:argocd:${f}`,
              audiences: ['api://AzureADTokenExchange'],
            },
            {
              dependsOn: ext,
              deletedWith: ext,
              parent: this,
            },
          ),
      );
    }
  }

  private getExtraAksOutputs(aks: AksCluster) {
    const { rsGroup } = this.args;
    const aksInfo = getAksClusterOutput({ resourceGroupName: rsGroup.resourceGroupName, resourceName: aks.name });
    return aksInfo.properties.identityProfile.apply((p) => ({
      id: p!.kubeletidentity.resourceId!,
      clientId: p!.kubeletidentity.clientId!,
      objectId: p!.kubeletidentity.objectId!,
    }));
  }

  private assignPermission(aks: AksCluster) {
    const { attachToAcr, features, enableResourceIdentity, rsGroup } = this.args;

    if (enableResourceIdentity && this.systemIdentityId) {
      this.addMemberToGroupRole('readOnly', this.systemIdentityId);

      //Allows AKS to have contributor role in the resource group to create resources like load balancer, public IP, etc
      this.roleAssignment({
        principalId: this.systemIdentityId,
        principalType: 'ServicePrincipal',
        roleName: 'Contributor',
        scope: rsHelpers.getRsGroupIdFrom(rsGroup),
      });

      //allows to have contributor role in the node resource group to create managed identity resources
      this.roleAssignment({
        principalId: this.systemIdentityId,
        principalType: 'ServicePrincipal',
        roleName: 'Contributor',
        scope: rsHelpers.getRsGroupIdFrom({ resourceGroupName: aks.nodeResourceGroup.apply((g) => g!) }),
      });
    }

    //Allows AKS key vault provider to read secrets from Key Vault
    if (features.enableAzureKeyVault && this.keyVaultSecretProviderIdentity) {
      this.addMemberToVaultRole('readOnly', this.keyVaultSecretProviderIdentity!.objectId);
    }

    //Allows kubernetes to pull images from ACR
    if (this.kubeletIdentity && attachToAcr) {
      pulumi.output(this.kubeletIdentity!).apply(
        (p) =>
          new RoleAssignment(
            `${this.name}-aks-acr-read`,
            {
              principalId: p!.objectId!,
              principalType: 'ServicePrincipal',
              roleName: 'Container Registry Repository Reader',
              scope: attachToAcr.id,
            },
            { dependsOn: aks.resource, parent: this },
          ),
      );
    }
  }

  private getPrivateDNSZone(aks: AksCluster) {
    const { features } = this.args;
    if (!features.enablePrivateCluster) return undefined;

    const rsGroup = aks.nodeResourceGroup;
    const zoneNames = aks.privateFQDN.apply((fqdn) => {
      const p = fqdn.split('.');
      return { privateClusterName: p[0], privateZoneName: p.slice(1).join('.') };
    });

    const id = pulumi.interpolate`/subscriptions/${azureEnv.subscriptionId}/resourceGroups/${rsGroup}/providers/Microsoft.Network/privateDnsZones/${zoneNames.privateZoneName}`;
    //Get private IpAddress from Private DNS Zone
    const rs = getPrivateRecordSetOutput({
      privateZoneName: zoneNames.privateZoneName,
      resourceGroupName: rsGroup.apply((g) => g!),
      relativeRecordSetName: zoneNames.privateClusterName,
      recordType: 'A',
    });

    return {
      privateZone: {
        id,
        resourceName: zoneNames.privateZoneName,
        resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      },
      privateIpAddress: rs!.aRecords!.apply((ars) => (ars && ars.length > 0 ? ars[0].ipv4Address : undefined)),
    };
  }

  private getDefaultAutoUpgradeWindow(): AutoUpgradeScheduleArgs {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const startDate = tomorrow.toISOString().split('T')[0];
    return {
      schedule: {
        weekly: {
          dayOfWeek: 'Sunday',
          intervalWeeks: 1,
        },
      },
      durationHours: 4,
      utcOffset: '+08:00',
      startTime: '00:00',
      startDate,
    };
  }
}

/** A Base cluster as the component reads it once created. */
const toAksCluster = (cluster: ccs.ManagedCluster): AksCluster => ({
  resource: cluster,
  id: cluster.id,
  name: cluster.name,
  systemIdentityId: cluster.identity.apply((id) => id!.principalId),
  oidcIssuerProfile: cluster.oidcIssuerProfile,
  nodeResourceGroup: cluster.nodeResourceGroup,
  privateFQDN: cluster.privateFQDN,
  addonProfiles: cluster.addonProfiles,
});
