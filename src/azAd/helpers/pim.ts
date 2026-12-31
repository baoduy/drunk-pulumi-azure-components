import * as azAd from '@pulumi/azuread';
import * as pulumi from '@pulumi/pulumi';
import _ from 'lodash';

/** What a PIM activation requires on top of the user's sign-in. */
export type PimActivationRequirement = 'None' | 'MFA';

/** The PIM expiry periods Entra offers: 15 days, 1, 3 and 6 months, 1 year. */
export type PimExpiry = 'P15D' | 'P30D' | 'P90D' | 'P180D' | 'P365D';

/** PIM settings of one group role (member or owner). Every field is optional and falls back to {@link PIM_DEFAULTS}. */
export interface PimRoleSettings {
  /** Longest activation in whole hours, 1–24. Default `12`. */
  maxActivationHours?: number;
  /** Default `MFA`. */
  activationRequirement?: PimActivationRequirement;
  /** Justification on activation. Default `true`. */
  requireJustification?: boolean;
  /** Ticket information on activation. Default `true`. */
  requireTicketInfo?: boolean;
  /** Approval to activate. Default `false`; `true` needs at least 1 approver. */
  requireApproval?: boolean;
  /** User or group object ids that approve activations; used only when `requireApproval` is `true`. */
  approvers?: pulumi.Input<string>[];
  /** Permanent eligible assignments. Default `false`. */
  allowPermanentEligible?: boolean;
  /** Expiry of eligible assignments when they are not permanent. Default `P180D`. */
  eligibleExpiry?: PimExpiry;
  /** Permanent active assignments. Default `false`. */
  allowPermanentActive?: boolean;
  /** Expiry of active assignments when they are not permanent. Default `P180D`. */
  activeExpiry?: PimExpiry;
  /** MFA on active assignment. Default `true`. */
  requireMfaOnActiveAssignment?: boolean;
  /** Justification on active assignment. Default `true`. */
  requireJustificationOnActiveAssignment?: boolean;
}

/** PIM settings for the member role and the owner role of a group. */
export interface PimArgs<TSettings = PimRoleSettings> {
  members?: TSettings;
  owners?: TSettings;
}

/** The group role a PIM policy governs. */
export type PimRole = 'member' | 'owner';

/** {@link PimRoleSettings} with every default filled in. */
export type ResolvedPimSettings = Required<Omit<PimRoleSettings, 'approvers'>> & Pick<PimRoleSettings, 'approvers'>;

/** The defaults of every PIM setting: the strict side. */
export const PIM_DEFAULTS: Required<Omit<PimRoleSettings, 'approvers'>> = {
  maxActivationHours: 12,
  activationRequirement: 'MFA',
  requireJustification: true,
  requireTicketInfo: true,
  requireApproval: false,
  allowPermanentEligible: false,
  eligibleExpiry: 'P180D',
  allowPermanentActive: false,
  activeExpiry: 'P180D',
  requireMfaOnActiveAssignment: true,
  requireJustificationOnActiveAssignment: true,
};

const ACTIVATION_REQUIREMENTS: PimActivationRequirement[] = ['None', 'MFA'];
const EXPIRIES: PimExpiry[] = ['P15D', 'P30D', 'P90D', 'P180D', 'P365D'];

/**
 * Fills the defaults into `settings` and checks the limits; throws `<displayName> <role>: …` for a value outside
 * them, or for approval required with no approver. Runs before any resource registers.
 */
export function validatePim(displayName: string, role: PimRole, settings: PimRoleSettings = {}): ResolvedPimSettings {
  const s: ResolvedPimSettings = _.defaults({}, settings, PIM_DEFAULTS);
  const refuse = (problem: string) => {
    throw new Error(`${displayName} ${role}: ${problem}`);
  };

  const hours = s.maxActivationHours;
  if (!Number.isInteger(hours) || hours < 1 || hours > 24)
    refuse(`maxActivationHours must be a whole number of hours from 1 to 24, got ${hours}.`);
  if (!ACTIVATION_REQUIREMENTS.includes(s.activationRequirement))
    refuse(
      `activationRequirement must be one of ${ACTIVATION_REQUIREMENTS.join(', ')}, got ${s.activationRequirement}.`,
    );
  (['eligibleExpiry', 'activeExpiry'] as const).forEach((field) => {
    if (!EXPIRIES.includes(s[field])) refuse(`${field} must be one of ${EXPIRIES.join(', ')}, got ${s[field]}.`);
  });
  if (s.requireApproval && !s.approvers?.length) refuse('approval is required but no approver is given.');

  return s;
}

/** `P180D` → 180. */
export const expiryDays = (expiry: PimExpiry) => Number(expiry.slice(1, -1));

/** The PIM approver `type` of a user or group object id; any other directory object refuses the deploy. */
export function approverType(displayName: string, objectId: pulumi.Input<string>, parent: pulumi.Resource) {
  return azAd.getDirectoryObjectOutput({ objectId }, { parent }).apply((o) => {
    if (o.type === 'User') return 'singleUser';
    if (o.type === 'Group') return 'groupMembers';
    throw new Error(`${displayName}: PIM approver ${o.objectId} is a ${o.type}; only a user or a group can approve.`);
  });
}

/** The PIM policy of `role` on the group `groupId`, from settings {@link validatePim} resolved. */
export function createPimPolicy(
  name: string,
  displayName: string,
  groupId: pulumi.Input<string>,
  role: PimRole,
  s: ResolvedPimSettings,
  opts: pulumi.CustomResourceOptions & { parent: pulumi.Resource },
) {
  const emails = { defaultRecipients: true, notificationLevel: 'All' };
  const toAll = { adminNotifications: emails, approverNotifications: emails, assigneeNotifications: emails };

  return new azAd.GroupRoleManagementPolicy(
    name,
    {
      groupId,
      roleId: role,
      activationRules: {
        // the provider takes PT30M..PT23H30M or P1D, never PT24H
        maximumDuration: s.maxActivationHours === 24 ? 'P1D' : `PT${s.maxActivationHours}H`,
        requireMultifactorAuthentication: s.activationRequirement === 'MFA',
        requireJustification: s.requireJustification,
        requireTicketInfo: s.requireTicketInfo,
        requireApproval: s.requireApproval,
        approvalStage: s.requireApproval
          ? {
              primaryApprovers: s.approvers!.map((objectId) => ({
                objectId,
                type: approverType(displayName, objectId, opts.parent),
              })),
            }
          : undefined,
      },
      eligibleAssignmentRules: {
        expirationRequired: !s.allowPermanentEligible,
        expireAfter: s.allowPermanentEligible ? undefined : s.eligibleExpiry,
      },
      activeAssignmentRules: {
        expirationRequired: !s.allowPermanentActive,
        expireAfter: s.allowPermanentActive ? undefined : s.activeExpiry,
        requireMultifactorAuthentication: s.requireMfaOnActiveAssignment,
        requireJustification: s.requireJustificationOnActiveAssignment,
      },
      notificationRules: { activeAssignments: toAll, eligibleActivations: toAll, eligibleAssignments: toAll },
    },
    opts,
  );
}
