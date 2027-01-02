import { quietStackHooks } from '../testUtils/pulumiMocks';
import { generalPurposeArgs } from '../testUtils/flexibleServer';
import { deploy } from './harness';

/**
 * DRK-3111 §5 "An intended issue is kept": each of these resources is created for its effect and never read again
 * (SonarCloud "resource not kept in a variable"). The cleanup must not drop the `new …(...)` line that creates it.
 */

const RS_GROUP = { resourceGroupName: 'rg', location: 'eastus' };
const PRIVATE_LINK = { subnetInfo: { subnetId: 'subnet_id' } };
const VAULT_INFO = { id: 'vault_id', resourceName: 'vault', resourceGroupName: 'rg' };
// PrivateEndpoint reads its private IPs back off the endpoint's state to build the DNS records.
const endpointState = ({ type }: { type: string }) =>
  type === 'azure-native:network:PrivateEndpoint' ? { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }] } : {};

describe('Scenario Outline: An intended issue is kept', () => {
  quietStackHooks();

  test.each([
    [
      'Azure SQL server',
      'private endpoint',
      ['../../src/database/AzSql', 'AzSql', 'sql-kept'],
      {
        rsGroup: RS_GROUP,
        administrators: { azureAdOnlyAuthentication: true },
        vulnerabilityAssessment: { enabled: false },
        network: { privateLink: PRIVATE_LINK },
      },
      { type: 'drunk:azure:PrivateEndpoint', name: 'sql-kept' },
    ],
    [
      'PostgreSQL server',
      'private endpoint',
      ['../../src/database/Postgres', 'Postgres', 'pg-kept'],
      { ...generalPurposeArgs, network: { privateLink: PRIVATE_LINK } },
      { type: 'drunk:azure:PrivateEndpoint', name: 'pg-kept' },
    ],
    [
      'MySQL server',
      'private endpoint',
      ['../../src/database/MySql', 'MySql', 'mysql-kept'],
      { ...generalPurposeArgs, network: { privateLink: PRIVATE_LINK } },
      { type: 'drunk:azure:PrivateEndpoint', name: 'mysql-kept' },
    ],
    [
      'random password',
      'vault secret',
      ['../../src/common/RandomPassword', 'RandomPassword', 'pass-kept'],
      { vaultInfo: VAULT_INFO },
      { type: 'drunk:azure:VaultSecret', name: 'pass-kept' },
    ],
    [
      'virtual machine',
      'vault secrets',
      ['../../src/vm/VirtualMachine', 'VirtualMachine', 'vm-kept'],
      { rsGroup: RS_GROUP, network: { subnetId: 'subnet_id' }, vaultInfo: VAULT_INFO },
      { type: 'drunk:azure:VaultSecrets', name: 'vm-kept' },
    ],
    [
      'SignalR service',
      'role assignment',
      ['../../src/app/SignalR', 'SignalR', 'sr-kept'],
      {
        rsGroup: RS_GROUP,
        sku: { name: 'Standard_S1' },
        defaultUAssignedId: {
          id: 'uid_id',
          clientId: 'uid_client',
          principalId: 'uid_principal',
          resourceName: 'uid',
          resourceGroupName: 'rg',
        },
      },
      { type: 'drunk:azure:RoleAssignment', name: 'sr-kept-app-server' },
    ],
  ] as const)(
    'the "%s" still creates its "%s"',
    async (_component, _resource, [modulePath, exportName, name], args, expected) => {
      const { captured } = await deploy(modulePath, exportName, name, args, endpointState);
      expect(captured.filter((c) => c.type === expected.type).map((c) => c.name)).toEqual([expected.name]);
    },
  );
});
