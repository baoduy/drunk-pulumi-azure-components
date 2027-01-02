import * as az from '@pulumi/azure-native';
import * as pulumi from '@pulumi/pulumi';
import { AzRole } from '../azAd/AzRole';
import { rsRoleDefinitions } from '../azAd/helpers/rsRoleDefinition';
import { RoleAssignment } from '../azAd/RoleAssignment';
import { BaseArgs, BaseResourceComponent } from '../base';
import { azureEnv } from '../helpers';
import { StorageAccount, StorageAccountArgs } from '../storage';
import * as types from '../types';
import { PrivateDnsZone, PrivateEndpointType, vnetHelpers } from '../vnet';

/** The AMPLS zones from https://learn.microsoft.com/azure/azure-monitor/logs/private-link-configure. */
// shortcut: privatelink.blob.core.windows.net is left out - it only serves agent solution packs and would sit
// beside the archive's own <account>.privatelink.blob zone; add it if AMA/MMA agents run in these VNets.
const monitorDnsZones = [
  'privatelink.monitor.azure.com',
  'privatelink.oms.opinsights.azure.com',
  'privatelink.ods.opinsights.azure.com',
  'privatelink.agentsvc.azure-automation.net',
];

export interface LogsArgs extends BaseArgs, types.WithResourceGroupInputs {
  retentionInDays?: pulumi.Input<number>;
  /**
   * Private endpoints in `subnetInfo.subnetId`: an Azure Monitor Private Link Scope for the workspace and
   * App Insights, and a blob endpoint for the archive. Query then defaults to private-only while ingestion
   * stays public; the archive takes no internet traffic but still lets trusted Azure services write.
   * `vnetLinks` links every private DNS zone to those VNets as well as the subnet's own.
   */
  privateLink?: PrivateEndpointType;
  /**
   * The `kind` of the workspace and App Insights links in the Private Link Scope. Default `resource`; Azure's API
   * (2023-06-01-preview) rejects a link without one, and names `resource` or `platformMetrics` as the values.
   */
  privateLinkScopedKind?: az.monitor.PrivateLinkScopedResourceArgs['kind'];
  /** Members of the Logs ReadOnly group, the only group allowed to query these logs. */
  groupMembers?: types.GroupMembersArgs<'readOnly'>;

  workspace?: {
    enabled: boolean;
    appInsightEnabled?: boolean;
    /** Default `PerGB2018`; non-PRD is capped at 0.1 GB/day unless `dailyQuotaGb` is set. `Free` only for existing workspaces. */
    sku?: az.operationalinsights.WorkspaceSkuNameEnum;
    dailyQuotaGb?: pulumi.Input<number>;
    publicNetworkAccessForIngestion?: pulumi.Input<'Disabled' | 'Enabled'>;
    publicNetworkAccessForQuery?: pulumi.Input<'Disabled' | 'Enabled'>;
    samplingPercentage?: pulumi.Input<number>;
    disableLocalAuth?: pulumi.Input<boolean>;
    enableDataExport?: pulumi.Input<boolean>;
    /**
     * Defaults to `false`: a query needs permission on the workspace itself, so the Logs ReadOnly
     * group is the only way in. `true` also lets anyone who can read a resource read that resource's logs.
     */
    enableLogAccessUsingOnlyResourcePermissions?: pulumi.Input<boolean>;
    immediatePurgeDataOn30Days?: pulumi.Input<boolean>;
  };
  storage?: {
    enabled: boolean;
    /**
     * Whether the log-archive storage account allows shared-key authorization.
     * Set `false` to flip `defaultToOAuthAuthentication` to `true` on the created
     * account, restricting data-plane access to Entra ID / managed identity only.
     * Omit to follow the workspace: shared keys stay on unless `workspace.disableLocalAuth`
     * is set (see the call-site comment in `createStorage()`).
     */
    allowSharedKeyAccess?: pulumi.Input<boolean>;
    /** Microsoft Defender for Storage on the log-archive account. Off by default; a prd stack without it warns. */
    defender?: NonNullable<StorageAccountArgs['defender']>;
    /**
     * Firewall for the log-archive account. Omit to leave it open to any network.
     * A writer that reaches the account as a trusted Azure service rather than from an IP
     * (Network Watcher's flow logs, for one) needs `bypass: 'AzureServices'` here.
     */
    network?: NonNullable<StorageAccountArgs['network']>;
    /**
     * Days the archived blobs are kept before the lifecycle rule deletes them.
     * Defaults to the component's `retentionInDays`, so the archive can outlive the
     * workspace without paying workspace retention for the longer window.
     */
    retentionInDays?: pulumi.Input<number>;
  };
}

export type LogsOutputs = {
  storage?: types.ResourceOutputs;
  workspace?: types.WorkspaceOutputs;
  appInsight?: types.AppInsightOutputs;
  /** The group whose members may query the workspace and App Insights. Add readers to it. */
  readOnlyGroup?: types.AsOutput<types.GroupRoleOutput>;
};

export class Logs extends BaseResourceComponent<LogsArgs> {
  public readonly storage?: types.ResourceOutputs;
  public readonly workspace?: types.WorkspaceOutputs;
  public readonly appInsight?: types.AppInsightOutputs;
  public readonly readOnlyGroup?: types.AsOutput<types.GroupRoleOutput>;

  constructor(name: string, args: LogsArgs, opts?: pulumi.ComponentResourceOptions) {
    super('Logs', name, args, opts);

    const storage = this.createStorage();
    const workspace = this.createWorkspace();
    const appInsight = this.createAppInsight(workspace);
    this.createMonitorPrivateLink(workspace, appInsight);
    this.readOnlyGroup = this.createReadOnlyGroup(workspace, appInsight);

    if (storage) {
      this.storage = storage.getOutputs();
    }

    if (workspace) {
      this.workspace = {
        id: workspace.id,
        resourceName: workspace.name,
        resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
        customerId: workspace.customerId,
      };

      this.addSecret(`${name}-wp-customerId`, workspace.customerId);
    }

    if (appInsight) {
      this.appInsight = {
        id: appInsight.id,
        resourceName: appInsight.name,
        resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
        instrumentationKey: appInsight.instrumentationKey,
        connectionString: appInsight.connectionString,
      };

      // The instrumentation key is the local-auth credential: with it disabled, ingestion is AAD-only
      // and the key is dead weight in the vault.
      if (!this.args.workspace?.disableLocalAuth)
        this.addSecret(`${name}-appInsight-key`, appInsight.instrumentationKey);
    }

    this.registerOutputs();
  }

  public getOutputs(): LogsOutputs {
    return {
      storage: this.storage,
      workspace: this.workspace,
      appInsight: this.appInsight,
      readOnlyGroup: this.readOnlyGroup,
    };
  }

  /**
   * The only group allowed to query these logs: the readOnly roles of `rsRoleDefinitions.logs`, on the workspace and
   * App Insights.
   * Never linked to the env `groupRoles`: members come from `groupMembers.readOnly` only.
   */
  private createReadOnlyGroup(
    wp: az.operationalinsights.Workspace | undefined,
    appInsight: az.applicationinsights.Component | undefined,
  ) {
    if (!wp) return undefined;
    const group = new AzRole(
      `${this.name}-LOGS readOnly`,
      { preventDuplicateNames: true, members: this.args.groupMembers?.readOnly },
      { ...this.childOpts, parent: this },
    ).getOutputs();

    [
      { suffix: 'wp', rs: wp },
      { suffix: 'ais', rs: appInsight },
    ].forEach(({ suffix, rs }) => {
      if (!rs) return;
      rsRoleDefinitions.logs.readOnly.forEach(
        (roleName) =>
          new RoleAssignment(
            // shortcut: one name per scope keeps today's `Log Analytics Reader` assignments in place on upgrade;
            // a second readOnly role in the Logs entry needs the role in this name
            `${this.name}-${suffix}-logs-readonly`,
            { principalId: group.objectId, principalType: 'Group', roleName, scope: rs.id },
            { dependsOn: rs, deletedWith: rs, parent: this },
          ),
      );
    });

    return group;
  }

  /** With a private link, query defaults to private-only and ingestion to public; explicit values win. */
  private getPublicNetworkAccess() {
    const { workspace, privateLink } = this.args;
    return {
      publicNetworkAccessForIngestion:
        workspace?.publicNetworkAccessForIngestion ?? (privateLink ? 'Enabled' : undefined),
      publicNetworkAccessForQuery: workspace?.publicNetworkAccessForQuery ?? (privateLink ? 'Disabled' : undefined),
    };
  }

  /**
   * One Azure Monitor Private Link Scope holding the workspace and App Insights, its endpoint in the subnet,
   * and the Monitor DNS zones, whose records Azure fills in through the zone group.
   */
  private createMonitorPrivateLink(
    wp: az.operationalinsights.Workspace | undefined,
    appInsight: az.applicationinsights.Component | undefined,
  ) {
    const { privateLink, privateLinkScopedKind = 'resource', rsGroup } = this.args;
    if (!wp || !privateLink) return;

    const scope = new az.monitor.PrivateLinkScope(
      `${this.name}-ampls`,
      {
        resourceGroupName: rsGroup.resourceGroupName,
        location: 'global',
        // Open: the zones below take over every Monitor endpoint in the linked VNets, and PrivateOnly would
        // cut those VNets off from any workspace outside this scope. Public access is set on each resource.
        accessModeSettings: { ingestionAccessMode: 'Open', queryAccessMode: 'Open' },
      },
      { ...this.childOpts, parent: this },
    );

    [
      { suffix: 'wp', rs: wp },
      { suffix: 'ais', rs: appInsight },
    ].forEach(
      ({ suffix, rs }) =>
        rs &&
        new az.monitor.PrivateLinkScopedResource(
          `${this.name}-ampls-${suffix}`,
          {
            resourceGroupName: rsGroup.resourceGroupName,
            scopeName: scope.name,
            linkedResourceId: rs.id,
            kind: privateLinkScopedKind,
          },
          { dependsOn: [scope, rs], deletedWith: scope, parent: this },
        ),
    );

    const pe = new az.network.PrivateEndpoint(
      `${this.name}-ampls-pe`,
      {
        ...rsGroup,
        subnet: { id: privateLink.subnetInfo.subnetId },
        privateLinkServiceConnections: [
          { name: `${this.name}-ampls-conn`, groupIds: ['azuremonitor'], privateLinkServiceId: scope.id },
        ],
      },
      { dependsOn: scope, parent: this },
    );

    const vnetId = pulumi
      .output(privateLink.subnetInfo.subnetId)
      .apply((id) => ({ vnetId: vnetHelpers.getVnetIdFromSubnetId(id) }));
    const zones = monitorDnsZones.map(
      (zoneName) =>
        new PrivateDnsZone(
          zoneName,
          { rsGroup, vnetLinks: [...(privateLink.vnetLinks ?? []), vnetId] },
          { dependsOn: pe, parent: this },
        ),
    );

    new az.network.PrivateDnsZoneGroup(
      `${this.name}-ampls-dns`,
      {
        resourceGroupName: rsGroup.resourceGroupName,
        privateEndpointName: pe.name,
        privateDnsZoneGroupName: 'default',
        privateDnsZoneConfigs: zones.map((z, i) => ({
          name: monitorDnsZones[i].replace(/\./g, '-'),
          privateDnsZoneId: z.id,
        })),
      },
      { dependsOn: [pe, ...zones], deletedWith: pe, parent: this },
    );
  }

  private createWorkspace() {
    const { workspace, rsGroup, retentionInDays } = this.args;
    if (!workspace?.enabled) return undefined;

    const sku = workspace.sku ?? az.operationalinsights.WorkspaceSkuNameEnum.PerGB2018;
    // PRD sends an explicit unlimited cap (-1) so ingestion never stops mid-day and an existing cap is lifted.
    const dailyQuotaGb = workspace.dailyQuotaGb ?? (azureEnv.isPrd ? -1 : 0.1);

    return new az.operationalinsights.Workspace(
      `${this.name}-wp`,
      {
        ...rsGroup,
        ...this.getPublicNetworkAccess(),
        features: {
          immediatePurgeDataOn30Days: workspace.immediatePurgeDataOn30Days ?? true,
          disableLocalAuth: workspace.disableLocalAuth,
          enableLogAccessUsingOnlyResourcePermissions: workspace.enableLogAccessUsingOnlyResourcePermissions ?? false,
          enableDataExport: workspace.enableDataExport,
        },
        workspaceCapping: sku === az.operationalinsights.WorkspaceSkuNameEnum.Free ? undefined : { dailyQuotaGb },
        retentionInDays: sku === az.operationalinsights.WorkspaceSkuNameEnum.Free ? 7 : (retentionInDays ?? 30),
        sku: { name: sku },
      },
      { ...this.childOpts, parent: this },
    );
  }

  private createAppInsight(wp: az.operationalinsights.Workspace | undefined) {
    const { workspace, rsGroup, retentionInDays } = this.args;
    if (!wp || !workspace?.appInsightEnabled) return undefined;

    return new az.applicationinsights.Component(
      `${this.name}-ais`,
      {
        ...rsGroup,
        kind: 'web',
        disableIpMasking: true,
        applicationType: 'web',
        flowType: 'Bluefield',
        ...this.getPublicNetworkAccess(),
        samplingPercentage: workspace.samplingPercentage || 70,
        retentionInDays: retentionInDays ?? 30,
        immediatePurgeDataOn30Days: workspace.immediatePurgeDataOn30Days ?? true,
        ingestionMode: 'LogAnalytics',
        disableLocalAuth: workspace.disableLocalAuth,
        workspaceResourceId: wp.id,
      },
      { dependsOn: wp, parent: this },
    );
  }

  private createStorage() {
    const { storage, rsGroup, retentionInDays, vaultInfo, workspace, privateLink } = this.args;
    if (!storage?.enabled) return undefined;
    const archiveDays = storage.retentionInDays ?? retentionInDays ?? 30;

    return new StorageAccount(
      this.name,
      {
        rsGroup,
        vaultInfo,
        // Default kept `true`: whether every diagnostic-setting log-archive writer can
        // authenticate to the destination storage account via managed identity/Entra ID
        // instead of the account key is resource-dependent, not guaranteed platform-wide
        // (see https://learn.microsoft.com/azure/storage/common/shared-key-authorization-prevent
        // and https://learn.microsoft.com/azure/azure-monitor/essentials/create-diagnostic-settings —
        // "the selection of the authentication method depends on the specific resource ...
        // and the capabilities of that resource"). Flipping this default risks silently
        // breaking diagnostic settings for callers whose log source can't yet use
        // managed identity, so it stays caller-controlled - except when the caller already
        // turned local auth off on the workspace, which says plainly that no key of this
        // component's should be sitting in the vault.
        allowSharedKeyAccess: storage?.allowSharedKeyAccess ?? !workspace?.disableLocalAuth,
        defender: storage.defender,
        // With a private link the component owns the network: no IP/VNet rules, so the internet is denied, and
        // the public endpoint stays Enabled only to keep the AzureServices bypass for diagnostic settings,
        // SQL auditing and flow logs. `storage.network` is ignored; the endpoint is blob only.
        network: privateLink
          ? {
              publicNetworkAccess: true,
              defaultAction: 'Deny',
              bypass: 'AzureServices',
              privateLink,
            }
          : storage.network,
        // A log archive never serves anonymous readers, and nothing here opts in.
        allowBlobPublicAccess: false,
        policies: {
          defaultManagementPolicyRules: [
            {
              name: 'auto-delete-all-containers',
              type: 'Lifecycle',
              enabled: true,
              definition: {
                actions: {
                  baseBlob: {
                    delete: {
                      daysAfterCreationGreaterThan: archiveDays,
                      //daysAfterModificationGreaterThan: archiveDays,
                    },
                  },
                  // Versioning is on in prd, and an append-style writer (VNet flow logs commit
                  // a block blob every minute) makes a version per commit. Without this the
                  // archive keeps every one of them forever and the bill grows without bound.
                  version: {
                    delete: { daysAfterCreationGreaterThan: archiveDays },
                  },
                },
                filters: { blobTypes: ['blockBlob'] },
              },
            },
          ],
        },
      },
      { ...this.childOpts, parent: this },
    );
  }
}
