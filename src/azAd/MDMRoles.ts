import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import * as types from '../types';

/** Arguments of {@link MDMRoles}. */
export interface MDMRolesArgs {
  /** Turns PIM on for `ROL INFRA MDM-ENGINEER` and `ROL INFRA MDM-ADMIN`. Needs Entra ID P2. Default `false`. */
  enablePIM?: boolean;
  /** Global approvers (user or group object ids) of PIM activations. */
  approvers?: pulumi.Input<string>[];
  /** Owners of every group this component creates. */
  owners?: pulumi.Input<string>[];
  /** Entra group ids the `custom-mdm-help-desk-operator` Intune assignment covers. */
  supportScopeGroups: pulumi.Input<string>[];
  /** Entra group ids the 3 built-in Intune role assignments cover. */
  managedScopeGroups: pulumi.Input<string>[];
  /** `ROL INFRA MDM-HELPDESK`: its standing members. */
  helpdesk?: { members?: pulumi.Input<string>[] };
  /** `ROL INFRA MDM-ENGINEER`: eligible members (only with PIM on) and approvers replacing the global ones. */
  engineer?: { eligibleMembers?: pulumi.Input<string>[]; approvers?: pulumi.Input<string>[] };
  /** `ROL INFRA MDM-ADMIN`: eligible members (only with PIM on) and approvers replacing the global ones. */
  admin?: { eligibleMembers?: pulumi.Input<string>[]; approvers?: pulumi.Input<string>[] };
}

/** The MDM groups 5, 6 and 7 with their Entra roles, Intune roles and optional PIM. */
export class MDMRoles extends BaseComponent<MDMRolesArgs> {
  public readonly helpdesk!: types.AsOutput<types.GroupRoleOutput>;
  public readonly engineer!: types.AsOutput<types.GroupRoleOutput>;
  public readonly admin!: types.AsOutput<types.GroupRoleOutput>;

  constructor(name: string, args: MDMRolesArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('MDMRoles'), name, args, opts);
    throw new Error('Not implemented: MDMRoles');
  }

  public getOutputs() {
    return { helpdesk: this.helpdesk, engineer: this.engineer, admin: this.admin };
  }
}
