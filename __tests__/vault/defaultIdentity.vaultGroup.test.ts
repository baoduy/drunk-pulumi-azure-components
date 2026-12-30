import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { deploySandbox, groupsJoinedBy, onlyOf, STACK, UAI } from '../testUtils/vaultAccess';

/**
 * DRK-2806 §3 Key Vault, §3a `joinVaultReadOnly` / `memberof`, input domains D2 and D3 — the shared default identity
 * joins the vault readOnly group unless `joinVaultReadOnly: false`, never the contributor group; `memberof` picks
 * only its env group.
 *
 * Group objectIds are `<group resource name>_oid`: the env pair of builder "sandbox" is `rol-sandbox-<tier>`,
 * the pair of vault "kv-sandbox" is `rol-kv-sandbox-kv-<tier>`.
 */

const ENV_READONLY = 'rol-sandbox-readonly_oid';
const ENV_CONTRIBUTOR = 'rol-sandbox-contributor_oid';
const VAULT_READONLY = 'rol-kv-sandbox-kv-readonly_oid';

async function deployWithDefaultIdentity(identity: {
  memberof?: 'readOnly' | 'contributor';
  joinVaultReadOnly?: boolean;
}) {
  const { captured } = await deploySandbox('ResourceBuilder', 'ResourceBuilder', STACK, {
    groupRolesCreate: {},
    vaultCreate: { name: 'kv-sandbox' },
    defaultUAssignedIdCreate: { name: 'uid-sandbox', ...identity },
  });
  const uid = onlyOf(captured, UAI);
  return groupsJoinedBy(captured, `${uid.name}_principal`);
}

describe('Scenario Outline: The shared default identity joins the vault readOnly group unless turned off', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new — the three Examples rows of the spec; each expected list is the env <tier> group plus <vault groups>.
  test.each([
    {
      tier: 'readOnly',
      setting: 'not set',
      identity: { memberof: 'readOnly' },
      groups: [ENV_READONLY, VAULT_READONLY],
    },
    {
      tier: 'contributor',
      setting: 'not set',
      identity: { memberof: 'contributor' },
      groups: [ENV_CONTRIBUTOR, VAULT_READONLY],
    },
    {
      tier: 'readOnly',
      setting: 'off',
      identity: { memberof: 'readOnly', joinVaultReadOnly: false },
      groups: [ENV_READONLY],
    },
  ] as const)('env tier $tier, vault setting $setting', async ({ identity, groups }) => {
    expect(await deployWithDefaultIdentity(identity)).toEqual([...groups].sort());
  });

  // D2 row `true`, D3 row `memberof` not set (defaults to readOnly).
  test.each([
    {
      case: 'joinVaultReadOnly true',
      identity: { memberof: 'contributor', joinVaultReadOnly: true },
      groups: [ENV_CONTRIBUTOR, VAULT_READONLY],
    },
    { case: 'memberof not set', identity: {}, groups: [ENV_READONLY, VAULT_READONLY] },
    {
      case: 'contributor tier, setting off',
      identity: { memberof: 'contributor', joinVaultReadOnly: false },
      groups: [ENV_CONTRIBUTOR],
    },
  ] as const)('$case', async ({ identity, groups }) => {
    expect(await deployWithDefaultIdentity(identity)).toEqual([...groups].sort());
  });
});
