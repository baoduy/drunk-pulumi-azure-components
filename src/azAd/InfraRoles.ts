import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import { AzSRERoles, AzSRERolesArgs } from './AzSRERoles';
import { MDM_ADMIN_GROUP, PLATFORM_ADMIN_GROUP, resolveApprovers } from './helpers/infraRoleGroup';
import { MDMRoles, MDMRolesArgs } from './MDMRoles';

type SharedRoleArgs = 'enablePIM' | 'approvers' | 'owners';

/** Arguments of {@link InfraRoles}. `enablePIM`, `approvers` and `owners` are passed to both components. */
export interface InfraRolesArgs extends Pick<AzSRERolesArgs, SharedRoleArgs> {
  /** The SRE roles component's own arguments. */
  sre: Omit<AzSRERolesArgs, SharedRoleArgs>;
  /** The MDM roles component's own arguments. */
  mdm: Omit<MDMRolesArgs, SharedRoleArgs>;
}

/** Creates the SRE and MDM roles components from one set of inputs and returns both sets of groups. */
export class InfraRoles extends BaseComponent<InfraRolesArgs> {
  /** The SRE groups. */
  public readonly sre: ReturnType<AzSRERoles['getOutputs']>;
  /** The MDM groups. */
  public readonly mdm: ReturnType<MDMRoles['getOutputs']>;

  constructor(name: string, args: InfraRolesArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('InfraRoles'), name, args, opts);

    const { sre, mdm, enablePIM, approvers, owners } = args;
    const shared = { enablePIM, approvers, owners };
    const childOpts = { ...this.childOpts, parent: this };
    // refuse before either child registers anything
    if (enablePIM === true) {
      resolveApprovers(PLATFORM_ADMIN_GROUP, sre.platformAdmin?.approvers, approvers);
      resolveApprovers(MDM_ADMIN_GROUP, mdm.admin?.approvers, approvers);
    }

    this.sre = new AzSRERoles(`${name}-sre`, { ...sre, ...shared }, childOpts).getOutputs();
    this.mdm = new MDMRoles(`${name}-mdm`, { ...mdm, ...shared }, childOpts).getOutputs();

    this.registerOutputs();
  }

  public getOutputs() {
    return { sre: this.sre, mdm: this.mdm };
  }
}
