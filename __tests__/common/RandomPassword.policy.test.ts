import { Captured, quietStackHooks, settle, withStack } from '../testUtils/pulumiMocks';

/**
 * `policy` decides the `keepers` value, and `keepers` is the only thing that makes
 * @pulumi/random mint a new password. A policy that silently produces a constant keeper is
 * therefore a secret that never rotates while the caller believes it does - which is what
 * `policy: true` did before it was handled.
 */
const RANDOM_PASSWORD_TYPE = 'random:index/randomPassword:RandomPassword';

const keepKeyFor = async (name: string, policy: 'monthly' | 'yearly' | boolean | undefined) => {
  const { pulumi, captured } = withStack('dev', (p) => ({ pulumi: p }));
  try {
    const { RandomPassword }: typeof import('../../src/common/RandomPassword') = require('../../src/common/RandomPassword');
    const pass = new RandomPassword(name, { length: 32, policy });
    await settle(pulumi, pass.value);
    const found = (captured as Captured[]).find((c) => c.type === RANDOM_PASSWORD_TYPE && c.name === name);
    expect(found).toBeDefined();
    return found!.inputs.keepers.keepKey as string;
  } finally {
    pulumi.runtime.setAllConfig({}, []);
  }
};

describe('RandomPassword rotation policy', () => {
  quietStackHooks();

  test('policy: true changes the keeper on every deployment', async () => {
    const first = await keepKeyFor('rp-deploy-a', true);
    // A second construction stands in for the next deployment: a separate process would
    // likewise re-evaluate the keeper.
    await new Promise((r) => setTimeout(r, 5));
    const second = await keepKeyFor('rp-deploy-b', true);
    expect(first).not.toBe(second);
    expect(first).toMatch(/^\d+$/);
  }, 30000);

  test('policy: false and an omitted policy pin the keeper to the name - no rotation', async () => {
    expect(await keepKeyFor('rp-static', false)).toBe('rp-static');
    expect(await keepKeyFor('rp-absent', undefined)).toBe('rp-absent');
  }, 30000);

  test("'monthly' and 'yearly' still follow the calendar", async () => {
    const now = new Date();
    expect(await keepKeyFor('rp-monthly', 'monthly')).toBe(`${now.getMonth()}.${now.getFullYear()}`);
    expect(await keepKeyFor('rp-yearly', 'yearly')).toBe(`${now.getFullYear()}`);
  }, 30000);
});
