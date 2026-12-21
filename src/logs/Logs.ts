import * as az from '@pulumi/azure-native';
import * as pulumi from '@pulumi/pulumi';
import { AzRole } from '../azAd/AzRole';
import { RoleAssignment } from '../azAd/RoleAssignment';
import { BaseArgs, BaseResourceComponent } from '../base';
import { azureEnv } from '../helpers';
import { StorageAccount, StorageAccountArgs } from '../storage';
import * as types from '../types';

export interface LogsArgs extends BaseArgs, types.WithResourceGroupInputs {
  retentionInDays?: pulumi.Input<number>;

  workspace?: {
    enabled: boolean;
    appInsightEnabled?: boolean;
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
    defender?: StorageAccountArgs['defender'];
    /**
     * Firewall for the log-archive account. Omit to leave it open to any network.
     * A writer that reaches the account as a trusted Azure service rather than from an IP
     * (Network Watcher's flow logs, for one) needs `bypass: 'AzureServices'` here.
     */
    network?: StorageAccountArgs['network'];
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
   * The only group allowed to query these logs: `Log Analytics Reader` on the workspace and App Insights.
   * Like the Key Vault groups, the env contributor group (the deployer) joins it; the env readOnly group does not.
   */
  private createReadOnlyGroup(
    wp: az.operationalinsights.Workspace | undefined,
    appInsight: az.applicationinsights.Component | undefined,
  ) {
    if (!wp) return undefined;
    const { groupRoles } = this.args;

    const group = new AzRole(
      `${this.name}-LOGS readOnly`,
      { preventDuplicateNames: true, members: groupRoles ? [groupRoles.contributor.objectId] : undefined },
      { ...this.childOpts, parent: this },
    ).getOutputs();

    [
      { suffix: 'wp', rs: wp },
      { suffix: 'ais', rs: appInsight },
    ].forEach(
      ({ suffix, rs }) =>
        rs &&
        new RoleAssignment(
          `${this.name}-${suffix}-logs-readonly`,
          { principalId: group.objectId, principalType: 'Group', roleName: 'Log Analytics Reader', scope: rs.id },
          { dependsOn: rs, deletedWith: rs, parent: this },
        ),
    );

    return group;
  }

  private createWorkspace() {
    const { workspace, rsGroup, retentionInDays } = this.args;
    if (!workspace?.enabled) return undefined;

    const sku =
      workspace.sku ??
      (azureEnv.isPrd
        ? az.operationalinsights.WorkspaceSkuNameEnum.PerGB2018
        : az.operationalinsights.WorkspaceSkuNameEnum.Free);
    // PRD sends an explicit unlimited cap (-1) so ingestion never stops mid-day and an existing cap is lifted.
    const dailyQuotaGb = workspace.dailyQuotaGb ?? (azureEnv.isPrd ? -1 : 0.1);

    return new az.operationalinsights.Workspace(
      `${this.name}-wp`,
      {
        ...rsGroup,
        publicNetworkAccessForIngestion: workspace.publicNetworkAccessForIngestion,
        publicNetworkAccessForQuery: workspace.publicNetworkAccessForQuery,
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
        publicNetworkAccessForIngestion: workspace.publicNetworkAccessForIngestion,
        publicNetworkAccessForQuery: workspace.publicNetworkAccessForQuery,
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
    const { storage, rsGroup, retentionInDays, vaultInfo, workspace } = this.args;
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
        network: storage.network,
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
