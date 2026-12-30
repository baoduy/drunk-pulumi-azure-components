/**
 * Shared arrange for the least-privilege role-map tests (DRK-2806): the env groups of stack "sandbox", a
 * resource-group deploy that captures a constructor refusal, and readers over the granted roles.
 * Test infrastructure only — no production code lives here.
 */
import { Captured, settle, withStack } from './pulumiMocks';

export const ENV_READONLY_OID = 'env_readonly_oid';
export const ENV_CONTRIBUTOR_OID = 'env_contributor_oid';

/** The env groups of stack "sandbox", as `ResourceBuilder` hands them to every component. */
export const envGroupRoles = {
  readOnly: { objectId: ENV_READONLY_OID, displayName: 'ROL SANDBOX READONLY' },
  contributor: { objectId: ENV_CONTRIBUTOR_OID, displayName: 'ROL SANDBOX CONTRIBUTOR' },
};

/** Mock state that gives every Entra group an object id of `<resource name>_oid`. */
export const groupOidState = (args: { type: string; name: string }) =>
  args.type === 'azuread:index/group:Group' ? { objectId: `${args.name}_oid` } : {};

/** Lets registrations still in flight (a refused constructor, an `apply`) land on this case's mock monitor. */
export async function drain() {
  for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** The package's role-assignment components, with the role name each one grants. */
export const roleAssignmentsOf = (captured: Captured[]) =>
  captured.filter((c) => c.type === 'drunk:azure:RoleAssignment').map((c) => ({ name: c.name, ...c.inputs }));

/** Sorted role names granted to `principalId`, optionally only on `scope`. */
export const rolesGranted = (captured: Captured[], principalId: string, scope?: string) =>
  roleAssignmentsOf(captured)
    .filter((a) => a.principalId === principalId && (scope === undefined || a.scope === scope))
    .map((a) => a.roleName as string)
    .sort();

export const ofType = (captured: Captured[], type: string) => captured.filter((c) => c.type === type);

/**
 * Deploys resource group "rg-sandbox" in stack "sandbox" with its env groups. `roleAssignments` is built from the
 * freshly loaded role map; omit it for "no list". Returns the error that fails the preview, if any.
 */
export async function deployRsGroup(roleAssignments?: (rsRoleDefinitions: Record<string, any>) => unknown) {
  const { pulumi, RsGroup, rsRoleDefinitions, captured } = withStack('sandbox', (p) => ({
    pulumi: p,
    RsGroup: require('../../src/common/RsGroup').RsGroup,
    rsRoleDefinitions: require('../../src/azAd/helpers/rsRoleDefinition').rsRoleDefinitions,
  }));
  let error: Error | undefined;
  try {
    const rg = new RsGroup('rg-sandbox', {
      groupRoles: envGroupRoles,
      roleAssignments: roleAssignments?.(rsRoleDefinitions),
    });
    await settle(pulumi, rg.id);
  } catch (e) {
    error = e as Error;
    await drain();
  }
  return { error, captured };
}
