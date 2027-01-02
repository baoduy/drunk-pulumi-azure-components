import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import {
  ASSIGNMENT,
  DEPLOYER,
  deploySandbox,
  deploySandboxAll,
  DeployAs,
  KEY_VAULT_CRYPTO_OFFICER,
  MEMBER,
  ofType,
  rsGroup,
  STACK,
} from '../testUtils/vaultAccess';
import { entraIdInvokes } from '../testUtils/entraIdMocks';

/**
 * DRK-2806 §3 Key Vault, rule R5, input domain D5 — the identity running `pulumi up` holds
 * `Key Vault Crypto Officer` directly on each vault its own stack creates, and gets nothing on any other vault.
 */

const grantsTo = (captured: { type: string; inputs: any }[], principalId: string) =>
  ofType(captured as any, ASSIGNMENT)
    .filter((a) => a.inputs.principalId === principalId)
    .map((a) => ({ roleDefinitionId: String(a.inputs.roleDefinitionId).split('/').pop(), scope: a.inputs.scope }));

/** `principalType` of every role assignment given to the identity running `pulumi up`. */
const deployerGrantTypes = (captured: { type: string; inputs: any }[]) =>
  ofType(captured as any, ASSIGNMENT)
    .filter((a) => a.inputs.principalId === DEPLOYER)
    .map((a) => a.inputs.principalType);

/** Deploys vault "kv-sandbox" as a real `pulumi up`, run by the deployer `as` describes. */
const deployKvSandboxAs = (as: DeployAs) => deploySandbox('vault/KeyVault', 'KeyVault', 'kv-sandbox', { rsGroup }, as);

const assignmentsOn = (captured: { type: string; inputs: any }[], scope: string) =>
  ofType(captured as any, ASSIGNMENT).filter((a) => a.inputs.scope === scope);

describe('The identity running pulumi up and the vaults of its stack', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new
  test('The identity running pulumi up manages the keys of its own vault', async () => {
    const { captured } = await deploySandbox('vault/KeyVault', 'KeyVault', 'kv-sandbox', { rsGroup });

    expect(grantsTo(captured, DEPLOYER)).toEqual([
      { roleDefinitionId: KEY_VAULT_CRYPTO_OFFICER, scope: 'kv-sandbox_id' },
    ]);
  });

  // @new — DRK-3159 S1, input domain D4: Entra ID finds the deployer as a service principal.
  test('Deploying a KeyVault as a service principal grants the deployer Key Vault Crypto Officer as a ServicePrincipal', async () => {
    const { captured, pulumi, azureEnv } = await deployKvSandboxAs({ servicePrincipal: true });

    expect(await pulumi.output(azureEnv.getCurrentPrincipalType()).promise()).toBe('ServicePrincipal');
    expect(grantsTo(captured, DEPLOYER)).toEqual([
      { roleDefinitionId: KEY_VAULT_CRYPTO_OFFICER, scope: 'kv-sandbox_id' },
    ]);
    expect(deployerGrantTypes(captured)).toEqual(['ServicePrincipal']);
  });

  // @new — DRK-3159 S2, input domain D5: Entra ID does not find the deployer as a service principal (a person).
  // The provider itself fills a missing principalType with 'User', so the grant alone cannot tell; the resolved
  // deployer type is what proves the user was detected.
  test('Deploying a KeyVault as a user grants the deployer Key Vault Crypto Officer as a User', async () => {
    const { captured, pulumi, azureEnv } = await deployKvSandboxAs({ servicePrincipal: false });

    expect(await pulumi.output(azureEnv.getCurrentPrincipalType()).promise()).toBe('User');
    expect(grantsTo(captured, DEPLOYER)).toEqual([
      { roleDefinitionId: KEY_VAULT_CRYPTO_OFFICER, scope: 'kv-sandbox_id' },
    ]);
    expect(deployerGrantTypes(captured)).toEqual(['User']);
  });

  // @new — DRK-3159 S6, input domain D9: one lookup per program, shared by every vault of the stack.
  test('Two KeyVaults in one stack make exactly one Entra ID lookup and both deployer grants carry the resolved type', async () => {
    const { captured, pulumi, azureEnv, invokes } = await deploySandboxAll(
      'vault/KeyVault',
      'KeyVault',
      [
        ['kv-sandbox', { rsGroup }],
        ['kv-sandbox2', { rsGroup }],
      ],
      { servicePrincipal: true },
    );

    expect(await pulumi.output(azureEnv.getCurrentPrincipalType()).promise()).toBe('ServicePrincipal');
    expect(grantsTo(captured, DEPLOYER)).toEqual([
      { roleDefinitionId: KEY_VAULT_CRYPTO_OFFICER, scope: 'kv-sandbox_id' },
      { roleDefinitionId: KEY_VAULT_CRYPTO_OFFICER, scope: 'kv-sandbox2_id' },
    ]);
    expect(deployerGrantTypes(captured)).toEqual(['ServicePrincipal', 'ServicePrincipal']);
    expect(entraIdInvokes(invokes)).toHaveLength(1);
  });

  // @new — DRK-3159 S5, input domain D8 (DRK-3173 finding 1): a stack without a KeyVault never asks Entra ID, so a
  // deployer without the read permission still deploys it.
  test('Deploying a component other than KeyVault in real-deploy mode makes no Entra ID invoke', async () => {
    const denied = new Error('Authorization_RequestDenied: Insufficient privileges to complete the operation.');
    const { captured, invokes } = await deploySandbox(
      'storage/StorageAccount',
      'StorageAccount',
      'stsandbox',
      { rsGroup },
      {
        servicePrincipal: true,
        lookupError: denied,
      },
    );

    expect(ofType(captured, 'azure-native:storage:StorageAccount')).toHaveLength(1);
    expect(entraIdInvokes(invokes)).toEqual([]);
  });

  // @new — D5 row `vaultCreate`: the vault a ResourceBuilder creates is the stack's own.
  test('a vault the stack creates through ResourceBuilder gives the identity running pulumi up Key Vault Crypto Officer', async () => {
    const { captured } = await deploySandbox('ResourceBuilder', 'ResourceBuilder', STACK, {
      groupRolesCreate: {},
      vaultCreate: { name: 'kv-sandbox' },
    });

    expect(grantsTo(captured, DEPLOYER)).toEqual([
      { roleDefinitionId: KEY_VAULT_CRYPTO_OFFICER, scope: 'kv-sandbox_id' },
    ]);
  });

  // @existing — D5 row `vaultInfo` with groups: the default identity still joins it (gate note 2), no grant.
  test("The identity running pulumi up gets nothing on another stack's vault", async () => {
    const kvShared = {
      id: 'kv-shared_id',
      resourceName: 'kv-shared',
      resourceGroupName: 'rg-shared',
      groupRoles: {
        readOnly: { objectId: 'kv-shared-readonly_oid', displayName: 'ROL SHARED KV-SHARED-KV READONLY' },
        contributor: { objectId: 'kv-shared-contributor_oid', displayName: 'ROL SHARED KV-SHARED-KV CONTRIBUTOR' },
      },
    };
    const { captured } = await deploySandbox('ResourceBuilder', 'ResourceBuilder', STACK, {
      groupRolesCreate: {},
      vaultInfo: kvShared,
      defaultUAssignedIdCreate: { name: 'uid-sandbox' },
    });

    expect(assignmentsOn(captured, 'kv-shared_id')).toEqual([]);
    expect(grantsTo(captured, DEPLOYER)).toEqual([]);
    expect(
      ofType(captured, MEMBER)
        .filter((m) => m.inputs.groupObjectId === 'kv-shared-readonly_oid')
        .map((m) => m.inputs.memberObjectId),
    ).toEqual(['uid-sandbox_principal']);
  });

  // @existing
  test('A vault the package did not create gets nothing', async () => {
    const kvLegacy = { id: 'kv-legacy_id', resourceName: 'kv-legacy', resourceGroupName: 'rg-legacy' };
    const { captured } = await deploySandbox('storage/StorageAccount', 'StorageAccount', 'stsandbox', {
      rsGroup,
      vaultInfo: kvLegacy,
      enableEncryption: true,
    });

    expect(assignmentsOn(captured, 'kv-legacy_id')).toEqual([]);
    expect(ofType(captured, MEMBER)).toEqual([]);
  });

  // @existing — D5 row `vaultInfo` without groups, through ResourceBuilder and its shared default identity.
  test('a ResourceBuilder given a vault without groups adds no grant and no vault membership', async () => {
    const kvLegacy = { id: 'kv-legacy_id', resourceName: 'kv-legacy', resourceGroupName: 'rg-legacy' };
    const { captured } = await deploySandbox('ResourceBuilder', 'ResourceBuilder', STACK, {
      vaultInfo: kvLegacy,
      defaultUAssignedIdCreate: { name: 'uid-sandbox' },
    });

    expect(assignmentsOn(captured, 'kv-legacy_id')).toEqual([]);
    expect(grantsTo(captured, DEPLOYER)).toEqual([]);
    expect(ofType(captured, MEMBER)).toEqual([]);
  });
});
