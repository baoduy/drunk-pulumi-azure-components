import { Captured, dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import {
  deploySandbox,
  kvSandbox,
  kvSandboxMemberships,
  onlyOf,
  rsGroup,
  UAI,
  uidSandbox,
} from '../testUtils/vaultAccess';

/**
 * DRK-2806 §3 Key Vault, rules R1/R2, input domain D4 — which identity of a component that encrypts with a vault key
 * joins the vault group: given the shared default identity it encrypts with that one and adds nobody; without it,
 * its own identity joins the vault readOnly group. The AKS secrets provider and the CDN stay in that group.
 *
 * A system identity's principal is `<resource name>_principal`, a user-assigned identity's is `<its resource name>_principal`
 * (Pulumi mocks, `__tests__/testUtils/pulumiMocks.ts`).
 */

const READONLY = kvSandbox.groupRoles.readOnly.objectId;
const flexibleServer = {
  administratorLogin: 'admin',
  version: '16',
  sku: { name: 'Standard_D2ds_v4', tier: 'GeneralPurpose' },
  enableAzureADAdmin: false,
};

type Cmk = {
  resource: string;
  module: string;
  exportName: string;
  name: string;
  type: string;
  extra?: object;
};

const storage: Cmk = {
  resource: 'storage account "stsandbox"',
  module: 'storage/StorageAccount',
  exportName: 'StorageAccount',
  name: 'stsandbox',
  type: 'azure-native:storage:StorageAccount',
};
const sqlServer: Cmk = {
  resource: 'SQL server "sql-sandbox"',
  module: 'database/AzSql',
  exportName: 'AzSql',
  name: 'sql-sandbox',
  type: 'azure-native:sql:Server',
  extra: { administrators: { azureAdOnlyAuthentication: true }, vulnerabilityAssessment: { enabled: false } },
};
const diskEncryptionSet: Cmk = {
  resource: 'disk encryption set "des-sandbox"',
  module: 'vm/DiskEncryptionSet',
  exportName: 'DiskEncryptionSet',
  name: 'des-sandbox',
  type: 'azure-native:compute:DiskEncryptionSet',
};
const postgres: Cmk = {
  resource: 'Postgres server "pg-sandbox"',
  module: 'database/Postgres',
  exportName: 'Postgres',
  name: 'pg-sandbox',
  type: 'azure-native:dbforpostgresql:Server',
  extra: flexibleServer,
};
const mysql: Cmk = {
  resource: 'MySQL server "mysql-sandbox"',
  module: 'database/MySql',
  exportName: 'MySql',
  name: 'mysql-sandbox',
  type: 'azure-native:dbformysql:Server',
  extra: flexibleServer,
};
const automation: Cmk = {
  resource: 'Automation account "auto-sandbox"',
  module: 'services/Automation',
  exportName: 'Automation',
  name: 'auto-sandbox',
  type: 'azure-native:automation:AutomationAccount',
};

/** The id of the user-assigned identity each resource encrypts with, read from where that resource names it. */
const encryptionIdentity: Record<string, (inputs: any) => unknown> = {
  stsandbox: (i) => i.encryption?.encryptionIdentity?.encryptionUserAssignedIdentity,
  'sql-sandbox': (i) => i.primaryUserAssignedIdentityId,
  'des-sandbox': (i) => i.identity?.userAssignedIdentities?.[0],
  'pg-sandbox': (i) => i.dataEncryption?.primaryUserAssignedIdentityId,
  'mysql-sandbox': (i) => i.dataEncryption?.primaryUserAssignedIdentityId,
  'auto-sandbox': (i) => i.encryption?.identity?.userAssignedIdentity,
};

async function deployCmk(c: Cmk, props: object) {
  const { captured } = await deploySandbox(c.module, c.exportName, c.name, {
    rsGroup,
    vaultInfo: kvSandbox,
    enableEncryption: true,
    ...c.extra,
    ...props,
  });
  return { captured, inputs: onlyOf(captured, c.type).inputs };
}

describe('CMK components and the vault group', () => {
  quietStackHooks();
  dropExitListenerHooks();

  // @new rows (storage/SQL/DES) and @existing rows (gate note 6: Postgres/MySQL/Automation).
  describe('Scenario Outline: A component given the shared default identity adds nobody to the vault group', () => {
    test.each([storage, sqlServer, diskEncryptionSet, postgres, mysql, automation])('$resource', async (c) => {
      const { captured, inputs } = await deployCmk(c, { defaultUAssignedId: uidSandbox, enableResourceIdentity: true });

      expect(encryptionIdentity[c.name](inputs)).toBe('uid-sandbox_id');
      expect(kvSandboxMemberships(captured)).toEqual([]);
    });
  });

  describe('Scenario Outline: A component without the shared default identity joins its own identity', () => {
    // @new rows: identity kind "system".
    test.each([storage, sqlServer, diskEncryptionSet])('$resource — system identity', async (c) => {
      const { captured, inputs } = await deployCmk(c, {});

      expect(inputs.identity?.type).toBe('SystemAssigned');
      expect(encryptionIdentity[c.name](inputs)).toBeUndefined();
      expect(kvSandboxMemberships(captured)).toEqual([[READONLY, `${c.name}_principal`]]);
    });

    // @existing rows: identity kind "user-assigned".
    test.each([postgres, mysql, automation])('$resource — user-assigned identity', async (c) => {
      const { captured, inputs } = await deployCmk(c, {});
      const own = onlyOf(captured, UAI);

      expect(encryptionIdentity[c.name](inputs)).toBe(`${own.name}_id`);
      expect(kvSandboxMemberships(captured)).toEqual([[READONLY, `${own.name}_principal`]]);
    });
  });

  // D4 row "own identity on, no default id": the own identity joins as before.
  test.each([storage, sqlServer, diskEncryptionSet])(
    '$resource with its own identity turned on and no default identity joins that identity',
    async (c) => {
      const { captured } = await deployCmk(c, { enableResourceIdentity: true });

      expect(kvSandboxMemberships(captured)).toEqual([[READONLY, `${c.name}_principal`]]);
    },
  );

  // D4 row "no key, own on, no default" (§9 Q2 default: no join without a key to unwrap).
  test.each([storage, sqlServer])('$resource without encryption joins no vault group', async (c) => {
    const { captured } = await deployCmk(c, { enableEncryption: false, enableResourceIdentity: true });

    expect(kvSandboxMemberships(captured)).toEqual([]);
  });

  // @existing
  describe('Scenario Outline: The AKS secrets provider and the CDN stay in the vault readOnly group', () => {
    test('the secrets provider of cluster "aks-sandbox"', async () => {
      const { captured } = await deploySandbox('aks/AzKubernetes', 'AzKubernetes', 'aks-sandbox', {
        rsGroup,
        sku: { name: 'Base' },
        vaultInfo: kvSandbox,
        agentPoolProfiles: [
          { name: 'system', vnetSubnetID: 'subnet_id', enableEncryptionAtHost: false, osDiskSizeGB: 128 },
        ],
        features: { enablePrivateCluster: false, enableAzureKeyVault: true },
      });

      // `kv_object`: the add-on identity's objectId in the mocked cluster state (`aksState`).
      expect(kvSandboxMemberships(captured)).toEqual([[READONLY, 'kv_object']]);
    });

    test('CDN "cdn-sandbox"', async () => {
      const { captured } = await deploySandbox('vnet/AzCdn', 'AzCdn', 'cdn-sandbox', {
        rsGroup,
        vaultInfo: kvSandbox,
        enableResourceIdentity: true,
        endpoint: { originHost: 'stsandbox.z23.web.core.windows.net' },
      });
      const profile = onlyOf(captured as Captured[], 'azure-native:cdn:Profile');

      expect(kvSandboxMemberships(captured)).toEqual([[READONLY, `${profile.name}_principal`]]);
    });
  });
});
