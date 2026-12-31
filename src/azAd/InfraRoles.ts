import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import { AzSRERoles, AzSRERolesArgs, resolveSREPim } from './AzSRERoles';
import { MDMRoles, MDMRolesArgs, resolveMDMPim } from './MDMRoles';

type SharedRoleArgs = 'enablePIM' | 'approvers' | 'owners' | 'pim';

/** Arguments of {@link InfraRoles}. `enablePIM`, `approvers`, `owners` and `pim` are passed to both components. */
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

    const { sre, mdm, enablePIM, approvers, owners, pim } = args;
    const shared = { enablePIM, approvers, owners, pim };
    const sreArgs = { ...sre, ...shared };
    const mdmArgs = { ...mdm, ...shared };
    const childOpts = { ...this.childOpts, parent: this };
    // refuse before either child registers anything
    resolveSREPim(sreArgs);
    resolveMDMPim(mdmArgs);

    this.sre = new AzSRERoles(`${name}-sre`, sreArgs, childOpts).getOutputs();
    this.mdm = new MDMRoles(`${name}-mdm`, mdmArgs, childOpts).getOutputs();

    this.registerOutputs();
  }

  public getOutputs() {
    return { sre: this.sre, mdm: this.mdm };
  }
}
