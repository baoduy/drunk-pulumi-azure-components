import { withStack, settle } from '../testUtils/pulumiMocks';

/**
 * The identity contract shared by every component:
 *   defaultUAssignedId only            -> UserAssigned
 *   enableResourceIdentity only        -> SystemAssigned
 *   both                               -> SystemAssigned, UserAssigned
 *   neither                            -> no identity
 *
 * Automation is the awkward case: it always owns a user-assigned identity of its own (its
 * `federations`/`memberof` args configure it), and `encryption.identity` picks either that one or
 * the caller's. Both must therefore be attached, or the account references an identity it does not
 * have and the deployment fails.
 */

const ACCOUNT = 'azure-native:automation:AutomationAccount';

const rsGroup = { resourceGroupName: 'rg', location: 'eastus' };

const defaultUAssignedId = {
  id: 'uid-default-id',
  clientId: 'CLIENT-DEFAULT',
  principalId: 'PRINCIPAL-DEFAULT',
  resourceName: 'uid-default',
  resourceGroupName: 'rg',
};

const ORIGINAL_MAX_LISTENERS = process.getMaxListeners();
beforeAll(() => process.setMaxListeners(50));
afterAll(() => process.setMaxListeners(ORIGINAL_MAX_LISTENERS));

async function deploy(props: any) {
  const { pulumi, Automation, captured } = withStack('dev', (p) => {
    const mod: typeof import('../../src/services/Automation') = require('../../src/services/Automation');
    return { pulumi: p, Automation: mod.Automation };
  });

  const auto = new Automation('auto-1', { rsGroup, ...props } as any);
  await settle(pulumi, auto.id);

  return { account: captured.find((c) => c.type === ACCOUNT)!, captured };
}

describe('Automation — managed identity', () => {
  test('neither flag leaves the account without an identity', async () => {
    const { account } = await deploy({});

    expect(account.inputs.identity).toBeUndefined();
  });

  test('enableResourceIdentity attaches its own identity alongside a system one', async () => {
    const { account } = await deploy({ enableResourceIdentity: true });

    expect(account.inputs.identity.type).toBe('SystemAssigned, UserAssigned');
    expect(account.inputs.identity.userAssignedIdentities).toHaveLength(1);
  });

  test('a caller identity on its own is UserAssigned and is attached with the component’s own', async () => {
    const { account } = await deploy({ defaultUAssignedId });

    expect(account.inputs.identity.type).toBe('UserAssigned');
    expect(account.inputs.identity.userAssignedIdentities).toContain('uid-default-id');
    expect(account.inputs.identity.userAssignedIdentities).toHaveLength(2);
  });

  test('both flags give the combined type with both identities attached', async () => {
    const { account } = await deploy({ enableResourceIdentity: true, defaultUAssignedId });

    expect(account.inputs.identity.type).toBe('SystemAssigned, UserAssigned');
    expect(account.inputs.identity.userAssignedIdentities).toContain('uid-default-id');
    expect(account.inputs.identity.userAssignedIdentities).toHaveLength(2);
  });

  test('the identity CMK encryption names is one the account actually has', async () => {
    const vaultInfo = { resourceGroupName: 'rg', resourceName: 'kv1', id: 'kv1_id' };
    const { account } = await deploy({ enableEncryption: true, defaultUAssignedId, vaultInfo });

    const used = account.inputs.encryption.identity.userAssignedIdentity;
    expect(used).toBeDefined();
    expect(account.inputs.identity.userAssignedIdentities).toContain(used);
  });
});
