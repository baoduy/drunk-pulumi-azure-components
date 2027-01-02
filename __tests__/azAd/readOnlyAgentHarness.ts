/**
 * Shared arrange for the read-only agent app acceptance tests (DRK-3045 spec §5, brief DRK-3049).
 * Test infrastructure only — no production code lives here. Stack "dev" deploys to subscription "sub-a" in tenant
 * "tenant-dev"; the mocks give every resource the object id `<resource name>_oid`, the client id
 * `<resource name>_client` and the id `<resource name>_id`. Microsoft Graph's own service principal is read through
 * the `getServicePrincipal` data source, answered here with the object id `graph-sp_oid`.
 */
import { asSecret, Captured, dropExitListenerHooks, restoreStack, withStack } from '../testUtils/pulumiMocks';
import { drain, ofType } from '../testUtils/roleHarness';

export { ofType };

export const APP = 'azuread:index/application:Application';
export const APP_PASSWORD = 'azuread:index/applicationPassword:ApplicationPassword';
export const SP = 'azuread:index/servicePrincipal:ServicePrincipal';
export const SP_PASSWORD = 'azuread:index/servicePrincipalPassword:ServicePrincipalPassword';
export const APP_ROLE_ASSIGNMENT = 'azuread:index/appRoleAssignment:AppRoleAssignment';
export const DELEGATED_GRANT =
  'azuread:index/servicePrincipalDelegatedPermissionGrant:ServicePrincipalDelegatedPermissionGrant';
export const DIRECTORY_ROLE = 'azuread:index/directoryRoleAssignment:DirectoryRoleAssignment';
export const GROUP_MEMBER = 'azuread:index/groupMember:GroupMember';
export const FED = 'azuread:index/applicationFederatedIdentityCredential:ApplicationFederatedIdentityCredential';
export const AZ_ROLE_ASSIGNMENT = 'azure-native:authorization:RoleAssignment';
export const VAULT_SECRET = 'drunk:azure:VaultSecret';
export const AGENT = 'drunk:azure:ReadOnlyAgentApp';
export const ENTRA_RESOURCES = 'drunk:azure:EntraIDResources';

const GET_SERVICE_PRINCIPAL = 'azuread:index/getServicePrincipal:getServicePrincipal';
export const GRAPH = '00000003-0000-0000-c000-000000000000';
export const GRAPH_SP_OID = 'graph-sp_oid';
export const TENANT = 'tenant-dev';

/**
 * Spec §3 / brief R1: the 11 Microsoft Graph application permissions, name → app role id. Ids checked against
 * `src/azAd/helpers/graphBuiltIn.ts` and https://learn.microsoft.com/en-us/graph/permissions-reference.
 */
export const READ_SET: Record<string, string> = {
  'Directory.Read.All': '7ab1d382-f21e-4acd-a863-ba3e13f7da61',
  'Policy.Read.All': '246dd0d5-5bd0-4def-940b-0421030a5b68',
  'AuditLog.Read.All': 'b0afded3-3588-46d8-8b3d-9842eff778da',
  'RoleManagement.Read.Directory': '483bed4a-2ad3-4361-a73b-c83ccdbdc53c',
  'IdentityRiskyUser.Read.All': 'dc5007c0-2d7d-4c42-879c-2dab87571379',
  'IdentityRiskEvent.Read.All': '6e472fd1-ad78-48da-a0f0-97ab2c6b769e',
  'DeviceManagementManagedDevices.Read.All': '2f51be20-0bb4-4fed-bf7b-db946066c75e',
  'DeviceManagementConfiguration.Read.All': 'dc377aa6-52d8-4e23-b271-2a7ae04cedf3',
  'DeviceManagementApps.Read.All': '7a6ee1e7-141e-4cec-ae74-d9db155731ff',
  'DeviceManagementServiceConfig.Read.All': '06a5fe6d-c49d-46a7-b082-56b1b14103c7',
  'DeviceManagementRBAC.Read.All': '58ca0d9a-1575-47e1-a3cb-007ef2e4583b',
};
export const READ_SET_IDS = Object.values(READ_SET).sort();

/**
 * Spec "Must stay true" / brief R5: secret-reading Graph application permissions the app must never hold.
 * Ids from https://learn.microsoft.com/en-us/graph/permissions-reference (page of 2026-12-24).
 */
export const SECRET_READS: Record<string, string> = {
  'BitlockerKey.Read.All': '57f1cf28-c0c4-4ec3-9a30-19a2eaaf2f6e',
  'DeviceLocalCredential.Read.All': '884b599e-4d48-43a5-ba94-15c414d00588',
  'DeviceManagementScripts.Read.All': 'c7a5be92-2b3d-4540-8a67-c96dcaae8b43',
  'UserAuthenticationMethod.Read.All': '38d9df27-64da-44fd-b7c5-a6fbac20248f',
};

/** Built-in Azure role definition ids: `Reader`, and `Log Analytics Data Reader` (learn.microsoft.com built-in-roles/monitor). */
export const READER = 'acdd72a7-3385-48ef-bd42-f606fba81ae7';
export const LA_DATA_READER = '3b03c2da-16b3-4a49-8834-0f8130efdd3b';

export const vault = (name: string, rg: string) => ({ resourceGroupName: rg, resourceName: name, id: `${name}_id` });
export const KV_DRUNK_PROD = vault('kv-drunk-prod', 'rg-drunk-prod');
export const KV_MONITOR = vault('kv-monitor', 'rg-monitor');

/** The ids a read-only agent app `key` reports (spec §3a outputs). */
export const idsOf = (key: string) => ({
  tenantId: TENANT,
  clientId: `dev-${key}_client`,
  applicationId: `dev-${key}_id`,
  servicePrincipalId: `${key}-sp_id`,
});

/** Stack config, quiet logs, stack restore and exit-listener cleanup for every case; call inside `describe`. */
export function readOnlyAgentHooks() {
  const originalStack = process.env.PULUMI_NODEJS_STACK;
  const originalConfig = process.env.PULUMI_CONFIG;
  let logSpy: jest.SpyInstance;
  beforeEach(() => {
    // azureEnv reads the subscription and tenant at module load; withStack reloads the modules.
    process.env.PULUMI_CONFIG = JSON.stringify({
      'azure-native:config:subscriptionId': 'sub-a',
      'azure-native:config:tenantId': TENANT,
    });
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    logSpy.mockRestore();
    restoreStack(originalStack);
    if (originalConfig === undefined) delete process.env.PULUMI_CONFIG;
    else process.env.PULUMI_CONFIG = originalConfig;
  });
  dropExitListenerHooks();
}

type Modules = {
  azAd: typeof import('../../src/azAd');
  EntraIDResources: typeof import('../../src/EntraIDResources').EntraIDResources;
};

/**
 * Deploys whatever `build` creates on stack "dev" and drains every registration; returns the error that refused
 * it, if any, instead of throwing.
 */
export async function deployStack(build: (m: Modules) => any) {
  const { pulumi, modules, captured } = withStack(
    'dev',
    (p) => ({
      pulumi: p,
      modules: {
        azAd: require('../../src/azAd'),
        EntraIDResources: require('../../src/EntraIDResources').EntraIDResources,
      } as Modules,
    }),
    ({ name }) => ({ clientId: `${name}_client`, objectId: `${name}_oid` }),
    (args) =>
      args.token === GET_SERVICE_PRINCIPAL && args.inputs.clientId === GRAPH
        ? { ...args.inputs, id: 'graph-sp_id', objectId: GRAPH_SP_OID, clientId: GRAPH }
        : undefined,
  );
  let result: any;
  let error: Error | undefined;
  try {
    result = build(modules);
  } catch (e) {
    error = e as Error;
  }
  // Children registered inside `apply` land over several turns: drain until nothing new arrives.
  let seen = -1;
  while (seen !== captured.length) {
    seen = captured.length;
    await drain();
  }
  return { pulumi, modules, result, captured, error };
}

/** `deployStack`, failing the test if the stack was refused. */
export async function deployed(build: (m: Modules) => any) {
  const d = await deployStack(build);
  if (d.error) throw d.error;
  return d;
}

/**
 * The Graph app roles granted to the service principal of agent `key`, as `[resource name, app role id]` sorted by
 * name; fails the test if a grant is not on Microsoft Graph's own service principal.
 */
export function graphGrantsOf(captured: Captured[], key: string) {
  const grants = ofType(captured, APP_ROLE_ASSIGNMENT).filter((c) => c.inputs.principalObjectId === `${key}-sp_oid`);
  grants.forEach((g) => expect(g.inputs.resourceObjectId).toBe(GRAPH_SP_OID));
  return grants.map((g) => [g.name, g.inputs.appRoleId]).sort(([a], [b]) => a.localeCompare(b));
}

/** The expected grants of agent `key`: one `<key>-graph-<permission>` per permission of the read set. */
export const expectedGrants = (key: string) =>
  Object.entries(READ_SET)
    .map(([permission, id]) => [`${key}-graph-${permission}`, id])
    .sort(([a], [b]) => a.localeCompare(b));

/** The Graph permission ids the application of agent `key` declares, sorted; each must be an application role. */
export function declaredGraphIds(captured: Captured[], key: string) {
  const apps = ofType(captured, APP).filter((c) => c.name === `dev-${key}`);
  expect(apps).toHaveLength(1);
  const accesses = apps[0].inputs.requiredResourceAccesses;
  expect(accesses).toHaveLength(1);
  expect(accesses[0].resourceAppId).toBe(GRAPH);
  accesses[0].resourceAccesses.forEach((a: { type: string }) => expect(a.type).toBe('Role'));
  return accesses[0].resourceAccesses.map((a: { id: string }) => a.id).sort();
}

/**
 * The Azure role assignments of agent `key`'s service principal, as `[name, role definition id, scope]` sorted by
 * name. The role definition id is the last segment of `roleDefinitionId`.
 */
export const azureRolesOf = (captured: Captured[], key: string) =>
  ofType(captured, AZ_ROLE_ASSIGNMENT)
    .filter((c) => c.inputs.principalId === `${key}-sp_oid`)
    .map((c) => [c.name, String(c.inputs.roleDefinitionId).split('/').pop(), c.inputs.scope])
    .sort(([a], [b]) => String(a).localeCompare(String(b)));

/** Each vault secret as `[name, vault name, value]`, sorted by name. */
export const vaultSecretsOf = (captured: Captured[]) =>
  ofType(captured, VAULT_SECRET)
    .map((s) => [s.name, s.inputs.vaultInfo.resourceName, s.inputs.value])
    .sort(([a], [b]) => a.localeCompare(b));

/**
 * Spec §5 / brief D4: the 4 ids of agent `key` saved in the vault `vaultName`, as `vaultSecretsOf` lists them —
 * tenant id, client id, application id and service principal id.
 */
export const idSecrets = (key: string, vaultName: string) => [
  [`${key}-application-id`, vaultName, asSecret(`dev-${key}_id`)],
  [`${key}-client-id`, vaultName, asSecret(`dev-${key}_client`)],
  [`${key}-principal-id`, vaultName, asSecret(`${key}-sp_id`)],
  [`${key}-tenant-id`, vaultName, asSecret(TENANT)],
];
