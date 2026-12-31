import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import * as types from '../types';
import { createInfraRoleGroup, InfraRoleGroupArgs, resolveApprovers, slug } from './helpers/infraRoleGroup';
import { RoleAssignment } from './RoleAssignment';

const READ_SET = ['Reader', 'Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Reader'];
const OPERATE_SET = ['Contributor', 'Azure Kubernetes Service RBAC Cluster Admin', 'Key Vault Secrets Officer'];
const PLATFORM_ADMIN = 'ROL INFRA AZ-SRE-PLATFORM-ADMIN';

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
  /** Owners of every group this component creates. */
  owners?: pulumi.Input<string>[];
  /** `ROL INFRA AZ-SRE-READER`: its standing members. */
  reader?: { members?: pulumi.Input<string>[] };
  /** `ROL INFRA AZ-SRE-NONPROD-OPERATOR`: its standing members. */
  nonProdOperator?: { members?: pulumi.Input<string>[] };
  /** `ROL INFRA AZ-SRE-PROD-OPERATOR`: eligible members (only with PIM on) and approvers replacing the global ones. */
  prodOperator?: { eligibleMembers?: pulumi.Input<string>[]; approvers?: pulumi.Input<string>[] };
  /** `ROL INFRA AZ-SRE-PLATFORM-ADMIN`: eligible members (only with PIM on) and approvers replacing the global ones. */
  platformAdmin?: { eligibleMembers?: pulumi.Input<string>[]; approvers?: pulumi.Input<string>[] };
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
    const pim = args.enablePIM === true;
    // refuse before any child registers
    const adminApprovers = pim ? resolveApprovers(PLATFORM_ADMIN, platformAdmin?.approvers, args.approvers) : undefined;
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
        displayName: 'ROL INFRA AZ-SRE-PROD-OPERATOR',
        description:
          'Change and fix the Production subscription: Azure resources, AKS clusters, Key Vault secrets and Defender alerts. Eligible through PIM, 4-hour activation with a ticket.',
        entraRoles: ['Security Operator'],
        owners,
        pim: pim
          ? { maximumDuration: 'PT4H', requireTicketInfo: true, eligibleMembers: prodOperator?.eligibleMembers }
          : undefined,
      },
      prod,
      OPERATE_SET,
    );
    this.platformAdmin = this.createGroup(
      'platform-admin',
      {
        displayName: PLATFORM_ADMIN,
        description:
          'Owner of every Azure subscription and Security Administrator in Entra ID, including granting access. Eligible through PIM, 2-hour activation with a ticket and approval. 2 members at most.',
        entraRoles: ['Security Administrator'],
        owners,
        pim: pim
          ? {
              maximumDuration: 'PT2H',
              requireTicketInfo: true,
              approvers: adminApprovers,
              eligibleMembers: platformAdmin?.eligibleMembers,
            }
          : undefined,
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
