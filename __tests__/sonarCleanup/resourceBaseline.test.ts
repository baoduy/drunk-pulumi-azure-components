import { aksStackHooks, previewAks, quietStackHooks } from '../testUtils/pulumiMocks';
import { deploy, resourceBaseline } from './harness';

/**
 * DRK-3111 §5 "Each component creates the same resources as today". With fixed inputs, each component's registered
 * resources — type, name, inputs, parent and `dependsOn` — are compared with the snapshot recorded from base
 * `e33dcea` (`__snapshots__/resourceBaseline.test.ts.snap`). Never re-record it with `-u`: a diff here is a
 * behaviour change.
 */

const RS_GROUP = { resourceGroupName: 'rg', location: 'eastus' };
// Firewall reads its private IP back off its own resource state.
const firewallState = ({ type }: { type: string }) =>
  type === 'azure-native:network:AzureFirewall' ? { ipConfigurations: [{ privateIPAddress: '10.0.1.4' }] } : {};

const REAL_TIMERS = [
  'hrtime',
  'nextTick',
  'performance',
  'queueMicrotask',
  'setImmediate',
  'clearImmediate',
  'setInterval',
  'clearInterval',
  'setTimeout',
  'clearTimeout',
] as const;

describe('Scenario Outline: Each component creates the same resources as today', () => {
  quietStackHooks();
  aksStackHooks();

  test.each([
    [
      'virtual network',
      '../../src/vnet/VirtualNetwork',
      'Vnet',
      'vnet-hub',
      {
        rsGroup: RS_GROUP,
        securityGroupCreate: { securityRules: [] },
        natGatewayCreate: { sku: 'Standard' },
        vnet: { subnets: [{ subnetName: 'app', addressPrefix: '10.0.1.0/24' }] },
      },
    ],
    [
      'firewall',
      '../../src/vnet/Firewall',
      'Firewall',
      'fw-hub',
      { rsGroup: RS_GROUP, sku: { name: 'AZFW_VNet', tier: 'Standard' }, policy: {} },
    ],
    [
      'container registry',
      '../../src/aks/ContainerRegistry',
      'ContainerRegistry',
      'acr-hub',
      { rsGroup: RS_GROUP, sku: 'Premium' },
    ],
    [
      'API management',
      '../../src/apim/Apim',
      'Apim',
      'apim-hub',
      { rsGroup: RS_GROUP, sku: { name: 'Developer', capacity: 1 }, disableSignIn: true, publisherName: 'drunkcoding' },
    ],
    ['storage account', '../../src/storage/StorageAccount', 'StorageAccount', 'stghub', { rsGroup: RS_GROUP }],
    // DRK-3162: the components whose published types or encryption-key default change.
    [
      'group role member',
      '../../src/azAd/GroupRoleMember',
      'GroupRoleMember',
      'grm-payments',
      {
        role: { objectId: 'group_oid', displayName: 'ROL DEV PAYMENTS' },
        identity: { principalId: 'member_oid' },
      },
    ],
    [
      'app registration',
      '../../src/azAd/AppRegistration',
      'AppRegistration',
      'app-payments',
      {
        appRoles: [
          {
            allowedMemberTypes: ['User'],
            description: 'Payments reader',
            displayName: 'Payments reader',
            id: '00000000-0000-0000-0000-000000000001',
            value: 'payments.read',
            members: ['member_oid'],
          },
        ],
      },
    ],
    [
      'logs',
      '../../src/logs/Logs',
      'Logs',
      'logs-hub',
      {
        rsGroup: RS_GROUP,
        storage: { enabled: true, defender: { enabled: true }, network: { bypass: 'AzureServices' } },
      },
    ],
    [
      'virtual machine',
      '../../src/vm/VirtualMachine',
      'VirtualMachine',
      'vm-hub',
      {
        rsGroup: RS_GROUP,
        network: { subnetId: 'subnet_id' },
        enableEncryption: true,
        vaultInfo: { id: 'vault_id', resourceName: 'vault', resourceGroupName: 'rg' },
      },
    ],
  ])('the "%s" registers the same resources as today', async (_component, modulePath, exportName, name, args) => {
    const { captured, registered } = await deploy(modulePath, exportName, name, args, firewallState);
    expect(resourceBaseline(captured, registered)).toMatchSnapshot();
  });

  test('the "Kubernetes cluster" registers the same resources as today', async () => {
    // The default auto-upgrade window starts "tomorrow": pin today's date, and fake nothing else.
    jest.useFakeTimers({ now: new Date('2027-01-02T00:00:00Z'), doNotFake: [...REAL_TIMERS] });
    try {
      const { captured, registered } = await previewAks('dev', 'aks-hub', {
        rsGroup: RS_GROUP,
        sku: { name: 'Base' },
        features: { enablePrivateCluster: false },
        agentPoolProfiles: [
          { name: 'system', vnetSubnetID: 'subnet_id', enableEncryptionAtHost: false, osDiskSizeGB: 128 },
        ],
      });
      expect(resourceBaseline(captured, registered)).toMatchSnapshot();
    } finally {
      jest.useRealTimers();
    }
  });
});
