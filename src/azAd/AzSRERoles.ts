import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import * as types from '../types';
import {
  createInfraRoleGroup,
  infraMemberPim,
  InfraRoleGroupArgs,
  PLATFORM_ADMIN_GROUP,
  resolveInfraPim,
  slug,
} from './helpers/infraRoleGroup';
import { PimArgs, PimRoleSettings } from './helpers/pim';
import { RoleAssignment } from './RoleAssignment';

const READ_SET = ['Reader', 'Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Reader'];
const OPERATE_SET = ['Contributor', 'Azure Kubernetes Service RBAC Cluster Admin', 'Key Vault Secrets Officer'];
const PROD_OPERATOR_GROUP = 'ROL INFRA AZ-SRE-PROD-OPERATOR';

/** An Azure subscription the SRE groups get their Azure roles on. */
export interface SRESubscription {
  /** The Azure subscription id. */
  id: string;
  /** `true` for a production subscription. */
  isPrd: boolean;
}

/** Arguments of {@link AzSRERoles}. */
export interface AzSRERolesArgs {
  /** The subscriptions the SRE groups get their Azure roles on, each marked production or not. */
  subscriptions: SRESubscription[];
  /** Turns PIM on for `ROL INFRA AZ-SRE-PROD-OPERATOR` and `ROL INFRA AZ-SRE-PLATFORM-ADMIN`. Needs Entra ID P2. Default `false`. */
  enablePIM?: boolean;
  /** Global approvers (user or group object ids) of PIM activations. */
  approvers?: pulumi.Input<string>[];
  /** Component-wide PIM settings of members and owners of the 2 PIM groups; a group's own `pim` wins per setting. */
  pim?: PimArgs<Omit<PimRoleSettings, 'approvers'>>;
  /** Owners of every group this component creates. */
  owners?: pulumi.Input<string>[];
  /** `ROL INFRA AZ-SRE-READER`: its standing members. */
  reader?: { members?: pulumi.Input<string>[] };
  /** `ROL INFRA AZ-SRE-NONPROD-OPERATOR`: its standing members. */
  nonProdOperator?: { members?: pulumi.Input<string>[] };
  /**
   * `ROL INFRA AZ-SRE-PROD-OPERATOR`: eligible members (only with PIM on), approvers replacing the global ones, and PIM settings
   * overriding the component-wide ones.
   */
  prodOperator?: {
    eligibleMembers?: pulumi.Input<string>[];
    approvers?: pulumi.Input<string>[];
    pim?: PimArgs<Omit<PimRoleSettings, 'approvers'>>;
  };
  /**
   * `ROL INFRA AZ-SRE-PLATFORM-ADMIN`: eligible members (only with PIM on), approvers replacing the global ones, and PIM settings
   * overriding the component-wide ones.
   */
  platformAdmin?: {
    eligibleMembers?: pulumi.Input<string>[];
    approvers?: pulumi.Input<string>[];
    pim?: PimArgs<Omit<PimRoleSettings, 'approvers'>>;
  };
}

/**
 * The PIM settings of the 2 SRE PIM groups, none with PIM off. Throws, naming the group, on a setting outside the
 * limits or an approval with no approver.
 */
export function resolveSREPim(args: AzSRERolesArgs): { prodOperator?: PimArgs; platformAdmin?: PimArgs } {
  if (args.enablePIM !== true) return {};
  return {
    prodOperator: resolveInfraPim(
      PROD_OPERATOR_GROUP,
      infraMemberPim(4, true, false),
      args.pim,
      args.prodOperator,
      args.approvers,
    ),
    platformAdmin: resolveInfraPim(
      PLATFORM_ADMIN_GROUP,
      infraMemberPim(2, true, true),
      args.pim,
      args.platformAdmin,
      args.approvers,
    ),
  };
}

/** The SRE groups 1, 2, 3, 4 and 8 with their Entra roles, Azure roles per subscription and optional PIM. */
export class AzSRERoles extends BaseComponent<AzSRERolesArgs> {
  /** `ROL INFRA AZ-SRE-READER`. */
  public readonly reader: types.AsOutput<types.GroupRoleOutput>;
  /** `ROL INFRA AZ-SRE-NONPROD-OPERATOR`. */
  public readonly nonProdOperator: types.AsOutput<types.GroupRoleOutput>;
  /** `ROL INFRA AZ-SRE-PROD-OPERATOR`. */
  public readonly prodOperator: types.AsOutput<types.GroupRoleOutput>;
  /** `ROL INFRA AZ-SRE-PLATFORM-ADMIN`. */
  public readonly platformAdmin: types.AsOutput<types.GroupRoleOutput>;
  /** `ROL INFRA SEC-AUDIT-READER`. */
  public readonly auditReader: types.AsOutput<types.GroupRoleOutput>;

  constructor(name: string, args: AzSRERolesArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('AzSRERoles'), name, args, opts);

    const { subscriptions, owners, prodOperator, platformAdmin } = args;
    // refuse before any child registers
    const pim = resolveSREPim(args);
    const nonProd = subscriptions.filter((s) => !s.isPrd);
    const prod = subscriptions.filter((s) => s.isPrd);

    this.reader = this.createGroup(
      'reader',
      {
        displayName: 'ROL INFRA AZ-SRE-READER',
        description:
          'Read-only access to both Azure subscriptions (Production and Non-Prod), including AKS and Defender. Standing membership for SRE engineers.',
        entraRoles: ['Security Reader'],
        owners,
        members: args.reader?.members,
      },
      subscriptions,
      READ_SET,
    );
    this.nonProdOperator = this.createGroup(
      'nonprod-operator',
      {
        displayName: 'ROL INFRA AZ-SRE-NONPROD-OPERATOR',
        description:
          'Operate the Non-Prod subscription (Dev and Sandbox): change Azure resources, administer AKS clusters and manage Key Vault secrets. Standing membership for SRE engineers.',
        entraRoles: [],
        owners,
        members: args.nonProdOperator?.members,
      },
      nonProd,
      OPERATE_SET,
    );
    this.prodOperator = this.createGroup(
      'prod-operator',
      {
        displayName: PROD_OPERATOR_GROUP,
        description:
          'Change and fix the Production subscription: Azure resources, AKS clusters, Key Vault secrets and Defender alerts. Eligible through PIM, 4-hour activation with a ticket.',
        entraRoles: ['Security Operator'],
        owners,
        eligibleMembers: prodOperator?.eligibleMembers,
        pim: pim.prodOperator,
      },
      prod,
      OPERATE_SET,
    );
    this.platformAdmin = this.createGroup(
      'platform-admin',
      {
        displayName: PLATFORM_ADMIN_GROUP,
        description:
          'Owner of every Azure subscription and Security Administrator in Entra ID, including granting access. Eligible through PIM, 2-hour activation with a ticket and approval. 2 members at most.',
        entraRoles: ['Security Administrator'],
        owners,
        eligibleMembers: platformAdmin?.eligibleMembers,
        pim: pim.platformAdmin,
      },
      subscriptions,
      ['Owner'],
    );
    // members of the audit group stay manual
    this.auditReader = this.createGroup(
      'audit-reader',
      {
        displayName: 'ROL INFRA SEC-AUDIT-READER',
        description:
          'Read-only access to Entra ID, Intune, Defender and every Azure subscription for auditors. Active membership with an end date.',
        entraRoles: ['Global Reader'],
        owners,
      },
      subscriptions,
      ['Reader'],
    );

    this.registerOutputs();
  }

  public getOutputs() {
    return {
      reader: this.reader,
      nonProdOperator: this.nonProdOperator,
      prodOperator: this.prodOperator,
      platformAdmin: this.platformAdmin,
      auditReader: this.auditReader,
    };
  }

  /** Creates the group and grants it each of `azureRoles` on each of `subscriptions`. */
  private createGroup(key: string, group: InfraRoleGroupArgs, subscriptions: SRESubscription[], azureRoles: string[]) {
    const name = `${this.name}-${key}`;
    const output = createInfraRoleGroup(name, group, this);

    subscriptions.forEach((sub) =>
      azureRoles.forEach(
        (roleName) =>
          new RoleAssignment(
            `${name}-${sub.id}-${slug(roleName)}`,
            { principalId: output.objectId, principalType: 'Group', roleName, scope: `/subscriptions/${sub.id}` },
            { parent: this },
          ),
      ),
    );

    return output;
  }
}
