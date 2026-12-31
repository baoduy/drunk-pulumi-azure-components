import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import { AzSRERoles, AzSRERolesArgs } from './AzSRERoles';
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
  public readonly sre!: ReturnType<AzSRERoles['getOutputs']>;
  public readonly mdm!: ReturnType<MDMRoles['getOutputs']>;

  constructor(name: string, args: InfraRolesArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('InfraRoles'), name, args, opts);
    throw new Error('Not implemented: InfraRoles');
  }

  public getOutputs() {
    return { sre: this.sre, mdm: this.mdm };
  }
}
