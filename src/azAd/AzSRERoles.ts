import * as auth from '@pulumi/azure-native/authorization';
import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import * as types from '../types';
import {
  createInfraRoleGroup,
  infraMemberPim,
  InfraPimGroupArgs,
  InfraPimSettings,
  InfraRoleGroupArgs,
  PLATFORM_ADMIN_GROUP,
  resolveInfraPim,
  slug,
} from './helpers/infraRoleGroup';
import { PimArgs } from './helpers/pim';
import { RoleAssignment } from './RoleAssignment';

export type { InfraPimGroupArgs, InfraPimSettings } from './helpers/infraRoleGroup';

const READ_SET = ['Reader', 'Azure Kubernetes Service Cluster User Role', 'Azure Kubernetes Service RBAC Reader'];
const OPERATE_SET = ['Contributor', 'Azure Kubernetes Service RBAC Cluster Admin', 'Key Vault Secrets Officer'];
const DEVELOPER_SET = [
  'Reader',
  'Key Vault Secrets User',
  'Azure Kubernetes Service Cluster User Role',
  'Azure Kubernetes Service RBAC Reader',
];
/** Reads the keys `pulumi preview` needs, one action per service the package reads keys of; no write, no delete. */
const KEY_READ_ACTIONS = [
  'Microsoft.Cache/redis/listKeys/action',
  'Microsoft.Cache/redisEnterprise/databases/listKeys/action',
  'Microsoft.AppConfiguration/configurationStores/ListKeys/action',
  'Microsoft.SignalRService/SignalR/listkeys/action',
  'Microsoft.Storage/storageAccounts/listkeys/action',
  'Microsoft.ServiceBus/namespaces/authorizationRules/listkeys/action',
  'Microsoft.Search/searchServices/listQueryKeys/action',
];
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
  pim?: PimArgs<InfraPimSettings>;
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
  prodOperator?: InfraPimGroupArgs;
  /**
   * `ROL INFRA AZ-SRE-PLATFORM-ADMIN`: eligible members (only with PIM on), approvers replacing the global ones, and PIM settings
   * overriding the component-wide ones.
   */
  platformAdmin?: InfraPimGroupArgs;
  /**
   * `ROL INFRA AS CODE AZ-DEVELOPER`: its standing members. Optional; left out, the group is not created. It gets
   * read-only roles plus a custom key-read role on the non-production subscriptions only, enough to run
   * `pulumi preview`; no PIM, no Entra role.
   */
  infraAsCodeDeveloper?: { members?: pulumi.Input<string>[] };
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

/** The SRE groups 1, 2, 3, 4 and 8, plus the opt-in infrastructure-as-code developer group, with their Entra roles, Azure roles per subscription and optional PIM. */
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
  /** `ROL INFRA AS CODE AZ-DEVELOPER`; `undefined` when `infraAsCodeDeveloper` is not given. */
  public readonly infraAsCodeDeveloper?: types.AsOutput<types.GroupRoleOutput>;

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
    if (args.infraAsCodeDeveloper) this.infraAsCodeDeveloper = this.createDeveloperGroup(args, nonProd);

    this.registerOutputs();
  }

  public getOutputs() {
    return {
      reader: this.reader,
      nonProdOperator: this.nonProdOperator,
      prodOperator: this.prodOperator,
      platformAdmin: this.platformAdmin,
      auditReader: this.auditReader,
      // only when given, so the outputs keep their 5 keys otherwise
      ...(this.infraAsCodeDeveloper && { infraAsCodeDeveloper: this.infraAsCodeDeveloper }),
    };
  }

  /** The developer group with {@link DEVELOPER_SET} and the custom key-read role on each of `nonProd`. */
  private createDeveloperGroup(args: AzSRERolesArgs, nonProd: SRESubscription[]) {
    const key = 'iac-developer';
    const output = this.createGroup(
      key,
      {
        displayName: 'ROL INFRA AS CODE AZ-DEVELOPER',
        description:
          'Preview infrastructure-as-code changes on the Non-Prod subscription: read Azure resources, AKS and Key Vault secrets, and list the keys a preview reads. No change rights, nothing on Production. Standing membership for developers.',
        entraRoles: [],
        owners: args.owners,
        members: args.infraAsCodeDeveloper?.members,
      },
      nonProd,
      DEVELOPER_SET,
    );
    if (nonProd.length > 0) this.grantKeyRead(`${this.name}-${key}`, output.objectId, nonProd);
    return output;
  }

  /** The custom key-read role on each of `nonProd` (not empty), assigned to the group `principalId`. */
  private grantKeyRead(name: string, principalId: pulumi.Input<string>, nonProd: SRESubscription[]) {
    const scopes = nonProd.map((sub) => `/subscriptions/${sub.id}`);
    // custom role names are tenant-unique, so one definition is shared by every non-prod subscription; the name carries
    // its scope subscription, so the replacement a scope change forces (created before the old one is deleted) gets a new one
    const role = new auth.RoleDefinition(
      `${name}-key-read`,
      {
        roleName: `Infra As Code Key Reader (${nonProd[0].id})`,
        description: 'Lists the access keys pulumi preview reads; cannot create, change or delete any resource.',
        scope: scopes[0],
        assignableScopes: scopes,
        permissions: [{ actions: KEY_READ_ACTIONS, notActions: [], dataActions: [], notDataActions: [] }],
      },
      { parent: this },
    );
    nonProd.forEach(
      (sub, i) =>
        new auth.RoleAssignment(
          `${name}-${sub.id}-key-read`,
          { principalId, principalType: 'Group', roleDefinitionId: role.id, scope: scopes[i] },
          { dependsOn: role, parent: this },
        ),
    );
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
