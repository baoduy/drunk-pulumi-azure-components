import * as pulumi from '@pulumi/pulumi';
import * as types from './types';
import { BaseComponent } from './base';
import { getComponentResourceType } from './base/helpers';
import { AppRegistration, AppRegistrationArgs, AzRole, AzRoleArgs, GroupRole, GroupRoleArgs } from './azAd';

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
       * Added to `memberof`. Requires `servicePrincipal.enable`: the service principal is the member.
       */
      memberOfGroups?: string[];
    }
  >;
}

export class EntraIDResources extends BaseComponent<EntraIDResourcesArgs> {
  public readonly groups: Record<string, types.AsOutput<types.GroupRoleOutput>>;
  public readonly groupRoles: Record<string, types.GroupRoleOutputTypes>;
  public readonly appRegistrations: Record<string, ReturnType<AppRegistration['getOutputs']>>;

  constructor(name: string, args: EntraIDResourcesArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('EntraIDResources'), name, args, opts);
    const { groups = {}, groupRoles = {}, appRegistrations = {}, vaultInfo } = args;
    const childOpts = { ...this.childOpts, parent: this };

    this.groups = mapValues(groups, (key, g) => new AzRole(key, g, childOpts).getOutputs());
    this.groupRoles = mapValues(groupRoles, (key, g) => new GroupRole(key, g, childOpts).getOutputs());

    const refs: Record<string, types.AsOutput<types.GroupRoleOutput>> = { ...this.groups };
    for (const [key, role] of Object.entries(this.groupRoles)) {
      refs[`${key}.contributor`] = role.contributor;
      refs[`${key}.readOnly`] = role.readOnly;
    }

    this.appRegistrations = mapValues(appRegistrations, (key, { memberOfGroups, ...app }) => {
      // Not enabled on the caller's behalf: the service principal also gets a password (a new credential).
      if (memberOfGroups?.length && !app.servicePrincipal?.enable)
        throw new Error(
          `EntraIDResources '${name}': app registration '${key}' sets memberOfGroups but not servicePrincipal.enable.`,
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

    this.registerOutputs();
  }

  getOutputs() {
    return { groups: this.groups, groupRoles: this.groupRoles, appRegistrations: this.appRegistrations };
  }
}

function mapValues<T, R>(record: Record<string, T>, fn: (key: string, value: T) => R): Record<string, R> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, fn(key, value)]));
}
