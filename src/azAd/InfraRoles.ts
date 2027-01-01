import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import { AzSRERoles, AzSRERolesArgs, resolveSREPim } from './AzSRERoles';
import { MDMRoles, MDMRolesArgs, resolveMDMPim, validateMDMScopes } from './MDMRoles';

type SharedRoleArgs = 'enablePIM' | 'approvers' | 'owners' | 'pim';

/**
 * Arguments of {@link InfraRoles}. `enablePIM`, `approvers`, `owners` and `pim` are passed to each component created.
 * Give `sre`, `mdm` or both: a component whose arguments are left out is not created.
 */
export interface InfraRolesArgs extends Pick<AzSRERolesArgs, SharedRoleArgs> {
  /** The SRE roles component's own arguments. Leave out to create no SRE groups. */
  sre?: Omit<AzSRERolesArgs, SharedRoleArgs>;
  /** The MDM roles component's own arguments. Leave out to create no MDM groups. */
  mdm?: Omit<MDMRolesArgs, SharedRoleArgs>;
}

/**
 * Splits {@link InfraRolesArgs} into the SRE and MDM components' own arguments, each with the shared options
 * (`undefined` for a component left out), and throws the error either given component would throw for its PIM
 * approvers or the MDM scope group lists. Throws when both are left out. Creates nothing.
 */
export function resolveInfraRolesArgs({ sre, mdm, enablePIM, approvers, owners, pim }: InfraRolesArgs) {
  if (!sre && !mdm) throw new Error('InfraRoles: sre and mdm are both left out; give at least one.');
  const shared = { enablePIM, approvers, owners, pim };
  const sreArgs: AzSRERolesArgs | undefined = sre && { ...sre, ...shared };
  const mdmArgs: MDMRolesArgs | undefined = mdm && { ...mdm, ...shared };
  if (sreArgs) resolveSREPim(sreArgs);
  if (mdmArgs) {
    resolveMDMPim(mdmArgs);
    validateMDMScopes(mdmArgs);
  }
  return { sreArgs, mdmArgs };
}

/** Creates the SRE and/or MDM roles components from one set of inputs and returns their groups. */
export class InfraRoles extends BaseComponent<InfraRolesArgs> {
  /** The SRE groups; `undefined` when `sre` is not given. */
  public readonly sre?: ReturnType<AzSRERoles['getOutputs']>;
  /** The MDM groups; `undefined` when `mdm` is not given. */
  public readonly mdm?: ReturnType<MDMRoles['getOutputs']>;

  constructor(name: string, args: InfraRolesArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('InfraRoles'), name, args, opts);

    // refuse before either child registers anything
    const { sreArgs, mdmArgs } = resolveInfraRolesArgs(args);
    const childOpts = { ...this.childOpts, parent: this };

    this.sre = sreArgs && new AzSRERoles(`${name}-sre`, sreArgs, childOpts).getOutputs();
    this.mdm = mdmArgs && new MDMRoles(`${name}-mdm`, mdmArgs, childOpts).getOutputs();

    this.registerOutputs();
  }

  public getOutputs() {
    return { sre: this.sre, mdm: this.mdm };
  }
}
