import * as inputs from '@pulumi/azure-native/types/input';
import * as pulumi from '@pulumi/pulumi';
import * as security from '@pulumi/azure-native/security';
import * as storage from '@pulumi/azure-native/storage';
import * as types from '../types';
import * as vault from '../vault';
import * as vnet from '../vnet';

import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { azureEnv, prdGuard } from '../helpers';

export interface StorageAccountArgs
  extends
    CommonBaseArgs,
    types.WithEncryptionEnabler,
    types.WithDiagnosticLogs,
    Partial<
      Pick<
        storage.StorageAccountArgs,
        | 'accessTier'
        | 'allowBlobPublicAccess'
        | 'isHnsEnabled'
        | 'isSftpEnabled'
        | 'largeFileSharesState'
        | 'routingPreference'
      >
    > {
  sku?: storage.SkuName | string;
  /** Allow shared-key (account key) access. Off by default; the account keys are in Key Vault only while this is on. */
  allowSharedKeyAccess?: pulumi.Input<boolean>;
  network?: types.NetworkArgs & {
    storageEndpointTypes?: vnet.StorageEndpointTypes[];
  };
  policies?: {
    /** Static website hosting; with `endpoint` set it is served through Azure Front Door (`vnet.AzFrontDoor`). */
    staticWebsite?: Partial<Pick<vnet.AzFrontDoorArgs, 'endpoint'>> & {
      enabled: boolean;
      /** Must be an Azure Front Door Standard/Premium profile; the endpoint is created in it and its resource group. */
      existingProfile?: types.ResourceWithGroupType;
    };
    keyExpirationPeriodInDays?: pulumi.Input<number>;
    /**
     * The SAS expiration period, DD.HH:MM:SS.
     */
    sasExpirationPeriod?: pulumi.Input<string>;
    sasExpirationAction?: 'Log' | 'Block';
    blob?: Omit<storage.BlobServicePropertiesArgs, 'blobServicesName' | 'resourceGroupName' | 'accountName'>;
    defaultManagementPolicyRules?: pulumi.Input<pulumi.Input<inputs.storage.ManagementPolicyRuleArgs>[]>;
  };

  /** Microsoft Defender for Storage on this account. Off by default; a prd stack without it logs a warning. */
  defender?: {
    /** Turn Defender for Storage (activity monitoring) on for this account. */
    enabled: boolean;
    /** On-upload malware scanning, billed per GB scanned. Off unless `enabled` is `true`. */
    malwareScanning?: {
      /** Turn on-upload malware scanning on. */
      enabled: boolean;
      /** Monthly scan cap in GB. Omitted means the Azure default. */
      capGBPerMonth?: number;
    };
  };

  containers?: {
    containers?: Array<{ name: string; isPublic?: boolean }>;
    queues?: Array<string>;
    fileShares?: Array<string>;
  };
}

export class StorageAccount extends BaseResourceComponent<StorageAccountArgs> {
  public readonly rsGroup: types.ResourceGroupInputs;
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;

  constructor(name: string, args: StorageAccountArgs, opts?: pulumi.ComponentResourceOptions) {
    super('StorageAccount', name, args, opts);
    const {
      rsGroup,
      enableResourceIdentity,
      sku,
      vaultInfo,
      defaultUAssignedId,
      policies,
      enableEncryption,
      network,
      containers,
      logWorkspace,
      logStorage,
      logCategories,
      metricCategories,
      defender,
      ...props
    } = args;

    const encryptionKey = enableEncryption ? this.getEncryptionKey() : undefined;
    // Azure reads an unset value as enabled, so always send it.
    const allowSharedKeyAccess = pulumi.output(props.allowSharedKeyAccess ?? false);

    const stg = new storage.StorageAccount(
      name,
      {
        ...args.rsGroup,
        ...props,

        kind: storage.Kind.StorageV2,
        sku: {
          name: args.sku ?? storage.SkuName.Standard_LRS,
        },

        enableHttpsTrafficOnly: true,
        allowCrossTenantReplication: false,
        minimumTlsVersion: 'TLS1_2',
        allowSharedKeyAccess,
        defaultToOAuthAuthentication: allowSharedKeyAccess.apply((allowed) => !allowed),

        identity: this.getIdentity(encryptionKey),

        keyPolicy: {
          keyExpirationPeriodInDays: policies?.keyExpirationPeriodInDays ?? 365,
        },
        sasPolicy: policies?.sasExpirationPeriod
          ? {
              expirationAction: policies?.sasExpirationAction ?? 'Block',
              sasExpirationPeriod: policies?.sasExpirationPeriod,
            }
          : undefined,
        encryption: encryptionKey
          ? {
              keySource: storage.KeySource.Microsoft_Keyvault,
              keyVaultProperties: {
                keyName: encryptionKey.keyName,
                //keyVersion: encryptionKey.version,
                keyVaultUri: encryptionKey.vaultUrl,
              },
              requireInfrastructureEncryption: true,
              encryptionIdentity: defaultUAssignedId
                ? {
                    //encryptionFederatedIdentityClientId?: pulumi.Input<string>;
                    encryptionUserAssignedIdentity: defaultUAssignedId.id,
                  }
                : undefined,

              services: {
                blob: {
                  enabled: true,
                  //keyType: storage.KeyType.Account,
                },
                file: {
                  enabled: true,
                  //keyType: storage.KeyType.Account,
                },
                queue: {
                  enabled: true,
                  //keyType: storage.KeyType.Account,
                },
                table: {
                  enabled: true,
                  //keyType: storage.KeyType.Account,
                },
              },
            }
          : //Default infra encryption
            {
              keySource: storage.KeySource.Microsoft_Storage,
              requireInfrastructureEncryption: true,
            },

        //isLocalUserEnabled: false,
        allowedCopyScope: network?.privateLink ? 'PrivateLink' : 'AAD',
        publicNetworkAccess: network?.privateLink && !network.publicNetworkAccess ? 'Disabled' : 'Enabled',

        networkRuleSet: {
          bypass: args.network?.bypass ?? 'None',
          defaultAction:
            args.network?.ipRules || args.network?.vnetRules
              ? storage.DefaultAction.Deny
              : (args.network?.defaultAction ?? storage.DefaultAction.Allow),

          ipRules: args.network?.ipRules
            ? pulumi.output(args.network.ipRules).apply((ips) =>
                ips.map((i) => ({
                  iPAddressOrRange: i,
                  action: storage.Action.Allow,
                })),
              )
            : undefined,

          virtualNetworkRules: args.network?.vnetRules
            ? pulumi.output(args.network.vnetRules).apply((vnetRules) =>
                vnetRules.map((v) => ({
                  virtualNetworkResourceId: v.subnetId,
                  action: storage.Action.Allow,
                })),
              )
            : undefined,
        },
      },
      {
        ...opts,
        dependsOn: encryptionKey,
        parent: this,
      },
    );
    // Without the shared default identity, its own identity unwraps the CMK key: it joins the vault readOnly group only.
    if (encryptionKey && !defaultUAssignedId)
      this.addMemberToVaultRole(
        'readOnly',
        stg.identity.apply((i) => i?.principalId),
      );

    this.createPrivateLink(stg);
    this.createLifeCycleManagement(stg);
    this.enableStaticWebsite(stg);
    this.createContainers(stg);
    this.createDefender(stg);
    this.createDiagnosticSettings(stg);

    this.addSecretsToVault(stg, allowSharedKeyAccess);

    this.id = stg.id;
    this.resourceName = stg.name;
    this.rsGroup = args.rsGroup;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs {
    return {
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      id: this.id,
    };
  }

  private getIdentity(encryptionKey: vault.EncryptionKey | undefined) {
    const { enableResourceIdentity, defaultUAssignedId } = this.args;
    // A CMK key without the shared default identity is unwrapped by the resource's own identity.
    if (!enableResourceIdentity && !encryptionKey && !defaultUAssignedId) return undefined;

    let type: storage.IdentityType = storage.IdentityType.SystemAssigned;
    if (defaultUAssignedId)
      type = enableResourceIdentity
        ? storage.IdentityType.SystemAssigned_UserAssigned
        : storage.IdentityType.UserAssigned;

    return { type, userAssignedIdentities: defaultUAssignedId ? [defaultUAssignedId.id] : undefined };
  }

  /** Write and delete logs of each storage service; read logs and the account itself are not logged. */
  private createDiagnosticSettings(stg: storage.StorageAccount) {
    for (const service of ['blob', 'file', 'queue', 'table']) {
      this.createDiagnosticSetting(
        `${this.name}-diag-${service}`,
        pulumi.interpolate`${stg.id}/${service}Services/default`,
        ['StorageWrite', 'StorageDelete'],
        this.args,
      );
    }
  }

  /** Defender for Storage on this account when `defender.enabled`; in prd a missing protection only warns. */
  private createDefender(stg: storage.StorageAccount) {
    const { defender } = this.args;
    if (!defender?.enabled) {
      prdGuard.warnPrdMissing('StorageAccount', this.name, 'Defender for Storage', 'defender.enabled');
      return;
    }
    if (!defender.malwareScanning?.enabled)
      prdGuard.warnPrdMissing('StorageAccount', this.name, 'malware scanning', 'defender.malwareScanning.enabled');

    return new security.DefenderForStorage(
      `${this.name}-defender`,
      {
        resourceId: stg.id,
        settingName: 'current',
        properties: {
          isEnabled: true,
          overrideSubscriptionLevelSettings: true,
          malwareScanning: {
            onUpload: {
              isEnabled: defender.malwareScanning?.enabled ?? false,
              capGBPerMonth: defender.malwareScanning?.capGBPerMonth,
            },
          },
          // The API rejects a null here; true keeps the subscription-level posture this override replaces.
          sensitiveDataDiscovery: { isEnabled: true },
        },
      },
      { dependsOn: stg, deletedWith: stg, parent: this },
    );
  }

  private createPrivateLink(stg: storage.StorageAccount) {
    const { network } = this.args;
    if (!network?.privateLink) return;

    const types = network.storageEndpointTypes ?? ['blob'];
    return types.map(
      (t) =>
        new vnet.PrivateEndpoint(
          `${this.name}-${t}`,
          {
            ...network.privateLink!,
            resourceInfo: stg,
            rsGroup: this.args.rsGroup,
            type: 'storage',
            storageType: t,
          },
          { dependsOn: stg, parent: this },
        ),
    );
  }

  private createLifeCycleManagement(stg: storage.StorageAccount) {
    const { rsGroup, policies } = this.args;

    new storage.BlobServiceProperties(
      `${this.name}-blob-properties`,
      {
        ...rsGroup,
        accountName: stg.name,
        blobServicesName: 'default',
        deleteRetentionPolicy: { enabled: azureEnv.isPrd, days: 7 },
        containerDeleteRetentionPolicy: { enabled: azureEnv.isPrd, days: 7 },
        isVersioningEnabled: azureEnv.isPrd,
        ...policies?.blob,
      },
      { dependsOn: stg, deletedWith: stg, parent: this },
    );

    if (policies?.defaultManagementPolicyRules) {
      return new storage.ManagementPolicy(
        `${this.name}-lifecycle`,
        {
          ...rsGroup,
          managementPolicyName: 'default',
          accountName: stg.name,

          policy: {
            rules: policies.defaultManagementPolicyRules,
          },
        },
        { dependsOn: stg, deletedWith: stg, parent: this },
      );
    }
  }

  private enableStaticWebsite(stg: storage.StorageAccount) {
    const { rsGroup, policies } = this.args;
    if (!policies?.staticWebsite?.enabled) return;

    const staticWeb = new storage.StorageAccountStaticWebsite(
      `${this.name}-static-website`,
      {
        ...rsGroup,
        accountName: stg.name,
        indexDocument: 'index.html',
        error404Document: 'index.html',
      },
      { dependsOn: stg, deletedWith: stg, parent: this },
    );

    if (policies.staticWebsite.endpoint) {
      new vnet.AzFrontDoor(
        `${this.name}-afd`,
        {
          endpoint: policies.staticWebsite.endpoint,
          rsGroup: policies.staticWebsite.existingProfile?.rsGroup ?? this.args.rsGroup,
          existingProfile: policies.staticWebsite.existingProfile,
        },
        { dependsOn: [stg, staticWeb], deletedWith: stg, parent: this },
      );
    }
  }

  /** Account keys to Key Vault, only when shared-key access is on. */
  private addSecretsToVault(stg: storage.StorageAccount, allowSharedKeyAccess: pulumi.Output<boolean>) {
    const { rsGroup, vaultInfo } = this.args;
    if (!vaultInfo) return;

    return pulumi.all([stg.name, allowSharedKeyAccess]).apply(([n, allowed]) => {
      if (!n || !allowed) return;

      return storage
        .listStorageAccountKeysOutput({
          resourceGroupName: rsGroup.resourceGroupName,
          accountName: stg.name,
        })
        .apply((keys) => {
          const secrets = keys.keys
            .map((k) => ({
              [`${n}-${k.keyName}`]: {
                value: k.value,
                contentType: `StorageAccount ${k.keyName}`,
              },
            }))
            .reduce((acc, curr) => ({ ...acc, ...curr }), {} as { [key: string]: vault.SecretItemArgs });

          return new vault.VaultSecrets(
            this.name,
            {
              vaultInfo,
              secrets,
            },
            // Not retained, so turning shared keys off deletes them from the vault.
            { dependsOn: stg, deletedWith: stg, parent: this, retainOnDelete: false },
          );
        });
    });
  }

  private createContainers(stg: storage.StorageAccount) {
    const { rsGroup, containers } = this.args;
    if (!containers) return;

    containers.containers?.map(
      (c) =>
        new storage.BlobContainer(
          c.name,
          {
            containerName: c.name.toLowerCase(),
            ...rsGroup,
            accountName: stg.name,
            publicAccess: c.isPublic ? 'Blob' : 'None',
          },
          { dependsOn: stg, deletedWith: stg, parent: this },
        ),
    );

    //Create Queues
    containers.queues?.map(
      (q) =>
        new storage.Queue(
          q,
          {
            queueName: q.toLowerCase(),
            accountName: stg.name,
            ...rsGroup,
          },
          { dependsOn: stg, deletedWith: stg, parent: this },
        ),
    );

    //File Share
    containers.fileShares?.map(
      (s) =>
        new storage.FileShare(
          s,
          {
            shareName: s.toLowerCase(),
            accountName: stg.name,
            ...rsGroup,
          },
          { dependsOn: stg, deletedWith: stg, parent: this },
        ),
    );
  }
}
