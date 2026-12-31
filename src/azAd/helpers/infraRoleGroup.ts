import * as azAd from '@pulumi/azuread';
import * as pulumi from '@pulumi/pulumi';
import * as types from '../../types';
import { EntraRoleName, entraRoleTemplateIds } from './entraRoles';

/** PIM settings of a privileged `ROL INFRA` group. Internal to the SRE and MDM roles components. */
export interface InfraRolePimArgs {
  /** Longest activation, as an ISO 8601 duration (`PT4H`). */
  maximumDuration: string;
  requireTicketInfo: boolean;
  /** Activation approvers; activation needs approval only when given. */
  approvers?: pulumi.Input<string>[];
  /** Added as permanent eligible members. */
  eligibleMembers?: pulumi.Input<string>[];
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
  /** Turns PIM on for the group; omit for no PIM setting. */
  pim?: InfraRolePimArgs;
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

/** Creates the group with its Entra roles, standing members and, when `pim` is given, its PIM policy and eligibility. */
export function createInfraRoleGroup(
  name: string,
  args: InfraRoleGroupArgs,
  parent: pulumi.Resource,
): types.AsOutput<types.GroupRoleOutput> {
  const group = new azAd.Group(
    name,
    {
      displayName: args.displayName,
      description: args.description,
      owners: args.owners,
      preventDuplicateNames: true,
      securityEnabled: true,
      mailEnabled: false,
      assignableToRole: true,
    },
    { parent, ignoreChanges: ['members'], deleteBeforeReplace: true },
  );

  args.entraRoles.forEach(
    (role) =>
      new azAd.DirectoryRoleAssignment(
        `${name}-${slug(role)}`,
        { roleId: entraRoleTemplateIds[role], principalObjectId: group.objectId, directoryScopeId: '/' },
        { parent, deletedWith: group },
      ),
  );

  if (args.members?.length) {
    pulumi
      .output(args.members)
      .apply((ms) =>
        ms.map(
          (m) =>
            new azAd.GroupMember(
              `${name}-mb-${m}`,
              { groupObjectId: group.objectId, memberObjectId: m },
              { parent, dependsOn: group, deletedWith: group, deleteBeforeReplace: true },
            ),
        ),
      );
  }

  if (args.pim) createPim(name, args.displayName, group, args.pim, parent);

  return { objectId: group.objectId, displayName: group.displayName };
}

/** The PIM approver `type` of a user or group object id; any other directory object refuses the deploy. */
export function approverType(displayName: string, objectId: pulumi.Input<string>, parent: pulumi.Resource) {
  return azAd.getDirectoryObjectOutput({ objectId }, { parent }).apply((o) => {
    if (o.type === 'User') return 'singleUser';
    if (o.type === 'Group') return 'groupMembers';
    throw new Error(`${displayName}: PIM approver ${o.objectId} is a ${o.type}; only a user or a group can approve.`);
  });
}

function createPim(
  name: string,
  displayName: string,
  group: azAd.Group,
  pim: InfraRolePimArgs,
  parent: pulumi.Resource,
) {
  const emails = { defaultRecipients: true, notificationLevel: 'All' };
  const policy = new azAd.GroupRoleManagementPolicy(
    `${name}-pim`,
    {
      groupId: group.objectId,
      roleId: 'member',
      activationRules: {
        maximumDuration: pim.maximumDuration,
        requireMultifactorAuthentication: true,
        requireJustification: true,
        requireTicketInfo: pim.requireTicketInfo,
        requireApproval: pim.approvers !== undefined,
        approvalStage: pim.approvers && {
          primaryApprovers: pim.approvers.map((objectId) => ({
            objectId,
            type: approverType(displayName, objectId, parent),
          })),
        },
      },
      // eligible members are added with no end date
      eligibleAssignmentRules: { expirationRequired: false },
      notificationRules: {
        eligibleActivations: {
          adminNotifications: emails,
          approverNotifications: emails,
          assigneeNotifications: emails,
        },
      },
    },
    { parent, deletedWith: group },
  );

  if (!pim.eligibleMembers?.length) return;
  pulumi
    .output(pim.eligibleMembers)
    .apply((ms) =>
      ms.map(
        (m) =>
          new azAd.PrivilegedAccessGroupEligibilitySchedule(
            `${name}-eligible-${m}`,
            { groupId: group.objectId, principalId: m, assignmentType: 'member', permanentAssignment: true },
            { parent, dependsOn: policy, deletedWith: group },
          ),
      ),
    );
}
