import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import { IntuneRoleAssignmentResource, IntuneRoleDefinitionResource } from '@drunk-pulumi/azure-providers';
import * as types from '../types';
import {
  createInfraRoleGroup,
  infraMemberPim,
  InfraPimGroupArgs,
  InfraPimSettings,
  InfraRoleGroupArgs,
  MDM_ADMIN_GROUP,
  resolveInfraPim,
  slug,
} from './helpers/infraRoleGroup';
import { PimArgs } from './helpers/pim';
import { helpDeskOperatorActions, helpDeskOperatorExcludedActions, intuneBuiltInRoleIds } from './helpers/intuneRoles';

const HELP_DESK_ROLE = 'custom-mdm-help-desk-operator';
const ENGINEER_GROUP = 'ROL INFRA MDM-ENGINEER';

/** Arguments of {@link MDMRoles}. */
export interface MDMRolesArgs {
  /** Turns PIM on for `ROL INFRA MDM-ENGINEER` and `ROL INFRA MDM-ADMIN`. Needs Entra ID P2. Default `false`. */
  enablePIM?: boolean;
  /** Global approvers (user or group object ids) of PIM activations. */
  approvers?: pulumi.Input<string>[];
  /** Component-wide PIM settings of members and owners of the 2 PIM groups; a group's own `pim` wins per setting. */
  pim?: PimArgs<InfraPimSettings>;
  /** Owners of every group this component creates. */
  owners?: pulumi.Input<string>[];
  /**
   * Entra group ids the `custom-mdm-help-desk-operator` Intune assignment covers. Left out, it covers all devices and
   * all licensed users; an empty list is refused.
   */
  supportScopeGroups?: pulumi.Input<string>[];
  /**
   * Entra group ids the 3 built-in Intune role assignments cover. Left out, they cover all devices and all licensed
   * users; an empty list is refused.
   */
  managedScopeGroups?: pulumi.Input<string>[];
  /** `ROL INFRA MDM-HELPDESK`: its standing members. */
  helpdesk?: { members?: pulumi.Input<string>[] };
  /**
   * `ROL INFRA MDM-ENGINEER`: eligible members (only with PIM on), approvers replacing the global ones, and PIM settings
   * overriding the component-wide ones.
   */
  engineer?: InfraPimGroupArgs;
  /**
   * `ROL INFRA MDM-ADMIN`: eligible members (only with PIM on), approvers replacing the global ones, and PIM settings
   * overriding the component-wide ones.
   */
  admin?: InfraPimGroupArgs;
}

/**
 * The PIM settings of the 2 MDM PIM groups, none with PIM off. Throws, naming the group, on a setting outside the
 * limits or an approval with no approver.
 */
export function resolveMDMPim(args: MDMRolesArgs): { engineer?: PimArgs; admin?: PimArgs } {
  if (args.enablePIM !== true) return {};
  return {
    engineer: resolveInfraPim(ENGINEER_GROUP, infraMemberPim(8, false, false), args.pim, args.engineer, args.approvers),
    admin: resolveInfraPim(MDM_ADMIN_GROUP, infraMemberPim(2, true, true), args.pim, args.admin, args.approvers),
  };
}

/**
 * Throws, naming the field, when `supportScopeGroups` or `managedScopeGroups` is given but is not a non-empty list, so
 * an empty or `null` list is never taken as tenant-wide. Creates nothing.
 */
export function validateMDMScopes(args: Pick<MDMRolesArgs, 'supportScopeGroups' | 'managedScopeGroups'>): void {
  (['supportScopeGroups', 'managedScopeGroups'] as const).forEach((field) => {
    const groups: unknown = args[field];
    if (groups !== undefined && !(Array.isArray(groups) && groups.length > 0))
      throw new Error(
        `MDMRoles: ${field} must list at least 1 Entra group id; leave it out for all devices and all licensed users.`,
      );
  });
}

/** The MDM groups 5, 6 and 7 with their Entra roles, Intune roles and optional PIM. */
export class MDMRoles extends BaseComponent<MDMRolesArgs> {
  /** `ROL INFRA MDM-HELPDESK`. */
  public readonly helpdesk: types.AsOutput<types.GroupRoleOutput>;
  /** `ROL INFRA MDM-ENGINEER`. */
  public readonly engineer: types.AsOutput<types.GroupRoleOutput>;
  /** `ROL INFRA MDM-ADMIN`. */
  public readonly admin: types.AsOutput<types.GroupRoleOutput>;

  constructor(name: string, args: MDMRolesArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('MDMRoles'), name, args, opts);

    const { owners, engineer, admin } = args;
    // refuse before any child registers
    const pim = resolveMDMPim(args);
    validateMDMScopes(args);

    this.helpdesk = this.createGroup('helpdesk', {
      displayName: 'ROL INFRA MDM-HELPDESK',
      description:
        'Everyday device and user support: sync, reboot and lock devices in Intune (no wipe, retire, delete or reset), and manage users and passwords. Standing membership for helpdesk technicians.',
      entraRoles: ['Helpdesk Administrator', 'Authentication Administrator'],
      owners,
      members: args.helpdesk?.members,
    });
    this.engineer = this.createGroup('engineer', {
      displayName: ENGINEER_GROUP,
      description:
        'Manage Intune policies, profiles, apps and endpoint security, Entra ID devices and user MFA resets. Eligible through PIM, 8-hour activation.',
      entraRoles: ['Cloud Device Administrator', 'Authentication Administrator', 'Security Reader'],
      owners,
      eligibleMembers: engineer?.eligibleMembers,
      pim: pim.engineer,
    });
    this.admin = this.createGroup('admin', {
      displayName: MDM_ADMIN_GROUP,
      description:
        'Tenant-wide Intune administration, including wipe and retire, plus Entra ID device, user and authentication administration. Eligible through PIM, 2-hour activation with a ticket and approval. 2 members at most.',
      entraRoles: [
        'Intune Administrator',
        'Cloud Device Administrator',
        'Security Reader',
        'User Administrator',
        'Authentication Administrator',
      ],
      owners,
      eligibleMembers: admin?.eligibleMembers,
      pim: pim.admin,
    });

    this.createIntuneRoles();
    this.registerOutputs();
  }

  public getOutputs() {
    return { helpdesk: this.helpdesk, engineer: this.engineer, admin: this.admin };
  }

  private createGroup(key: string, group: InfraRoleGroupArgs) {
    return createInfraRoleGroup(`${this.name}-${key}`, group, this);
  }

  /** The helpdesk custom Intune role and the 4 Intune role assignments of the helpdesk and engineer groups. */
  private createIntuneRoles() {
    const helpDeskRole = new IntuneRoleDefinitionResource(
      `${this.name}-help-desk-operator-role`,
      {
        displayName: HELP_DESK_ROLE,
        description: 'Help Desk Operator without remote wipe, retire, Clean PC, device delete or managed app wipe.',
        allowedResourceActions: helpDeskOperatorActions.filter((a) => !helpDeskOperatorExcludedActions.includes(a)),
      },
      { parent: this },
    );

    const assign = (
      displayName: string,
      roleDefinitionId: pulumi.Input<string>,
      members: pulumi.Input<string>[],
      resourceScopes: pulumi.Input<string>[] | undefined,
    ) =>
      new IntuneRoleAssignmentResource(
        `${this.name}-${displayName}`,
        {
          displayName,
          roleDefinitionId,
          members,
          // a list left out covers all devices and all licensed users; a given list keeps today's inputs
          ...(resourceScopes ? { resourceScopes } : { scopeType: 'allDevicesAndLicensedUsers' as const }),
        },
        { parent: this },
      );

    assign(
      HELP_DESK_ROLE,
      helpDeskRole.id,
      [this.helpdesk.objectId, this.engineer.objectId],
      this.args.supportScopeGroups,
    );
    (['Policy and Profile Manager', 'Application Manager', 'Endpoint Security Manager'] as const).forEach((role) =>
      assign(
        `custom-mdm-${slug(role)}`,
        intuneBuiltInRoleIds[role],
        [this.engineer.objectId],
        this.args.managedScopeGroups,
      ),
    );
  }
}
