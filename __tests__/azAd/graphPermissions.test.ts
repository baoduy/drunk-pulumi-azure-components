import { getGraphPermissions } from '../../src/azAd/helpers/graphBuiltIn';

/**
 * DRK-3120 (brief §6a D2): a known Microsoft Graph permission resolves to its id without an error; the unknown
 * names are covered by `__tests__/sonarCleanup/errorMessages.test.ts`. Ids are Microsoft's published permission ids.
 */
describe('getGraphPermissions with known permissions', () => {
  test('the delegated permission "User.Read" and the app role "User.Read.All" resolve to their Graph ids', () => {
    expect(getGraphPermissions({ name: 'User.Read', type: 'Scope' }, { name: 'user.read.all', type: 'Role' })).toEqual({
      resourceAppId: '00000003-0000-0000-c000-000000000000',
      resourceAccesses: [
        { id: 'e1fe6dd8-ba31-4d61-89e7-88639da4683d', type: 'Scope' },
        { id: 'df021288-bdef-4463-88db-98f22de89214', type: 'Role' },
      ],
    });
  });
});
