import { deployRsGroup, ENV_CONTRIBUTOR_OID, ENV_READONLY_OID, roleAssignmentsOf } from '../testUtils/roleHarness';

// DRK-2806 rule R3: a role that stays in a list keeps its role-assignment name, so an upgrade replaces nothing.
// The names are the ones the previous release gives: `<rg>-<tier>-<role in kebab case>`.

describe('RsGroup — role-assignment names survive the upgrade (DRK-2806)', () => {
  let logSpy: jest.SpyInstance;
  beforeEach(() => (logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined)));
  afterEach(() => logSpy.mockRestore());

  test('the storage readOnly and contributor grants keep their names per tier', async () => {
    const { error, captured } = await deployRsGroup((defs) => [defs.storage]);

    expect(error).toBeUndefined();
    const named = roleAssignmentsOf(captured).map(({ name, principalId }) => ({ name, principalId }));
    expect(named).toEqual(
      expect.arrayContaining([
        { name: 'rg-sandbox-readOnly-storage-blob-data-reader', principalId: ENV_READONLY_OID },
        { name: 'rg-sandbox-contributor-storage-blob-data-contributor', principalId: ENV_CONTRIBUTOR_OID },
      ]),
    );
    expect(named).toHaveLength(8);
  });
});
