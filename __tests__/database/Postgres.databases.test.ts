import { asSecret, withStack, restoreStack } from '../testUtils/pulumiMocks';
import { generalPurposeArgs } from '../testUtils/flexibleServer';

// DRK-3119 D1: the databases callback creates one Database per entry, and writes its connection strings to the
// vault only when password auth is on. Pins each input class: databases unset, empty, password auth on and off.

const DATABASE_TYPE = 'azure-native:dbforpostgresql:Database';
const VAULT_SECRET_TYPE = 'drunk-pulumi:vault:VaultSecretResourceMock';

const vaultInfo = { resourceGroupName: 'vault-rg', resourceName: 'vault1', id: 'vault1_id' };
const baseArgs = { ...generalPurposeArgs, vaultInfo };

// Pins the generated admin password so the connection strings are literals.
const pinPassword = (args: { type: string }) =>
  args.type === 'random:index/randomPassword:RandomPassword' ? { result: 'PWD' } : {};

async function buildPostgres(props: object) {
  const { pulumi, Postgres, captured } = withStack(
    'dev',
    (p) => {
      const mod: typeof import('../../src/database/Postgres') = require('../../src/database/Postgres');
      return { pulumi: p, Postgres: mod.Postgres };
    },
    pinPassword,
  );

  const pg = new Postgres('pg1', { ...baseArgs, ...props } as any);
  await pulumi.output(pg.getOutputs()).promise();
  await new Promise((resolve) => setImmediate(resolve));
  return captured;
}

const connSecretNames = (captured: { type: string; name: string }[]) =>
  captured.filter((c) => c.type === VAULT_SECRET_TYPE && c.name.includes('-postgres-conn')).map((c) => c.name);

describe('Postgres — databases and their connection strings (DRK-3119 D1)', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  test('databases unset creates no database and no connection string', async () => {
    const captured = await buildPostgres({ enablePasswordAuth: true });

    expect(captured.filter((c) => c.type === DATABASE_TYPE)).toEqual([]);
    expect(connSecretNames(captured)).toEqual([]);
  });

  test('an empty databases list creates no database and no connection string', async () => {
    const captured = await buildPostgres({ enablePasswordAuth: true, databases: [] });

    expect(captured.filter((c) => c.type === DATABASE_TYPE)).toEqual([]);
    expect(connSecretNames(captured)).toEqual([]);
  });

  test('password auth on creates the database and writes its 3 connection strings', async () => {
    const captured = await buildPostgres({ enablePasswordAuth: true, databases: [{ name: 'db1' }] });

    const dbs = captured.filter((c) => c.type === DATABASE_TYPE);
    expect(dbs.map((d) => d.name)).toEqual(['pg1-db1']);
    expect(dbs[0].inputs.databaseName).toBe('db1');
    expect(connSecretNames(captured).sort()).toEqual([
      'pg1-db1-postgres-conn',
      'pg1-db1-postgres-conn-dotnet',
      'pg1-db1-postgres-conn-nodejs',
    ]);

    const value = (name: string) => captured.find((c) => c.type === VAULT_SECRET_TYPE && c.name === name)!.inputs.value;
    const adoNet =
      'Host=pg1.postgres.database.azure.com;Database=db1;Username=admin;Password=PWD;SslMode=Require;Ssl=true;TrustServerCertificate=true';
    expect(value('pg1-db1-postgres-conn-dotnet')).toEqual(asSecret(adoNet));
    expect(value('pg1-db1-postgres-conn')).toEqual(asSecret(adoNet));
    expect(value('pg1-db1-postgres-conn-nodejs')).toEqual(
      asSecret('postgresql://admin:PWD@pg1.postgres.database.azure.com:5432/db1?sslmode=require'),
    );
  });

  test('password auth off creates the database but writes no connection string', async () => {
    const captured = await buildPostgres({ enablePasswordAuth: false, databases: [{ name: 'db1' }] });

    expect(captured.filter((c) => c.type === DATABASE_TYPE).map((d) => d.name)).toEqual(['pg1-db1']);
    expect(connSecretNames(captured)).toEqual([]);
  });
});
