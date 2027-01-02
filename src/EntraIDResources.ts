import * as pulumi from '@pulumi/pulumi';
import * as types from './types';
import { BaseComponent } from './base';
import { getComponentResourceType } from './base/helpers';
import {
  AppRegistration,
  AppRegistrationArgs,
  AzRole,
  AzRoleArgs,
  GroupRole,
  GroupRoleArgs,
  InfraPulumiDeployer,
  InfraPulumiDeployerArgs,
  InfraRoles,
  InfraRolesArgs,
  ReadOnlyAgentApp,
  ReadOnlyAgentAppArgs,
  assertInfraPulumiDeployerArgs,
  assertReadOnlyAgentAppArgs,
  resolveInfraRolesArgs,
} from './azAd';

export interface EntraIDResourcesArgs extends types.WithVaultInfo {
  /** Single security groups (`ROL <STACK> <KEY>`), keyed by name. */
  groups?: Record<string, AzRoleArgs>;
  /** Contributor/readOnly group pairs, keyed by name. */
  groupRoles?: Record<string, GroupRoleArgs>;
  /** App registrations, keyed by name. `vaultInfo` defaults to the component's. */
  appRegistrations?: Record<
    string,
    AppRegistrationArgs & {
      /**
       * Groups of this component the app's service principal joins: a `groups` key,
       * or `<groupRoles key>.contributor` / `<groupRoles key>.readOnly`.
       * Added to `memberof`. The service principal is the member, so `servicePrincipal.enable` must not be `false`.
       */
      memberOfGroups?: string[];
    }
  >;
  /**
   * One set of infra roles (`InfraRoles`): the SRE and/or MDM groups under their fixed, tenant-wide names.
   * Give `sre`, `mdm` or both; the one left out is not created.
   */
  infraRoles?: InfraRolesArgs;
  /**
   * Pulumi deployer identities (`InfraPulumiDeployer`), keyed by name. `vaultInfo` defaults to the component's.
   * They sign in with federated credentials and get no client secret unless `enableClientSecret` is on.
   * Protect who can change their federated credentials (break-glass owners only), as they grant everything the
   * identity holds.
   */
  pulumiDeployers?: Record<string, InfraPulumiDeployerArgs>;
  /** Read-only agent apps (`ReadOnlyAgentApp`), keyed by name. `vaultInfo` defaults to the component's. */
  readOnlyAgents?: Record<string, ReadOnlyAgentAppArgs>;
}

export class EntraIDResources extends BaseComponent<EntraIDResourcesArgs> {
  public readonly groups: Record<string, types.AsOutput<types.GroupRoleOutput>>;
  public readonly groupRoles: Record<string, types.GroupRoleOutputTypes>;
  public readonly appRegistrations: Record<string, ReturnType<AppRegistration['getOutputs']>>;
  /** The infra roles groups; `undefined` when `infraRoles` is not given. */
  public readonly infraRoles?: ReturnType<InfraRoles['getOutputs']>;
  /** Each deployer's ids, keyed as in `pulumiDeployers`. */
  public readonly pulumiDeployers: Record<string, ReturnType<InfraPulumiDeployer['getOutputs']>>;
  /** Each read-only agent app's ids, keyed as in `readOnlyAgents`; `{}` when none. */
  public readonly readOnlyAgents: Record<string, ReturnType<ReadOnlyAgentApp['getOutputs']>>;

  constructor(name: string, args: EntraIDResourcesArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('EntraIDResources'), name, args, opts);
    const {
      groups = {},
      groupRoles = {},
      appRegistrations = {},
      infraRoles,
      pulumiDeployers = {},
      readOnlyAgents = {},
      vaultInfo,
    } = args;
    const childOpts = { ...this.childOpts, parent: this };
    const deployers = mapValues(pulumiDeployers, (_key, d) => ({ vaultInfo, ...d }));
    const agents = mapValues(readOnlyAgents, (_key, a) => ({ vaultInfo, ...a }));

    // Refuse bad infra roles, deployers or read-only agents before any child of this component registers.
    if (infraRoles) resolveInfraRolesArgs(infraRoles);
    for (const [key, d] of Object.entries(deployers)) assertInfraPulumiDeployerArgs(key, d);
    for (const [key, a] of Object.entries(agents)) assertReadOnlyAgentAppArgs(key, a);

    this.groups = mapValues(groups, (key, g) => new AzRole(key, g, childOpts).getOutputs());
    this.groupRoles = mapValues(groupRoles, (key, g) => new GroupRole(key, g, childOpts).getOutputs());

    const refs: Record<string, types.AsOutput<types.GroupRoleOutput>> = { ...this.groups };
    for (const [key, role] of Object.entries(this.groupRoles)) {
      refs[`${key}.contributor`] = role.contributor;
      refs[`${key}.readOnly`] = role.readOnly;
    }

    this.appRegistrations = mapValues(appRegistrations, (key, { memberOfGroups, ...app }) => {
      if (memberOfGroups?.length && app.servicePrincipal?.enable === false)
        throw new Error(
          `EntraIDResources '${name}': app registration '${key}' sets memberOfGroups but servicePrincipal.enable is false.`,
        );
      const joined = (memberOfGroups ?? []).map((ref) => {
        if (!refs[ref])
          throw new Error(
            `EntraIDResources '${name}': app registration '${key}' joins unknown group '${ref}'. Known groups: ${Object.keys(refs).join(', ') || '(none)'}.`,
          );
        return refs[ref];
      });
      return new AppRegistration(
        key,
        { vaultInfo, ...app, memberof: [...(app.memberof ?? []), ...joined] },
        childOpts,
      ).getOutputs();
    });

    this.infraRoles = infraRoles && new InfraRoles(name, infraRoles, childOpts).getOutputs();
    this.pulumiDeployers = mapValues(deployers, (key, d) => new InfraPulumiDeployer(key, d, childOpts).getOutputs());
    this.readOnlyAgents = mapValues(agents, (key, a) => new ReadOnlyAgentApp(key, a, childOpts).getOutputs());

    this.registerOutputs();
  }

  getOutputs() {
    return {
      groups: this.groups,
      groupRoles: this.groupRoles,
      appRegistrations: this.appRegistrations,
      infraRoles: this.infraRoles,
      pulumiDeployers: this.pulumiDeployers,
      readOnlyAgents: this.readOnlyAgents,
    };
  }
}

function mapValues<T, R>(record: Record<string, T>, fn: (key: string, value: T) => R): Record<string, R> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, fn(key, value)]));
}
