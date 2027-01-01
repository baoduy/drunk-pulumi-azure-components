import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import { AzSRERoles, AzSRERolesArgs, resolveSREPim } from './AzSRERoles';
import { MDMRoles, MDMRolesArgs, resolveMDMPim, validateMDMScopes } from './MDMRoles';

type SharedRoleArgs = 'enablePIM' | 'approvers' | 'owners' | 'pim';

/** Arguments of {@link InfraRoles}. `enablePIM`, `approvers`, `owners` and `pim` are passed to both components. */
export interface InfraRolesArgs extends Pick<AzSRERolesArgs, SharedRoleArgs> {
  /** The SRE roles component's own arguments. */
  sre: Omit<AzSRERolesArgs, SharedRoleArgs>;
  /** The MDM roles component's own arguments. */
  mdm: Omit<MDMRolesArgs, SharedRoleArgs>;
}

/**
 * Splits {@link InfraRolesArgs} into the SRE and MDM components' own arguments, each with the shared options, and
 * throws the error either component would throw for its PIM approvers or the MDM scope group lists. Creates nothing.
 */
export function resolveInfraRolesArgs({ sre, mdm, enablePIM, approvers, owners, pim }: InfraRolesArgs) {
  const shared = { enablePIM, approvers, owners, pim };
  const sreArgs: AzSRERolesArgs = { ...sre, ...shared };
  const mdmArgs: MDMRolesArgs = { ...mdm, ...shared };
  resolveSREPim(sreArgs);
  resolveMDMPim(mdmArgs);
  validateMDMScopes(mdmArgs);
  return { sreArgs, mdmArgs };
}

/** Creates the SRE and MDM roles components from one set of inputs and returns both sets of groups. */
export class InfraRoles extends BaseComponent<InfraRolesArgs> {
  /** The SRE groups. */
  public readonly sre: ReturnType<AzSRERoles['getOutputs']>;
  /** The MDM groups. */
  public readonly mdm: ReturnType<MDMRoles['getOutputs']>;

  constructor(name: string, args: InfraRolesArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('InfraRoles'), name, args, opts);

    // refuse before either child registers anything
    const { sreArgs, mdmArgs } = resolveInfraRolesArgs(args);
    const childOpts = { ...this.childOpts, parent: this };

    this.sre = new AzSRERoles(`${name}-sre`, sreArgs, childOpts).getOutputs();
    this.mdm = new MDMRoles(`${name}-mdm`, mdmArgs, childOpts).getOutputs();

    this.registerOutputs();
  }

  public getOutputs() {
    return { sre: this.sre, mdm: this.mdm };
  }
}
