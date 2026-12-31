import * as azAd from '@pulumi/azuread';
import * as pulumi from '@pulumi/pulumi';
import _ from 'lodash';
import * as types from '../../types';
import { AzRole } from '../AzRole';
import { EntraRoleName, entraRoleTemplateIds } from './entraRoles';
import { PimArgs, PimRoleSettings, validatePim } from './pim';

/** PIM settings of an infra group: every `AzRole` setting but the approvers, which stay in their own arguments. */
export type InfraPimSettings = Omit<PimRoleSettings, 'approvers'>;

/** The own arguments of one of the 4 infra PIM groups. */
export interface InfraPimGroupArgs {
  /** PIM eligible members; used only with PIM on. */
  eligibleMembers?: pulumi.Input<string>[];
  /** Approvers replacing the component-wide ones. */
  approvers?: pulumi.Input<string>[];
  /** PIM settings overriding the component-wide ones. */
  pim?: PimArgs<InfraPimSettings>;
}

/** A fixed, role-assignable `ROL INFRA` group. Internal to the SRE and MDM roles components. */
export interface InfraRoleGroupArgs {
  displayName: string;
  description: string;
  /** Entra directory roles the group holds, active at directory scope. */
  entraRoles: EntraRoleName[];
  owners?: pulumi.Input<string>[];
  /** Standing (active) members. */
  members?: pulumi.Input<string>[];
  /** PIM eligible members; used only with `pim`. */
  eligibleMembers?: pulumi.Input<string>[];
  /** Turns PIM on for the group with these settings ({@link resolveInfraPim}); omit for no PIM. */
  pim?: PimArgs;
}

/** `Key Vault Secrets Officer` → `key-vault-secrets-officer`, for resource names. */
export const slug = (value: string) => value.toLowerCase().replace(/\s+/g, '-');

/** The two groups whose PIM activation needs approval. */
export const PLATFORM_ADMIN_GROUP = 'ROL INFRA AZ-SRE-PLATFORM-ADMIN';
export const MDM_ADMIN_GROUP = 'ROL INFRA MDM-ADMIN';

/** `own` approvers when given and not empty, else `global` ones; throws, naming the group, when both are empty. */
export function resolveApprovers(
  displayName: string,
  own: pulumi.Input<string>[] | undefined,
  global: pulumi.Input<string>[] | undefined,
): pulumi.Input<string>[] {
  if (own?.length) return own;
  if (global?.length) return global;
  throw new Error(`${displayName}: PIM is on but no approver is given. Set its own approvers or the global approvers.`);
}

/** The built-in member settings of an infra PIM group; its owner role has none and takes the `AzRole` defaults. */
export const infraMemberPim = (
  maxActivationHours: number,
  requireTicketInfo: boolean,
  requireApproval: boolean,
): InfraPimSettings => ({
  maxActivationHours,
  requireTicketInfo,
  requireApproval,
  activationRequirement: 'MFA',
  requireJustification: true,
  allowPermanentEligible: true,
});

/**
 * The PIM settings of an infra PIM group: per field, the first defined of the group's override, the component-wide
 * setting and `builtInMember` (members only); `AzRole` fills in the rest. The approvers, the group's own else the
 * component-wide ones, serve both roles. Throws, naming the group, on a value outside the limits or an approval
 * with no approver, so the deploy stops before any resource registers.
 */
export function resolveInfraPim(
  displayName: string,
  builtInMember: InfraPimSettings,
  componentWide: PimArgs<InfraPimSettings> | undefined,
  group: InfraPimGroupArgs | undefined,
  approvers: pulumi.Input<string>[] | undefined,
): PimArgs {
  const members: PimRoleSettings = _.defaults({}, group?.pim?.members, componentWide?.members, builtInMember);
  const owners: PimRoleSettings = _.defaults({}, group?.pim?.owners, componentWide?.owners);
  const groupApprovers =
    members.requireApproval || owners.requireApproval
      ? resolveApprovers(displayName, group?.approvers, approvers)
      : undefined;
  const pim = { members: { ...members, approvers: groupApprovers }, owners: { ...owners, approvers: groupApprovers } };

  validatePim(displayName, 'member', pim.members);
  validatePim(displayName, 'owner', pim.owners);
  return pim;
}

/** Creates the group on `AzRole` with its Entra roles, standing members and, when `pim` is given, its PIM. */
export function createInfraRoleGroup(
  name: string,
  args: InfraRoleGroupArgs,
  parent: pulumi.Resource,
): types.AsOutput<types.GroupRoleOutput> {
  // AzRole puts the `ROL ` prefix back
  const role = new AzRole(
    args.displayName.replace(/^ROL /, ''),
    {
      disableStackPrefix: true,
      assignableToRole: true,
      preventDuplicateNames: true,
      description: args.description,
      owners: args.owners,
      members: args.members,
      enablePIM: args.pim !== undefined,
      pim: args.pim,
      eligibleMembers: args.eligibleMembers,
    },
    { parent },
  );

  args.entraRoles.forEach(
    (entraRole) =>
      new azAd.DirectoryRoleAssignment(
        `${name}-${slug(entraRole)}`,
        { roleId: entraRoleTemplateIds[entraRole], principalObjectId: role.group.objectId, directoryScopeId: '/' },
        { parent, deletedWith: role.group },
      ),
  );

  return role.getOutputs();
}
