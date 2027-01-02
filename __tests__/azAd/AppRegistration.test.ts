import { withStack, restoreStack, dropExitListenerHooks, settle, asSecret, Captured } from '../testUtils/pulumiMocks';
import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';

const APP = 'azuread:index/application:Application';
const APP_PASSWORD = 'azuread:index/applicationPassword:ApplicationPassword';
const SP = 'azuread:index/servicePrincipal:ServicePrincipal';
const SP_PASSWORD = 'azuread:index/servicePrincipalPassword:ServicePrincipalPassword';
const ROLE_ASSIGNMENT = 'azuread:index/appRoleAssignment:AppRoleAssignment';
const FED = 'azuread:index/applicationFederatedIdentityCredential:ApplicationFederatedIdentityCredential';

async function deploy(args: any, opts?: (pulumi: any) => any) {
  const { pulumi, AppRegistration, spy, captured } = withStack(
    'dev',
    (p) => {
      const spy = captureResourceParents();
      return { pulumi: p, spy, AppRegistration: require('../../src/azAd/AppRegistration').AppRegistration };
    },
    ({ name }) => ({ clientId: `${name}_client`, objectId: `${name}_oid` }),
  );
  try {
    const app = new AppRegistration('app1', args, opts?.(pulumi));
    await settle(pulumi, app.clientId);
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { app, captured, registered: spy.captured as RegisteredResource[] };
  } finally {
    spy.restore();
  }
}

const one = (captured: Captured[], type: string) => {
  const found = captured.filter((c) => c.type === type);
  expect(found).toHaveLength(1);
  return found[0].inputs;
};

describe('AppRegistration — caller shapes', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));
  dropExitListenerHooks();

  test('APIM shape: client secret, plus a password-less service principal by default', async () => {
    const { captured } = await deploy({ enableClientSecret: true });
    expect(one(captured, APP)).toEqual({
      description: 'dev-app1',
      displayName: 'dev-app1',
      optionalClaims: { accessTokens: [], idTokens: [], saml2Tokens: [] },
      preventDuplicateNames: true,
      signInAudience: 'AzureADMyOrg',
    });
    expect(one(captured, APP_PASSWORD)).toEqual({ applicationId: 'dev-app1_id', displayName: 'app1' });
    expect(one(captured, SP)).toEqual({ clientId: 'dev-app1_client', description: 'app1' });
    expect(captured.filter((c) => c.type === SP_PASSWORD)).toHaveLength(0);
  });

  test('a caller deletedWith never reaches the Entra app or its vault secrets', async () => {
    const vaultInfo = { resourceGroupName: 'vault-rg', resourceName: 'vault1', id: 'vault1_id' };
    const { registered } = await deploy({ vaultInfo, servicePrincipal: { enable: false } }, (p) => ({
      deletedWith: new p.CustomResource('test:index:Apim', 'apim'),
    }));
    expect(registered.find((r) => r.type === 'drunk:azure:AppRegistration')!.opts.deletedWith).toBeUndefined();
    expect(registered.find((r) => r.type === APP)!.opts.deletedWith).toBeUndefined();
    for (const r of registered.filter((r) => r.type.includes('VaultSecret')))
      expect(r.opts.deletedWith).toBeUndefined();
    expect(registered.filter((r) => r.type.includes('VaultSecret')).length).toBeGreaterThan(0);
  });

  test('Cloudflare shape: web app with implicit grant and Graph access', async () => {
    const requiredResourceAccesses = [{ resourceAppId: 'graph', resourceAccesses: [{ id: 'r1', type: 'Scope' }] }];
    const { captured } = await deploy({
      enableClientSecret: true,
      web: {
        redirectUris: ['https://x.cloudflareaccess.com/cdn-cgi/access/callback'],
        implicitGrant: { accessTokenIssuanceEnabled: true, idTokenIssuanceEnabled: true },
      },
      requiredResourceAccesses,
    });
    const app = one(captured, APP);
    expect(app.web).toEqual({
      redirectUris: ['https://x.cloudflareaccess.com/cdn-cgi/access/callback'],
      implicitGrant: { accessTokenIssuanceEnabled: true, idTokenIssuanceEnabled: true },
    });
    expect(app.requiredResourceAccesses).toEqual(requiredResourceAccesses);
    expect(app.singlePageApplication).toBeUndefined();
    expect(app.publicClient).toBeUndefined();
  });

  test('AKS shape: service principal, group assignment, group claims', async () => {
    const { captured, registered } = await deploy({
      web: { redirectUris: ['https://argo/auth/callback'] },
      enableClientSecret: true,
      servicePrincipal: { enable: true, appRoleAssignmentRequired: true, assignedGroupIds: ['g1'] },
      optionalClaims: { enableGroup: true, accessTokens: ['email'] },
    });
    const app = one(captured, APP);
    expect(app.web).toEqual({ redirectUris: ['https://argo/auth/callback'] });
    expect(app.groupMembershipClaims).toEqual(['ApplicationGroup']);
    expect(app.optionalClaims).toEqual({
      accessTokens: [
        { additionalProperties: [], essential: false, name: 'email' },
        { additionalProperties: [], essential: false, name: 'groups' },
      ],
      idTokens: [{ additionalProperties: [], essential: false, name: 'groups' }],
      saml2Tokens: [{ additionalProperties: [], essential: false, name: 'groups' }],
    });
    expect(one(captured, SP)).toEqual({
      appRoleAssignmentRequired: true,
      clientId: 'dev-app1_client',
      description: 'app1',
    });
    expect(captured.filter((c) => c.type === SP_PASSWORD)).toHaveLength(0);
    expect(captured.filter((c) => c.type === ROLE_ASSIGNMENT).map((c) => [c.name, c.inputs])).toEqual([
      [
        'app1-sp-appRole-g1',
        { appRoleId: '00000000-0000-0000-0000-000000000000', principalObjectId: 'g1', resourceObjectId: 'app1-sp_oid' },
      ],
    ]);
    // Names are part of the state: renaming any of them replaces a live credential.
    expect(registered.map((r) => r.name).sort()).toEqual(
      ['app1', 'dev-app1', 'app1-client-secret', 'app1-sp', 'app1-sp-appRole-g1'].sort(),
    );
  });

  test('federated credentials keep their name and default audience', async () => {
    const { captured } = await deploy({
      federatedCredentials: [{ name: 'gh', issuer: 'https://iss', subject: 'repo:x' }],
    });
    expect(captured.filter((c) => c.type === FED).map((c) => [c.name, c.inputs])).toEqual([
      [
        'app1-federated-gh',
        {
          applicationId: 'dev-app1_id',
          audiences: ['api://AzureADTokenExchange'],
          description: 'gh',
          displayName: 'gh',
          issuer: 'https://iss',
          subject: 'repo:x',
        },
      ],
    ]);
  });
});

describe('AppRegistration — Entra ID capabilities', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));
  dropExitListenerHooks();

  test('platforms, audience and app settings pass straight through', async () => {
    const { captured } = await deploy({
      web: { redirectUris: ['https://web/cb'] },
      singlePageApplication: { redirectUris: ['https://spa/cb'] },
      publicClient: { redirectUris: ['msal://cb'] },
      signInAudience: 'AzureADMultipleOrgs',
      preventDuplicateNames: false,
      fallbackPublicClientEnabled: true,
      groupMembershipClaims: ['All'],
      info: { supportUrl: 'https://support' },
    });
    expect(one(captured, APP)).toMatchObject({
      web: { redirectUris: ['https://web/cb'] },
      singlePageApplication: { redirectUris: ['https://spa/cb'] },
      publicClient: { redirectUris: ['msal://cb'] },
      signInAudience: 'AzureADMultipleOrgs',
      preventDuplicateNames: false,
      fallbackPublicClientEnabled: true,
      groupMembershipClaims: ['All'],
      supportUrl: 'https://support',
      displayName: 'dev-app1',
    });
  });

  test('optional claims accept full definitions next to names', async () => {
    const { captured } = await deploy({
      optionalClaims: {
        enableGroup: false,
        idTokens: [
          'email',
          { name: 'upn', essential: true, additionalProperties: ['include_externally_authenticated_upn'] },
        ],
      },
    });
    expect(one(captured, APP).optionalClaims.idTokens).toEqual([
      { additionalProperties: [], essential: false, name: 'email' },
      { additionalProperties: ['include_externally_authenticated_upn'], essential: true, name: 'upn' },
    ]);
  });

  test('client secret expiry, certificates, identifier URI and pre-authorized clients', async () => {
    const { captured, registered } = await deploy({
      enableClientSecret: true,
      clientSecretOptions: { endDate: '2027-12-31T00:00:00Z' },
      certificates: [{ name: 'ci', value: 'PEM', type: 'AsymmetricX509Cert' }],
      enableDefaultIdentifierUri: true,
      preAuthorizedApplications: [{ name: 'cli', clientId: 'cli-client', permissionIds: ['scope1'] }],
    });
    expect(one(captured, APP_PASSWORD)).toMatchObject({ endDate: '2027-12-31T00:00:00Z' });
    expect(one(captured, 'azuread:index/applicationCertificate:ApplicationCertificate')).toEqual({
      applicationId: 'dev-app1_id',
      type: 'AsymmetricX509Cert',
      value: asSecret('PEM'),
    });
    expect(one(captured, 'azuread:index/applicationIdentifierUri:ApplicationIdentifierUri')).toEqual({
      applicationId: 'dev-app1_id',
      identifierUri: 'api://dev-app1_client',
    });
    expect(one(captured, 'azuread:index/applicationPreAuthorized:ApplicationPreAuthorized')).toEqual({
      applicationId: 'dev-app1_id',
      authorizedClientId: 'cli-client',
      permissionIds: ['scope1'],
    });
    const app = registered.find((r) => r.type === APP)!.res;
    for (const r of registered.filter((r) => /Certificate|IdentifierUri|PreAuthorized/.test(r.type)))
      expect(r.opts.deletedWith).toBe(app);
  });

  test('flexible federated credential, removed with the app instead of retained', async () => {
    const { captured, registered } = await deploy({
      federatedCredentials: [
        { name: 'gh', issuer: 'https://iss', subject: 'repo:x' },
        { name: 'gh-any', issuer: 'https://iss', claimsMatchingExpression: "claims['sub'] matches 'repo:x:*'" },
      ],
    });
    expect(
      one(
        captured,
        'azuread:index/applicationFlexibleFederatedIdentityCredential:ApplicationFlexibleFederatedIdentityCredential',
      ),
    ).toMatchObject({
      audience: 'api://AzureADTokenExchange',
      claimsMatchingExpression: "claims['sub'] matches 'repo:x:*'",
    });
    const app = registered.find((r) => r.type === APP)!.res;
    for (const r of registered.filter((r) => r.name.startsWith('app1-federated-'))) {
      expect(r.opts.retainOnDelete).toBeFalsy();
      expect(r.opts.deletedWith).toBe(app);
    }
  });

  test('service principal: wider settings, password only when disablePassword is false', async () => {
    const { app, captured, registered } = await deploy({
      appRoles: [],
      servicePrincipal: {
        description: 'custom',
        accountEnabled: false,
        disablePassword: false,
        assignedGroupIds: ['g1'],
      },
    });
    expect(one(captured, SP)).toEqual({ accountEnabled: false, clientId: 'dev-app1_client', description: 'custom' });
    expect(one(captured, SP_PASSWORD)).toEqual({
      displayName: 'app1',
      servicePrincipalId: '/servicePrincipals/app1-sp_oid',
    });
    expect(app.servicePrincipalPassword).toBeDefined();
    // An empty appRoles list falls back to default access instead of crashing.
    expect(one(captured, ROLE_ASSIGNMENT).appRoleId).toBe('00000000-0000-0000-0000-000000000000');
    const sp = registered.find((r) => r.type === SP)!.res;
    expect(registered.find((r) => r.type === SP_PASSWORD)!.opts.deletedWith).toBe(sp);
    expect(registered.find((r) => r.type === ROLE_ASSIGNMENT)!.opts.deletedWith).toBe(sp);
  });

  test('servicePrincipal.enable: false skips the service principal', async () => {
    const { captured } = await deploy({ servicePrincipal: { enable: false } });
    expect(captured.filter((c) => c.type === SP)).toHaveLength(0);
  });

  test('each user-assignable app role gets its own AzRole group, and roles force assignment', async () => {
    const role = (value: string, extra: object = {}) => ({
      id: `${value}-id`,
      value,
      displayName: value,
      description: value,
      allowedMemberTypes: ['User'],
      ...extra,
    });
    const { app, captured, registered } = await deploy({
      appRoles: [
        role('admin', { members: ['u1'] }),
        role('daemon', { allowedMemberTypes: ['Application'] }),
        role('retired', { enabled: false }),
      ],
      servicePrincipal: { appRoleAssignmentRequired: false },
      optionalClaims: { enableGroup: true },
    });
    const application = one(captured, APP);
    // `members` belongs to the group, not to the Entra app role.
    expect(application.appRoles.map((r: any) => Object.keys(r).includes('members'))).toEqual([false, false, false]);
    expect(application.groupMembershipClaims).toEqual(['ApplicationGroup']);
    expect(one(captured, SP).appRoleAssignmentRequired).toBe(true);

    const groups = captured.filter((c) => c.type === 'azuread:index/group:Group');
    expect(groups.map((g) => g.inputs.displayName)).toEqual(['ROL DEV APP1-ADMIN']);
    expect(captured.filter((c) => c.type === 'azuread:index/groupMember:GroupMember').map((c) => c.inputs)).toEqual([
      expect.objectContaining({ memberObjectId: 'u1' }),
    ]);
    expect(captured.filter((c) => c.type === ROLE_ASSIGNMENT).map((c) => [c.name, c.inputs])).toEqual([
      [
        'app1-sp-role-admin',
        { appRoleId: 'admin-id', principalObjectId: 'rol-app1-admin_oid', resourceObjectId: 'app1-sp_oid' },
      ],
    ]);
    // Entra ID does not delete groups with the service principal, so the group is deleted explicitly.
    expect(registered.find((r) => r.type === 'azuread:index/group:Group')!.opts.deletedWith).toBeUndefined();
    expect(Object.keys(app.roleGroups)).toEqual(['admin']);
  });

  test('the same role on two scopes gets two assignments; the first keeps its original name', async () => {
    const { registered } = await deploy({
      roleAssignments: [
        { roleName: 'Reader', scope: '/subscriptions/s/resourceGroups/a' },
        { roleName: 'Reader', scope: '/subscriptions/s/resourceGroups/b' },
        { roleName: 'Contributor', scope: '/subscriptions/s/resourceGroups/a' },
      ],
    });
    const azure = registered.filter((r) => r.type === 'azure-native:authorization:RoleAssignment');
    expect(azure.map((r) => r.name)).toEqual(['app1-Reader', 'app1-Reader-2', 'app1-Contributor']);
  });

  test('roleAssignments with the service principal disabled throws instead of silently skipping', async () => {
    await expect(
      deploy({
        servicePrincipal: { enable: false },
        roleAssignments: [{ roleName: 'Reader', scope: '/subscriptions/s/resourceGroups/a' }],
      }),
    ).rejects.toThrow(/roleAssignments but servicePrincipal\.enable is false/);
  });

  // DRK-3120: addMemberOf now loops with forEach (was map); each group still gets one membership, in order.
  test('memberof adds the service principal to each group, in order', async () => {
    const { captured } = await deploy({
      memberof: [
        { objectId: 'grp-a', displayName: 'A' },
        { objectId: 'grp-b', displayName: 'B' },
      ],
    });

    expect(captured.filter((c) => c.type === 'azuread:index/groupMember:GroupMember')).toEqual([
      {
        type: 'azuread:index/groupMember:GroupMember',
        name: 'app1-grp-a',
        inputs: { groupObjectId: 'grp-a', memberObjectId: 'app1-sp_oid' },
      },
      {
        type: 'azuread:index/groupMember:GroupMember',
        name: 'app1-grp-b',
        inputs: { groupObjectId: 'grp-b', memberObjectId: 'app1-sp_oid' },
      },
    ]);
  });
});
