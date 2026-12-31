import * as azAd from '@pulumi/azuread';
import * as pulumi from '@pulumi/pulumi';

import { BaseComponent } from '../base/BaseComponent';
import { getComponentResourceType } from '../base/helpers';
import { stackInfo } from '../helpers';
import * as types from '../types';
import { createPimPolicy, expiryDays, PimArgs, PimRole, ResolvedPimSettings, validatePim } from './helpers/pim';

export type { PimActivationRequirement, PimArgs, PimExpiry, PimRoleSettings } from './helpers/pim';

export interface AzRoleArgs extends Partial<Pick<azAd.GroupArgs, 'owners' | 'preventDuplicateNames' | 'description'>> {
  /** Direct, standing members. They stay standing members when PIM is on. */
  members?: pulumi.Input<string>[];
  /** `true` names the group `ROL <NAME>` instead of `ROL <STACK> <NAME>`. Default `false`. */
  disableStackPrefix?: boolean;
  /** Makes the group role-assignable. Changing it recreates the group in Entra. Default `false`. */
  assignableToRole?: boolean;
  /** Turns on PIM: one policy for the member role and one for the owner role. Needs Entra ID P2. Default `false`. */
  enablePIM?: boolean;
  /** User or group object ids made PIM eligible members; used only with PIM on. */
  eligibleMembers?: pulumi.Input<string>[];
  /** User or group object ids made PIM eligible owners; used only with PIM on. */
  eligibleOwners?: pulumi.Input<string>[];
  /** PIM settings of the member and the owner role; used only with PIM on. */
  pim?: PimArgs;
}

type ResolvedPim = Record<PimRole, ResolvedPimSettings>;

export class AzRole extends BaseComponent<AzRoleArgs> {
  public readonly group: azAd.Group;

  constructor(name: string, args: AzRoleArgs = {}, opts?: pulumi.ComponentResourceOptions) {
    const rsName = `rol-${name.toLowerCase().replace(/\s+/g, '-')}`;
    const roleName =
      args.disableStackPrefix || name.includes(stackInfo.stack)
        ? `ROL ${name}`.toUpperCase()
        : `ROL ${stackInfo.stack} ${name}`.toUpperCase();
    // refuse a PIM setting outside its limits before any resource registers
    const pim: ResolvedPim | undefined = args.enablePIM
      ? {
          member: validatePim(roleName, 'member', args.pim?.members),
          owner: validatePim(roleName, 'owner', args.pim?.owners),
        }
      : undefined;
    super(getComponentResourceType('AzRole'), rsName, args, opts);

    this.group = this.createGroup(roleName);
    this.createMembers(this.group);
    if (pim) this.createPim(roleName, this.group, pim);

    this.registerOutputs();
  }

  public getOutputs(): types.AsOutput<types.GroupRoleOutput> {
    return {
      objectId: this.group.objectId,
      displayName: this.group.displayName,
    };
  }

  private createGroup(roleName: string) {
    const { description, owners, preventDuplicateNames, assignableToRole } = this.args;

    return new azAd.Group(
      this.name,
      {
        displayName: roleName,
        description: description ?? roleName,
        owners: owners,
        preventDuplicateNames,
        securityEnabled: true,
        mailEnabled: false,
        assignableToRole: assignableToRole ?? false,
      },
      { parent: this, ignoreChanges: ['members'], deleteBeforeReplace: true },
    );
  }

  private createMembers(group: azAd.Group) {
    const { members } = this.args;
    if (!members || members.length === 0) return;

    pulumi.output(members).apply((ms) =>
      ms.map(
        (m) =>
          new azAd.GroupMember(
            `${this.name}-mb-${m}`,
            {
              memberObjectId: m,
              groupObjectId: group.objectId,
            },
            { dependsOn: group, parent: this, deletedWith: group, deleteBeforeReplace: true },
          ),
      ),
    );
  }

  /** The member and owner PIM policies, and an eligibility schedule per eligible member and owner. */
  private createPim(roleName: string, group: azAd.Group, pim: ResolvedPim) {
    const eligible: Record<PimRole, pulumi.Input<string>[] | undefined> = {
      member: this.args.eligibleMembers,
      owner: this.args.eligibleOwners,
    };

    (['member', 'owner'] as const).forEach((role) => {
      const settings = pim[role];
      const policy = createPimPolicy(`${this.name}-pim-${role}`, roleName, group.objectId, role, settings, {
        parent: this,
        deletedWith: group,
      });

      const principals = eligible[role];
      if (!principals?.length) return;
      // a non-permanent assignment ends one expiry period after it is first created; renewal is manual
      const expirationDate = settings.allowPermanentEligible
        ? undefined
        : new Date(Date.now() + expiryDays(settings.eligibleExpiry) * 86_400_000).toISOString();
      pulumi.output(principals).apply((ps) =>
        ps.map(
          (p) =>
            new azAd.PrivilegedAccessGroupEligibilitySchedule(
              `${this.name}-eligible-${role}-${p}`,
              {
                groupId: group.objectId,
                principalId: p,
                assignmentType: role,
                permanentAssignment: settings.allowPermanentEligible,
                expirationDate,
              },
              { parent: this, dependsOn: policy, deletedWith: group, ignoreChanges: ['expirationDate'] },
            ),
        ),
      );
    });
  }
}
