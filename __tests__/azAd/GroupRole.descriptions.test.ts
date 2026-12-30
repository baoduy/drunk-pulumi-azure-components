import { dropExitListenerHooks, quietStackHooks, registrationOf } from '../testUtils/pulumiMocks';
import { deploySandbox, GROUP, MEMBER, rsGroup, STACK } from '../testUtils/vaultAccess';

/**
 * DRK-2806 §3 Group descriptions, §3a `GroupRoleArgs.<tier>.description`, rules R3/R4, input domain D1 —
 * every group of a readOnly/contributor pair says what it is for; a caller's own non-empty description wins.
 *
 * A pair's group resource is `rol-<pair name>-<tier>` (lower case), its objectId `<resource name>_oid`.
 */

const owners = {
  env: () => deploySandbox('ResourceBuilder', 'ResourceBuilder', STACK, { groupRolesCreate: {} }),
  vault: () => deploySandbox('vault/KeyVault', 'KeyVault', 'kv-sandbox', { rsGroup }),
  cluster: () =>
    deploySandbox('aks/AzKubernetes', 'AzKubernetes', 'aks-sandbox', {
      rsGroup,
      sku: { name: 'Base' },
      agentPoolProfiles: [
        { name: 'system', vnetSubnetID: 'subnet_id', enableEncryptionAtHost: false, osDiskSizeGB: 128 },
      ],
      features: { enablePrivateCluster: false },
    }),
  ops: (args: object = {}) => deploySandbox('azAd/GroupRole', 'GroupRole', 'ops', args),
};

const descriptionOf = async (deploy: Promise<{ captured: any[] }>, groupResource: string) =>
  registrationOf((await deploy).captured, GROUP, groupResource).description;

describe('Group descriptions of readOnly/contributor pairs', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new
  describe('Scenario Outline: Each group of a pair says what it is for', () => {
    test.each([
      {
        owner: 'its env groups',
        group: 'env readOnly group',
        deploy: owners.env,
        resource: 'rol-sandbox-readonly',
        description:
          'Shared read access for stack sandbox. Gets the readOnly roles that resource groups grant, for components without their own groups.',
      },
      {
        owner: 'its env groups',
        group: 'env contributor group',
        deploy: owners.env,
        resource: 'rol-sandbox-contributor',
        description:
          'Shared write access for stack sandbox. Gets the contributor roles that resource groups grant. Member of the env readOnly group.',
      },
      {
        owner: 'vault "kv-sandbox"',
        group: 'vault readOnly group',
        deploy: owners.vault,
        resource: 'rol-kv-sandbox-kv-readonly',
        description:
          'Component identities only, no people. Reads secrets and certificates of vault kv-sandbox by URL, and uses its keys to encrypt.',
      },
      {
        owner: 'vault "kv-sandbox"',
        group: 'vault contributor group',
        deploy: owners.vault,
        resource: 'rol-kv-sandbox-kv-contributor',
        description:
          'People, under PIM. Manages and lists secrets and certificates of vault kv-sandbox. Member of the vault readOnly group.',
      },
      {
        owner: 'cluster "aks-sandbox"',
        group: 'cluster readOnly group',
        deploy: owners.cluster,
        resource: 'rol-aks-sandbox-readonly',
        description: 'Read-only access to cluster aks-sandbox: views Kubernetes objects.',
      },
      {
        owner: 'cluster "aks-sandbox"',
        group: 'cluster contributor group',
        deploy: owners.cluster,
        resource: 'rol-aks-sandbox-contributor',
        description:
          'Write access to cluster aks-sandbox: changes core Kubernetes objects and secrets. Member of the cluster readOnly group.',
      },
      {
        owner: 'pair "ops" with no description given',
        group: 'ops readOnly group',
        deploy: () => owners.ops(),
        resource: 'rol-ops-readonly',
        description: 'readOnly group of ops.',
      },
    ])('$owner — the $group', async ({ deploy, resource, description }) => {
      expect(await descriptionOf(deploy(), resource)).toBe(description);
    });
  });

  // @new
  test("A caller's own description is kept", async () => {
    const deploy = owners.ops({ readOnly: { description: 'Support engineers, read only' } });

    expect(await descriptionOf(deploy, 'rol-ops-readonly')).toBe('Support engineers, read only');
  });

  // D1 row `''` (rule R3): an empty description counts as not given.
  test('an empty caller description falls back to the default text', async () => {
    const { captured } = await owners.ops({ readOnly: { description: '' }, contributor: { description: '' } });

    expect(registrationOf(captured, GROUP, 'rol-ops-readonly').description).toBe('readOnly group of ops.');
    expect(registrationOf(captured, GROUP, 'rol-ops-contributor').description).toBe('contributor group of ops.');
  });

  // §3 change 2: a caller's `groupRolesCreate.<tier>.description` wins over the env text for that tier only.
  test("a caller's own description for an env group is kept, the other env group keeps the package text", async () => {
    const { captured } = await deploySandbox('ResourceBuilder', 'ResourceBuilder', STACK, {
      groupRolesCreate: { readOnly: { description: 'Support engineers, read only' } },
    });

    expect(registrationOf(captured, GROUP, 'rol-sandbox-readonly').description).toBe('Support engineers, read only');
    expect(registrationOf(captured, GROUP, 'rol-sandbox-contributor').description).toBe(
      'Shared write access for stack sandbox. Gets the contributor roles that resource groups grant. Member of the env readOnly group.',
    );
  });

  // @existing — gate note 4: each display name equals the one the previous release gives it (`ROL <STACK> <NAME>`,
  // where a name that already contains the stack is not prefixed again), and the resource names stay, so no URN churn.
  describe('Scenario Outline: An upgraded group keeps its name and nests as before', () => {
    test.each([
      {
        pair: 'the env groups of stack "sandbox"',
        deploy: owners.env,
        pairName: 'sandbox',
        readOnly: { resource: 'rol-sandbox-readonly', displayName: 'ROL SANDBOX READONLY' },
        contributor: { resource: 'rol-sandbox-contributor', displayName: 'ROL SANDBOX CONTRIBUTOR' },
      },
      {
        pair: 'the groups of vault "kv-sandbox"',
        deploy: owners.vault,
        pairName: 'kv-sandbox-KV',
        readOnly: { resource: 'rol-kv-sandbox-kv-readonly', displayName: 'ROL KV-SANDBOX-KV READONLY' },
        contributor: { resource: 'rol-kv-sandbox-kv-contributor', displayName: 'ROL KV-SANDBOX-KV CONTRIBUTOR' },
      },
      {
        pair: 'the groups of cluster "aks-sandbox"',
        deploy: owners.cluster,
        pairName: 'aks-sandbox',
        readOnly: { resource: 'rol-aks-sandbox-readonly', displayName: 'ROL AKS-SANDBOX READONLY' },
        contributor: { resource: 'rol-aks-sandbox-contributor', displayName: 'ROL AKS-SANDBOX CONTRIBUTOR' },
      },
    ])('$pair', async ({ deploy, pairName, readOnly, contributor }) => {
      const { captured } = await deploy();

      expect(registrationOf(captured, GROUP, readOnly.resource).displayName).toBe(readOnly.displayName);
      expect(registrationOf(captured, GROUP, contributor.resource).displayName).toBe(contributor.displayName);
      expect(registrationOf(captured, MEMBER, `${pairName}-contributor2readOnly`)).toEqual(
        expect.objectContaining({
          groupObjectId: `${readOnly.resource}_oid`,
          memberObjectId: `${contributor.resource}_oid`,
        }),
      );
    });
  });
});
