import { getGraphPermissions } from '../../src/azAd/helpers/graphBuiltIn';

/**
 * DRK-3111 §5 "An error keeps its message text". Today the lookup throws a bare string; the Build may throw an
 * `Error` instead, so the text is read from either.
 */
function failureText(run: () => unknown): string {
  try {
    run();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  throw new Error('expected the lookup to fail, but it succeeded');
}

describe('Scenario: An error keeps its message text', () => {
  test('the delegated permission "Sites.Fake" fails with "Sites.Fake-Scope is not found."', () => {
    expect(failureText(() => getGraphPermissions({ name: 'Sites.Fake', type: 'Scope' }))).toBe(
      'Sites.Fake-Scope is not found.',
    );
  });

  // brief §6a D3: an unknown app role keeps its text too.
  test('the app role "Sites.Fake" fails with "Sites.Fake-Role is not found."', () => {
    expect(failureText(() => getGraphPermissions({ name: 'Sites.Fake', type: 'Role' }))).toBe(
      'Sites.Fake-Role is not found.',
    );
  });
});
