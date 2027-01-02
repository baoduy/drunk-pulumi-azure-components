import * as compute from '@pulumi/azure-native/compute';
import * as pulumi from '@pulumi/pulumi';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import * as types from '../types';

export interface DiskEncryptionSetArgs extends CommonBaseArgs {
  encryptionType: compute.DiskEncryptionSetType;
}

/** The identity type for a resource with a user-assigned identity and/or its own system-assigned one. */
function getIdentityType(userAssigned: boolean, systemAssigned: boolean) {
  if (!userAssigned) return compute.ResourceIdentityType.SystemAssigned;
  return systemAssigned
    ? compute.ResourceIdentityType.SystemAssigned_UserAssigned
    : compute.ResourceIdentityType.UserAssigned;
}

export class DiskEncryptionSet extends BaseResourceComponent<DiskEncryptionSetArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;

  constructor(name: string, args: DiskEncryptionSetArgs, opts?: pulumi.ComponentResourceOptions) {
    super('DiskEncryptionSet', name, args, opts);

    const { rsGroup, enableResourceIdentity, encryptionType, defaultUAssignedId } = args;

    const encryptionKey = this.getEncryptionKey();
    const diskEncrypt = new compute.DiskEncryptionSet(
      name,
      {
        ...rsGroup,
        rotationToLatestKeyVersionEnabled:
          encryptionType !== compute.DiskEncryptionSetType.ConfidentialVmEncryptedWithCustomerKey,
        encryptionType: encryptionType ?? compute.DiskEncryptionSetType.EncryptionAtRestWithPlatformAndCustomerKeys,

        // It always encrypts with a key, so it always has an identity to unwrap it with.
        identity: {
          type: getIdentityType(Boolean(defaultUAssignedId), Boolean(enableResourceIdentity)),
          userAssignedIdentities: defaultUAssignedId ? [defaultUAssignedId.id] : undefined,
        },

        activeKey: { keyUrl: encryptionKey.id },
      },
      {
        ...opts,
        deleteBeforeReplace: true,
        replaceOnChanges: ['encryptionType'],
        parent: this,
      },
    );

    // Without the shared default identity, its own identity unwraps the CMK key: it joins the vault readOnly group only.
    if (!defaultUAssignedId)
      this.addMemberToVaultRole(
        'readOnly',
        diskEncrypt.identity.apply((i) => i?.principalId),
      );

    this.id = diskEncrypt.id;
    this.resourceName = diskEncrypt.name;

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
