import * as automation from '@pulumi/azure-native/automation';
import * as pulumi from '@pulumi/pulumi';
import { UserAssignedIdentity, UserAssignedIdentityArgs } from '../azAd';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import * as types from '../types';

export interface AutomationArgs
  extends
    CommonBaseArgs,
    types.WithUserAssignedIdentity,
    types.WithEncryptionEnabler,
    Partial<Pick<automation.AutomationAccountArgs, 'sku'>>,
    Omit<UserAssignedIdentityArgs, types.CommonProps | 'memberof'> {
  memberof?: types.GroupRoleTypes;
}

export class Automation extends BaseResourceComponent<AutomationArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;

  constructor(name: string, args: AutomationArgs, opts?: pulumi.ComponentResourceOptions) {
    super('Automation', name, args, opts);

    const { rsGroup, enableEncryption, enableResourceIdentity, defaultUAssignedId, sku } = args;
    const uAssignedId = this.createUAssignedId();
    const encryptionKey = enableEncryption ? this.getEncryptionKey() : undefined;

    const auto = new automation.AutomationAccount(
      name,
      {
        ...rsGroup,
        sku: sku ?? { name: 'Free' },
        publicNetworkAccess: false,
        disableLocalAuth: true,

        // This component always owns a user-assigned identity (`federations`/`memberof` configure it), so it is
        // attached alongside the caller's. CMK below picks one of the two, and both must be attached for it to
        // resolve. Encryption opens the gate for the same reason.
        identity:
          enableResourceIdentity || defaultUAssignedId || encryptionKey
            ? {
                type: enableResourceIdentity
                  ? automation.ResourceIdentityType.SystemAssigned_UserAssigned
                  : automation.ResourceIdentityType.UserAssigned,
                userAssignedIdentities: defaultUAssignedId ? [uAssignedId.id, defaultUAssignedId.id] : [uAssignedId.id],
              }
            : undefined,

        encryption: {
          keySource: encryptionKey ? 'Microsoft.Keyvault' : 'Microsoft.Automation',
          identity: encryptionKey ? { userAssignedIdentity: defaultUAssignedId?.id ?? uAssignedId.id } : undefined,
          keyVaultProperties: encryptionKey
            ? {
                keyName: encryptionKey.keyName,
                keyvaultUri: encryptionKey.vaultUrl,
                keyVersion: encryptionKey.version,
              }
            : undefined,
        },
      },
      { ...opts, dependsOn: encryptionKey ? [uAssignedId, encryptionKey] : uAssignedId, parent: this },
    );

    // Runbooks keep the env group from `memberof`; the CMK key is reached only through the vault's read-only group.
    if (encryptionKey && !defaultUAssignedId) this.addMemberToVaultRole('readOnly', uAssignedId.principalId);

    this.id = auto.id;
    this.resourceName = auto.name;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    };
  }

  private createUAssignedId() {
    const { rsGroup, groupRoles, vaultInfo, federations, memberof } = this.args;
    return new UserAssignedIdentity(
      `${this.name}-auto`,
      { rsGroup, vaultInfo, federations, memberof: groupRoles ? [groupRoles[memberof ?? 'contributor']] : undefined },
      { ...this.childOpts, parent: this },
    );
  }
}
