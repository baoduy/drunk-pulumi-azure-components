import * as appConfig from '@pulumi/azure-native/appconfiguration';
import * as pulumi from '@pulumi/pulumi';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { networkGuard, prdGuard } from '../helpers';
import * as types from '../types';
import * as vault from '../vault';
import { PrivateEndpoint } from '../vnet';

export interface AppConfigArgs
  extends
    CommonBaseArgs,
    types.WithEncryptionEnabler,
    Pick<
      appConfig.ConfigurationStoreArgs,
      'dataPlaneProxy' | 'disableLocalAuth' | 'enablePurgeProtection' | 'softDeleteRetentionInDays'
    > {
  /** Store SKU name: `free`, `developer`, `standard` or `premium`. Defaults to `Standard` in every env. */
  sku?: pulumi.Input<string>;
  network?: Pick<types.NetworkArgs, 'publicNetworkAccess' | 'privateLink'>;
  /**
   * Extra regions that get a replica of this store, e.g. `['southeastasia']`. Empty by default; a prd stack
   * without replicas logs a warning. Each replica is billed like another store, and gets no private endpoint
   * of its own.
   */
  replicaLocations?: string[];
}

export class AppConfig extends BaseResourceComponent<AppConfigArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;

  constructor(name: string, args: AppConfigArgs, opts?: pulumi.ComponentResourceOptions) {
    super('AppConfig', name, args, opts);
    networkGuard.assertPrdNetworkRestricted('AppConfig', name, args.network, { privateLinkOnly: true });

    const {
      rsGroup,
      groupRoles,
      defaultUAssignedId,
      enableResourceIdentity,
      enableEncryption,
      vaultInfo,
      network,
      sku,
      replicaLocations,
      ...props
    } = args;
    const encryptionKey = args.enableEncryption ? this.getEncryptionKey() : undefined;
    const azConfig = new appConfig.ConfigurationStore(
      name,
      {
        ...args.rsGroup,
        ...props,
        sku: { name: sku ?? 'Standard' },

        publicNetworkAccess:
          !network?.publicNetworkAccess && network?.privateLink
            ? appConfig.PublicNetworkAccess.Disabled
            : appConfig.PublicNetworkAccess.Enabled,

        identity:
          enableResourceIdentity || defaultUAssignedId
            ? {
                type: identityType(enableResourceIdentity, Boolean(defaultUAssignedId)),
                userAssignedIdentities: defaultUAssignedId ? [defaultUAssignedId.id] : undefined,
              }
            : undefined,

        encryption:
          encryptionKey && defaultUAssignedId
            ? {
                keyVaultProperties: {
                  identityClientId: defaultUAssignedId.clientId,
                  keyIdentifier: encryptionKey.urlWithoutVersion,
                },
              }
            : undefined,
      },
      {
        ...opts,
        parent: this,
      },
    );

    this.createPrivateLink(azConfig);
    this.createReplicas(azConfig);
    this.createSecrets(azConfig);

    this.id = azConfig.id;
    this.resourceName = azConfig.name;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    };
  }

  private createPrivateLink(azConfig: appConfig.ConfigurationStore) {
    const { rsGroup, network } = this.args;
    if (!network?.privateLink) return;

    return new PrivateEndpoint(
      this.name,
      { ...network.privateLink, resourceInfo: azConfig, rsGroup, type: 'azConfig' },
      { dependsOn: azConfig, parent: this },
    );
  }

  /**
   * One replica per `replicaLocations` region, named after the region; in prd none only warns. Azure rejects
   * replicas on the `free` and `developer` SKUs, so they are skipped there with a warning.
   */
  private createReplicas(azConfig: appConfig.ConfigurationStore) {
    const { rsGroup, replicaLocations, sku } = this.args;
    if (!replicaLocations?.length) {
      prdGuard.warnPrdMissing('AppConfig', this.name, 'App Configuration replicas', 'replicaLocations');
      return [];
    }
    if (typeof sku === 'string' && ['free', 'developer'].includes(sku.toLowerCase())) {
      pulumi.log.warn(
        `AppConfig '${this.name}' is on the ${sku} SKU, so \`replicaLocations\` is skipped. Use the Standard or Premium SKU.`,
      );
      return [];
    }

    return replicaLocations.map((location) => {
      const replicaName = location.replace(/[\s-]/g, '').toLowerCase();
      return new appConfig.Replica(
        `${this.name}-${replicaName}`,
        { configStoreName: azConfig.name, resourceGroupName: rsGroup.resourceGroupName, replicaName, location },
        { dependsOn: azConfig, parent: this },
      );
    });
  }

  private createSecrets(azConfig: appConfig.ConfigurationStore) {
    const { rsGroup, vaultInfo, disableLocalAuth } = this.args;
    if (!vaultInfo || disableLocalAuth) return;

    azConfig.id.apply(async (id) => {
      if (!id) return;
      //Load the  keys from Azure
      const keys = await appConfig.listConfigurationStoreKeysOutput({
        configStoreName: azConfig.name,
        ...rsGroup,
      });

      if (keys.value) {
        return new vault.VaultSecrets(
          this.name,
          {
            vaultInfo,
            secrets: {
              [`${this.name}-primary-conn`]: {
                value: keys.apply((v) => v.value![0]!.value),
                contentType: 'AppConfig primary connectionString',
              },
              [`${this.name}-secondary-conn`]: {
                value: keys.apply((v) => v.value![1]!.value),
                contentType: 'AppConfig secondary connectionString',
              },
            },
          },
          // Not retained, so turning disableLocalAuth on later deletes them from the vault.
          { dependsOn: azConfig, parent: this, retainOnDelete: false },
        );
      }
    });
  }
}

/** The identity type: both identities, the user-assigned one only, or the system-assigned one only. */
function identityType(enableResourceIdentity: boolean | undefined, userAssigned: boolean) {
  if (!userAssigned) return appConfig.IdentityType.SystemAssigned;
  return enableResourceIdentity
    ? appConfig.IdentityType.SystemAssigned_UserAssigned
    : appConfig.IdentityType.UserAssigned;
}
