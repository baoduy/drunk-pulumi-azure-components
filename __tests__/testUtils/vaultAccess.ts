import * as path from 'node:path';
import { entraIdCalls, Invoke, setIsTesting } from './entraIdMocks';
import { aksState, Captured, mockAksFetch, settle, withStack } from './pulumiMocks';

/**
 * Shared harness for the DRK-2806 vault-access and group-description acceptance tests (test infrastructure only).
 *
 * Every deploy runs under stack "sandbox" with pipeline identity "deploy-sandbox" as the identity running
 * `pulumi up` (`azureEnv.currentPrincipal`, which is `''` under jest without this).
 */

export const STACK = 'sandbox';
export const DEPLOYER = 'deploy-sandbox';

export const GROUP = 'azuread:index/group:Group';
export const MEMBER = 'azuread:index/groupMember:GroupMember';
export const ASSIGNMENT = 'azure-native:authorization:RoleAssignment';
export const UAI = 'azure-native:managedidentity:UserAssignedIdentity';

/** Built-in role id (GUID) of `Key Vault Crypto Officer`. */
export const KEY_VAULT_CRYPTO_OFFICER = '14b46e9e-c2b7-41b4-b07b-48a6ebf60603';

export const rsGroup = { resourceGroupName: 'rg-sandbox', location: 'southeastasia' };

/** Vault "kv-sandbox" as a component receives it (`vaultInfo`): it carries its own readOnly and contributor groups. */
export const kvSandbox = {
  id: 'kv-sandbox_id',
  resourceName: 'kv-sandbox',
  resourceGroupName: 'rg-sandbox',
  groupRoles: {
    readOnly: { objectId: 'kv-sandbox-readonly_oid', displayName: 'ROL KV-SANDBOX-KV READONLY' },
    contributor: { objectId: 'kv-sandbox-contributor_oid', displayName: 'ROL KV-SANDBOX-KV CONTRIBUTOR' },
  },
};

/** Shared default identity "uid-sandbox" as a component receives it (`defaultUAssignedId`). */
export const uidSandbox = {
  id: 'uid-sandbox_id',
  clientId: 'uid-sandbox_client',
  principalId: 'uid-sandbox_principal',
  resourceName: 'uid-sandbox',
  resourceGroupName: 'rg-sandbox',
};

/** Mock state: an Entra group's objectId is `<resource name>_oid`; the AKS reads and identity ids come from `aksState`. */
const sandboxState = (args: { type: string; name: string; inputs: any }) => ({
  ...aksState(args),
  ...(args.type === GROUP ? { objectId: `${args.name}_oid` } : {}),
});

const AZURE_ENV = path.resolve(__dirname, '../../src/helpers/azureEnv');

export type SandboxDeploy = { component: any; captured: Captured[]; pulumi: any; azureEnv: any; invokes: Invoke[] };

/**
 * DRK-3159: deploy as a real `pulumi up` run by "deploy-sandbox" instead of in unit-test mode. `servicePrincipal`
 * says whether Entra ID finds that identity as a service principal (a CI pipeline) or not (a person);
 * `lookupError` makes that lookup fail instead.
 */
export type DeployAs = { servicePrincipal: boolean; lookupError?: Error };

/**
 * Loads `modulePath` (relative to `src/`) fresh under stack "sandbox", constructs its `exportName` export as
 * `name` with `args`, and lets every child registration settle before returning what was registered.
 */
export async function deploySandbox(
  modulePath: string,
  exportName: string,
  name: string,
  args: object,
  as?: DeployAs,
): Promise<SandboxDeploy> {
  const { components, ...deploy } = await deploySandboxAll(modulePath, exportName, [[name, args]], as);
  return { component: components[0], ...deploy };
}

/** `deploySandbox` for several components of the same export in one stack, constructed in order. */
export async function deploySandboxAll(
  modulePath: string,
  exportName: string,
  components: [name: string, args: object][],
  as?: DeployAs,
): Promise<Omit<SandboxDeploy, 'component'> & { components: any[] }> {
  const restoreFetch = mockAksFetch();
  const invokes: Invoke[] = [];
  try {
    const { pulumi, Component, azureEnv, captured } = withStack(
      STACK,
      (p) => {
        setIsTesting(!as);
        jest.doMock(AZURE_ENV, () => ({ ...jest.requireActual(AZURE_ENV), currentPrincipal: p.output(DEPLOYER) }));
        return {
          pulumi: p,
          azureEnv: require(AZURE_ENV),
          Component: require(path.resolve(__dirname, '../../src', modulePath))[exportName],
        };
      },
      sandboxState,
      as && entraIdCalls(DEPLOYER, as.servicePrincipal ? [DEPLOYER] : [], invokes, as.lookupError),
    );
    const built = components.map(([name, args]) => new Component(name, args));
    for (const component of built) {
      await settle(pulumi, component.id ?? component.readOnly?.objectId ?? pulumi.output(''));
      for (const out of [
        component.kubeletIdentity,
        component.systemIdentityId,
        component.keyVaultSecretProviderIdentity,
      ])
        if (out) await pulumi.output(out).promise();
    }
    // Fire-and-forget children (group members, grants) resolve after the outputs above.
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { components: built, captured, pulumi, azureEnv, invokes };
  } finally {
    restoreFetch();
  }
}

export const ofType = (captured: Captured[], type: string) => captured.filter((c) => c.type === type);

/** `[group objectId, member objectId]` of every membership added to a group of vault "kv-sandbox". */
export const kvSandboxMemberships = (captured: Captured[]) =>
  ofType(captured, MEMBER)
    .filter((m) =>
      [kvSandbox.groupRoles.readOnly.objectId, kvSandbox.groupRoles.contributor.objectId].includes(
        m.inputs.groupObjectId,
      ),
    )
    .map((m) => [m.inputs.groupObjectId, m.inputs.memberObjectId]);

/** Sorted objectIds of every group `memberId` was added to. */
export const groupsJoinedBy = (captured: Captured[], memberId: string) =>
  ofType(captured, MEMBER)
    .filter((m) => m.inputs.memberObjectId === memberId)
    .map((m) => m.inputs.groupObjectId)
    .sort();

/** Inputs of the one captured resource with this type; fails the test on zero or several. */
export function onlyOf(captured: Captured[], type: string) {
  const found = ofType(captured, type);
  expect(found).toHaveLength(1);
  return found[0];
}
