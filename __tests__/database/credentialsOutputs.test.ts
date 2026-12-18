import { withStack, restoreStack } from '../testUtils/pulumiMocks';

// AzSql, MySql and Postgres expose their admin credentials through getOutputs(), with the password
// secret-marked so it stays encrypted in stack state and outputs.

const PASSWORD = 'MOCK-ADMIN-PASSWORD';
const rsGroup = { resourceGroupName: 'rg', location: 'eastus' };
const defaultUAssignedId = { id: 'uid_id', clientId: 'c', objectId: 'o', resourceName: 'uid', resourceGroupName: 'rg' };
const flexibleArgs = {
  rsGroup,
  administratorLogin: 'admin',
  version: '16',
  sku: { name: 'Standard_B2ms', tier: 'Burstable' },
  enableAzureADAdmin: false,
  defaultUAssignedId,
};

const cases = [
  {
    component: 'AzSql',
    args: { rsGroup, administratorLogin: 'admin' },
    host: 'db1.database.windows.net',
    port: '1433',
  },
  { component: 'MySql', args: flexibleArgs, host: 'db1.mysql.database.azure.com', port: '3306' },
  { component: 'Postgres', args: flexibleArgs, host: 'db1.postgres.database.azure.com', port: '5432' },
] as const;

describe('database components — admin credentials in getOutputs()', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  test.each(cases)('$component exposes host, port, login and a secret-marked password', async (c) => {
    const { pulumi, Component } = withStack(
      'dev',
      (p) => ({ pulumi: p, Component: require(`../../src/database/${c.component}`)[c.component] }),
      (args) => (args.type === 'random:index/randomPassword:RandomPassword' ? { result: PASSWORD } : {}),
    );

    const db = new Component('db1', c.args as any);
    const credentials = await new Promise<any>((resolve) => pulumi.output(db.getOutputs().credentials).apply(resolve));
    // Let the component's own output registration land before the next test swaps the mock runtime.
    await new Promise((resolve) => setImmediate(resolve));

    expect(credentials).toEqual({ host: c.host, port: c.port, username: 'admin', password: PASSWORD });
    expect(await db.credentials.password.isSecret).toBe(true);
  });
});
