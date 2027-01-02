import * as search from '@pulumi/azure-native/search';
import * as pulumi from '@pulumi/pulumi';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import { azureEnv } from '../helpers';
import * as types from '../types';
import * as vault from '../vault';
import { PrivateEndpoint } from '../vnet';

export interface AzSearchArgs
  extends
    CommonBaseArgs,
    types.WithEncryptionEnabler,
    Pick<search.ServiceArgs, 'authOptions' | 'hostingMode' | 'partitionCount' | 'replicaCount' | 'semanticSearch'> {
  sku: search.SkuName;
  disableLocalAuth?: boolean;
  network?: Pick<types.NetworkArgs, 'publicNetworkAccess' | 'ipRules' | 'privateLink'>;
}

export class AzSearch extends BaseResourceComponent<AzSearchArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;

  constructor(name: string, args: AzSearchArgs, opts?: pulumi.ComponentResourceOptions) {
    super('AzSearch', name, args, opts);

    const { rsGroup, enableResourceIdentity, enableEncryption, network, defaultUAssignedId, ...props } = args;
    // Azure rejects the pair: authOptions configures key-based access, which disableLocalAuth removes.
    if (props.authOptions && props.disableLocalAuth)
      throw new Error(`AzSearch '${name}': authOptions cannot be set together with disableLocalAuth.`);

    const service = new search.Service(
      name,
      {
        ...props,
        ...rsGroup,
        sku: { name: props.sku },
        // PRD paid SKUs default to 3 replicas for the read-write SLA; Free and non-PRD keep the Azure default.
        replicaCount: props.replicaCount ?? (azureEnv.isPrd && props.sku !== search.SkuName.Free ? 3 : undefined),

        encryptionWithCmk: enableEncryption
          ? {
              enforcement: search.SearchEncryptionWithCmk.Enabled,
            }
          : undefined,

        identity: this.getIdentity(),

        publicNetworkAccess: network?.privateLink && !network.publicNetworkAccess ? 'Disabled' : 'Enabled',

        networkRuleSet: network?.ipRules
          ? {
              ipRules: pulumi.output(network.ipRules).apply((ips) => ips.map((i) => ({ value: i }))),
            }
          : undefined,
      },
      { ...opts, parent: this },
    );

    this.createPrivateLink(service);
    this.addSecretsToVault(service);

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

  private getIdentity() {
    const { enableResourceIdentity, defaultUAssignedId, sku } = this.args;
    // The Free SKU carries no managed identity, so neither flag can turn one on.
    if ((!enableResourceIdentity && !defaultUAssignedId) || sku === search.SkuName.Free) return undefined;

    let type: search.IdentityType = search.IdentityType.SystemAssigned;
    if (defaultUAssignedId)
      type = enableResourceIdentity
        ? search.IdentityType.SystemAssigned_UserAssigned
        : search.IdentityType.UserAssigned;

    return { type, userAssignedIdentities: defaultUAssignedId ? [defaultUAssignedId.id] : undefined };
  }

  private createPrivateLink(service: search.Service) {
    const { rsGroup, network } = this.args;
    if (!network?.privateLink) return;

    return new PrivateEndpoint(
      this.name,
      { ...network.privateLink, resourceInfo: service, rsGroup, type: 'azSearch' },
      { dependsOn: service, parent: this },
    );
  }

  private addSecretsToVault(service: search.Service) {
    const { disableLocalAuth, rsGroup, vaultInfo } = this.args;
    if (disableLocalAuth || !vaultInfo) return;

    pulumi.output([service.name, rsGroup.resourceGroupName]).apply(async ([svName, rgName]) => {
      if (!svName) return;

      const keys = await search.listQueryKeyBySearchService({
        searchServiceName: svName,
        resourceGroupName: rgName,
      });

      // Named by index: the key itself is the secret value and must never leak into a name or contentType.
      const secrets = Object.fromEntries(
        keys.value.map((k, i) => [
          `${this.name}-query-key-${i}`,
          { value: pulumi.secret(k.key), contentType: 'AzSearch query key' },
        ]),
      );

      // Not retained, so turning disableLocalAuth on later deletes the query keys from the vault.
      new vault.VaultSecrets(
        this.name,
        { vaultInfo, secrets },
        { dependsOn: service, parent: this, retainOnDelete: false },
      );
    });
  }
}
