import * as resources from '@pulumi/azure-native/resources';
import * as pulumi from '@pulumi/pulumi';
import { RoleAssignment, RsRoleDefinitionType } from '../azAd';
import { BaseArgs, BaseResourceComponent } from '../base/BaseResourceComponent';
import * as types from '../types';

export interface RsGroupArgs extends BaseArgs, Omit<resources.ResourceGroupArgs, 'managedBy' | 'location'> {
  /**
   * The role lists granted to the env `groupRoles` on this resource group. Given no list, it grants nothing.
   * A map entry marked `allowResourceGroupScope: false` (`aks`, `keyVault`, `logs`) is refused: its component grants
   * it through its own groups. A hand-built list is granted as given.
   */
  roleAssignments?: RsRoleDefinitionType[];
}

function refuseOwnGroupEntries(name: string, roleAssignments: RsRoleDefinitionType[] | undefined) {
  const refused = roleAssignments?.find((r) => r.allowResourceGroupScope === false);
  if (refused)
    throw new Error(
      `RsGroup '${name}': the '${refused.entry}' role list cannot be granted at resource-group scope; its component grants it through its own groups.`,
    );
}

export class RsGroup extends BaseResourceComponent<RsGroupArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly location: pulumi.Output<string>;
  public readonly resourceGroupName: pulumi.Output<string>;

  constructor(name: string, args: RsGroupArgs = {}, opts?: pulumi.ComponentResourceOptions) {
    super('RsGroup', name, args, opts);
    // refused before the first child resource registers
    refuseOwnGroupEntries(name, args.roleAssignments);

    const group = new resources.ResourceGroup(name, args, {
      ...opts,
      parent: this,
    });

    this.location = group.location;
    this.resourceGroupName = group.name;
    this.id = group.id;

    this.createRoleAssignment();
    this.registerOutputs();
  }

  public getOutputs(): types.ResourceGroupOutputs {
    return {
      location: this.location,
      resourceGroupName: this.resourceGroupName,
    };
  }

  private createRoleAssignment() {
    const { groupRoles, roleAssignments } = this.args;
    if (!roleAssignments || !groupRoles) return;

    const createRoles = (type: types.GroupRoleTypes, groupId: pulumi.Output<string>, roles: string[]) => {
      roles.forEach(
        (role) =>
          new RoleAssignment(
            `${this.name}-${type}-${role.toLowerCase().replace(/\s+/g, '-')}`,
            {
              principalId: groupId,
              principalType: 'Group',
              roleName: role,
              scope: this.id,
            },
            { parent: this, deletedWith: this },
          ),
      );
    };

    roleAssignments.forEach((role) => {
      createRoles('readOnly', groupRoles.readOnly.objectId, role.readOnly);
      createRoles('contributor', groupRoles.contributor.objectId, role.contributor);
    });
  }
}
