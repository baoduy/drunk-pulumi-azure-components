import { quietStackHooks } from '../testUtils/pulumiMocks';
import { deploy } from '../sonarCleanup/harness';

/**
 * DRK-3120 (brief §6a D5): the identity type each component sends, for every combination of
 * `enableResourceIdentity` and `defaultUAssignedId`. Pins the branches of the `identityType` function the
 * SonarCloud cleanup moved out of a nested ternary.
 */

const RS_GROUP = { resourceGroupName: 'rg', location: 'eastus' };
const USER_ID = { id: 'uid_id', clientId: 'uid_client', principalId: 'uid_principal' };
const CONTAINERS = { containers: [{ image: 'nginx' }] };

// The `app` enum spells both identities without a space; the other providers with one.
const BOTH = 'SystemAssigned, UserAssigned';
const BOTH_APP = 'SystemAssigned,UserAssigned';

const COMPONENTS: Array<[string, string, string, object, string]> = [
  ['../../src/app/AppConfig', 'AppConfig', 'azure-native:appconfiguration:ConfigurationStore', {}, BOTH],
  [
    '../../src/app/AppContainer',
    'AppContainer',
    'azure-native:app:ContainerApp',
    { managedEnvironmentId: 'cae_id', template: CONTAINERS },
    BOTH_APP,
  ],
  ['../../src/app/AppContainerEnv', 'AppContainerEnv', 'azure-native:app:ManagedEnvironment', {}, BOTH_APP],
  [
    '../../src/app/AppJob',
    'AppJob',
    'azure-native:app:Job',
    { managedEnvironmentId: 'cae_id', template: CONTAINERS, configuration: { triggerType: 'Manual' } },
    BOTH_APP,
  ],
  ['../../src/app/IoTHub', 'IoTHub', 'azure-native:iothub:IotHubResource', { sku: { name: 'S1', capacity: 1 } }, BOTH],
  [
    '../../src/app/AppService',
    'AppService',
    'azure-native:web:WebApp',
    { sku: { name: 'B1', tier: 'Basic' }, webApps: [{ name: 'api' }] },
    BOTH,
  ],
  [
    '../../src/apim/Apim',
    'Apim',
    'azure-native:apimanagement:ApiManagementService',
    { sku: { name: 'Developer', capacity: 1 }, disableSignIn: true, publisherName: 'drunkcoding' },
    BOTH,
  ],
];

const CASES = COMPONENTS.flatMap(([modulePath, exportName, type, args, both]) =>
  (
    [
      ['a resource identity only', { enableResourceIdentity: true }, 'SystemAssigned'],
      ['a user-assigned identity only', { defaultUAssignedId: USER_ID }, 'UserAssigned'],
      ['both identities', { enableResourceIdentity: true, defaultUAssignedId: USER_ID }, both],
    ] as Array<[string, object, string]>
  ).map(([flags, flagArgs, expected]) => [exportName, flags, expected, modulePath, type, { ...args, ...flagArgs }]),
) as Array<[string, string, string, string, string, object]>;

describe('Each component sends the identity type its identity flags ask for', () => {
  quietStackHooks();

  test.each(CASES)(
    '%s with %s sends identity type "%s"',
    async (exportName, _flags, expected, modulePath, type, args) => {
      const { captured } = await deploy(modulePath, exportName, 'id-test', { rsGroup: RS_GROUP, ...args });
      const resource = captured.find((c) => c.type === type);
      expect(resource?.inputs.identity.type).toBe(expected);
    },
  );
});
