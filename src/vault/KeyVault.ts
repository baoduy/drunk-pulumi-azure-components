import * as auth from '@pulumi/azure-native/authorization';
import * as keyvault from '@pulumi/azure-native/keyvault';
import * as pulumi from '@pulumi/pulumi';

import { BaseArgs, BaseResourceComponent } from '../base';
import * as types from '../types';

import { GroupRole } from '../azAd/GroupRole';
import { RoleAssignment } from '../azAd/RoleAssignment';
import { rsRoleDefinitions } from '../azAd/helpers/rsRoleDefinition';
import { PrivateEndpoint } from '../vnet';
import { SecretItemArgs } from './VaultSecret';
import { VaultSecrets } from './VaultSecrets';
import { azureEnv, networkGuard } from '../helpers';

export interface KeyVaultArgs
  extends
    BaseArgs,
    types.WithResourceGroupInputs,
    types.WithNetworkArgs,
    types.WithDiagnosticLogs,
    types.WithUserAssignedIdentity,
    Partial<Pick<keyvault.VaultArgs, 'tags'>> {
  sku?: 'standard' | 'premium';

  properties?: {
    enablePurgeProtection?: pulumi.Input<boolean>;
    enableRbacAuthorization?: pulumi.Input<boolean>;
    enableSoftDelete?: pulumi.Input<boolean>;
    enabledForDeployment?: pulumi.Input<boolean>;
    enabledForDiskEncryption?: pulumi.Input<boolean>;
    enabledForTemplateDeployment?: pulumi.Input<boolean>;
    softDeleteRetentionInDays?: pulumi.Input<number>;
  };

  additionalSecrets?: { [key: string]: SecretItemArgs };
  /** Members of the vault's own groups. Writing secrets (`additionalSecrets`, other components' secrets) needs the deployer in `contributor`. */
  groupMembers?: types.GroupMembersArgs;
}

/** Public access is off only for a vault reached through a private link that did not ask for public access. */
function getPublicNetworkAccess(network: types.NetworkArgs | undefined) {
  if (network?.publicNetworkAccess) return keyvault.PublicNetworkAccess.Enabled;
  return network?.privateLink ? keyvault.PublicNetworkAccess.Disabled : keyvault.PublicNetworkAccess.Enabled;
}

export class KeyVault extends BaseResourceComponent<KeyVaultArgs> {
  public readonly resourceName: pulumi.Output<string>;
  public readonly id: pulumi.Output<string>;
  /** The vault's own groups. A component that reads the vault joins `readOnly`; `contributor` also manages and lists. */
  public readonly groupRoles: types.GroupRoleOutputTypes;

  constructor(name: string, args: KeyVaultArgs, opts?: pulumi.ComponentResourceOptions) {
    super('KeyVault', name, args, opts);
    networkGuard.assertPrdNetworkRestricted('KeyVault', name, args.network);

    const vault = new keyvault.Vault(
      name,
      {
        ...args.rsGroup,
        properties: {
          //Default values
          enableRbacAuthorization: true,
          enablePurgeProtection: true,
          enableSoftDelete: true,
          softDeleteRetentionInDays: 90,
          //Allows to be overwritten
          ...args.properties,
          tenantId: azureEnv.tenantId,

          sku: {
            family: 'A',
            name: args.sku ?? 'standard',
          },

          publicNetworkAccess: getPublicNetworkAccess(args.network),

          networkAcls: {
            bypass: args.network?.bypass,
            defaultAction: networkGuard.hasNetworkRules(args.network)
              ? 'Deny'
              : (args.network?.defaultAction ?? 'Allow'),

            ipRules: args.network?.ipRules
              ? pulumi.output(args.network.ipRules).apply((ips) => ips.map((i) => ({ value: i })))
              : undefined,

            virtualNetworkRules: args.network?.vnetRules
              ? pulumi.output(args.network.vnetRules).apply((vnetRules) =>
                  vnetRules.map((v) => ({
                    id: v.subnetId,
                    ignoreMissingVnetServiceEndpoint: v.ignoreMissingVnetServiceEndpoint,
                  })),
                )
              : undefined,
          },
        },
        tags: args.tags,
      },
      {
        ...opts,
        ignoreChanges: ['properties.accessPolicies'],
        parent: this,
      },
    );

    this.groupRoles = this.createGroupRoles();
    const roleAssignments = this.assignGroupRoles(vault);

    this.createPrivateEndpoint(vault);
    this.createDiagnosticSetting(`${name}-diag`, vault.id, ['AuditEvent'], args);
    this.addSecretsToVault(vault, roleAssignments);

    this.resourceName = vault.name;
    this.id = vault.id;

    this.registerOutputs();
  }

  public getOutputs(): types.VaultInfoOutputs & { secrets?: pulumi.Output<string>[] } {
    return {
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      resourceName: this.resourceName,
      id: this.id,
      groupRoles: this.groupRoles,
      secrets: this.vaultSecrets,
    };
  }

  /**
   * One Contributor and one ReadOnly group per vault (GroupRole nests contributor -> readOnly).
   * Never linked to the env `groupRoles`: members come from `groupMembers`, plus the shared default identity
   * in readOnly. Every other component that reads the vault joins readOnly itself through `addMemberToVaultRole`.
   */
  private createGroupRoles() {
    const { groupMembers, defaultUAssignedId } = this.args;
    return new GroupRole(
      `${this.name}-KV`,
      {
        preventDuplicateNames: true,
        contributor: {
          members: groupMembers?.contributor,
          description: `People, under PIM. Manages and lists secrets and certificates of vault ${this.name}. Member of the vault readOnly group.`,
        },
        readOnly: {
          members: [...(defaultUAssignedId ? [defaultUAssignedId.principalId] : []), ...(groupMembers?.readOnly ?? [])],
          description: `Component identities only, no people. Reads secrets and certificates of vault ${this.name} by URL, and uses its keys to encrypt.`,
        },
      },
      { ...this.childOpts, parent: this },
    ).getOutputs();
  }

  /**
   * The Key Vault roles of `rsRoleDefinitions.keyVault`, granted to the vault's groups at this vault's scope only,
   * plus a get-only custom role for readOnly: a secret (or a cert's `/secrets/<name>`) is read by URL, never listed.
   * Custom role names are tenant-unique, so the role is per vault and named after it.
   */
  private assignGroupRoles(vault: keyvault.Vault): pulumi.Resource[] {
    const readByUrl = new auth.RoleDefinition(
      `${this.name}-read-by-url`,
      {
        roleName: pulumi.interpolate`Key Vault Read By Url (${vault.name})`,
        description: 'Gets a Key Vault secret or certificate by its URL; cannot list them.',
        scope: azureEnv.defaultSubScope,
        assignableScopes: [azureEnv.defaultSubScope],
        permissions: [{ actions: [], dataActions: ['Microsoft.KeyVault/vaults/secrets/getSecret/action'] }],
      },
      // lives at subscription scope, so it is not deleted with the vault: no deletedWith here or on the assignment
      { dependsOn: vault, parent: this },
    );
    const readByUrlAssignment = new auth.RoleAssignment(
      `${this.name}-readonly-read-by-url`,
      {
        principalId: this.groupRoles.readOnly.objectId,
        principalType: 'Group',
        roleDefinitionId: readByUrl.id,
        scope: vault.id,
      },
      { dependsOn: [vault, readByUrl], parent: this },
    );

    const tiers = [
      { tier: 'readonly', group: this.groupRoles.readOnly, roles: rsRoleDefinitions.keyVault.readOnly },
      { tier: 'contributor', group: this.groupRoles.contributor, roles: rsRoleDefinitions.keyVault.contributor },
    ];

    const builtIns = tiers.flatMap(({ tier, group, roles }) =>
      roles.map(
        (roleName) =>
          new RoleAssignment(
            `${this.name}-${tier}-${roleName.toLowerCase().replace(/\s+/g, '-')}`,
            { principalId: group.objectId, principalType: 'Group', roleName, scope: vault.id },
            { dependsOn: vault, deletedWith: vault, parent: this },
          ),
      ),
    );
    // Pulumi creates and reads the keys as the deployer, so it manages the keys of the vault its own stack creates.
    const deployerKeys = new RoleAssignment(
      `${this.name}-deployer-key-vault-crypto-officer`,
      {
        principalId: azureEnv.currentPrincipal,
        principalType: azureEnv.getCurrentPrincipalType(),
        roleName: 'Key Vault Crypto Officer',
        scope: vault.id,
      },
      { dependsOn: vault, deletedWith: vault, parent: this },
    );
    return [readByUrlAssignment, ...builtIns, deployerKeys];
  }

  private createPrivateEndpoint(vault: keyvault.Vault) {
    const { network } = this.args;
    if (!network?.privateLink) return;

    return new PrivateEndpoint(
      `${this.name}-private-endpoint`,
      {
        rsGroup: this.args.rsGroup,
        resourceInfo: vault,
        type: 'keyVault',
        ...network.privateLink,
      },
      { dependsOn: vault, parent: this },
    );
  }

  private addSecretsToVault(vault: keyvault.Vault, roleAssignments: pulumi.Resource[]) {
    const { additionalSecrets } = this.args;
    if (!additionalSecrets) return;

    return new VaultSecrets(
      `${this.name}-secrets`,
      {
        vaultInfo: {
          resourceName: vault.name,
          id: vault.id,
          resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
        },
        secrets: additionalSecrets,
      },
      // The deployer writes secrets through the vault contributor group, so it must be in `groupMembers.contributor`.
      { dependsOn: [vault, ...roleAssignments], retainOnDelete: true, deletedWith: vault, parent: this },
    );
  }
}
