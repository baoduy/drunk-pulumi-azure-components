import { quietStackHooks, settle, withStack } from '../testUtils/pulumiMocks';
import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';
import { drain, envGroupRoles, groupOidState } from '../testUtils/roleHarness';

// DRK-2806: the grants SignalR and Logs make on their own resource go with that resource. Each assignment is a child
// of its component, waits for its scope and is deleted with it; the Logs one names a group principal.

const rsGroup = { resourceGroupName: 'rg-sandbox', location: 'eastus' };

async function deploy(path: string, ctor: string, name: string, args: object, outputOf: (c: any) => any) {
  let spy!: ReturnType<typeof captureResourceParents>;
  const { pulumi, Ctor, captured } = withStack(
    'sandbox',
    (p) => {
      spy = captureResourceParents();
      return { pulumi: p, Ctor: require(path)[ctor] };
    },
    groupOidState,
  );
  try {
    const component = new Ctor(name, args);
    await settle(pulumi, outputOf(component));
    await drain();
    return { registered: spy.captured, captured };
  } finally {
    spy.restore();
  }
}

const one = (registered: RegisteredResource[], type: string, name: string) =>
  registered.find((r) => r.type === type && r.name === name)!;

/** The assignment is a child of the component, and depends on and is deleted with its scope resource. */
function expectGoesWith(registered: RegisteredResource[], assignment: string, component: string[], scope: string[]) {
  const grant = one(registered, 'drunk:azure:RoleAssignment', assignment);
  const scopeRes = one(registered, scope[0], scope[1]).res;
  expect(grant.parent).toBe(one(registered, component[0], component[1]).res);
  expect(grant.opts.deletedWith).toBe(scopeRes);
  expect(grant.opts.dependsOn).toBe(scopeRes);
}

describe('Grants on a component’s own resource (DRK-2806)', () => {
  quietStackHooks();

  test('SignalR App Server is a child of the SignalR, depends on it and is deleted with it', async () => {
    const uid = { id: 'uid_id', clientId: 'uid_client', principalId: 'uid_principal', resourceName: 'uid' };
    const { registered } = await deploy(
      '../../src/app/SignalR',
      'SignalR',
      'sr-sandbox',
      { rsGroup, sku: { name: 'Standard_S1' }, defaultUAssignedId: uid },
      (c) => c.id,
    );

    expectGoesWith(
      registered,
      'sr-sandbox-app-server',
      ['drunk:azure:SignalR', 'sr-sandbox'],
      ['azure-native:signalrservice:SignalR', 'sr-sandbox'],
    );
  });

  test('the Logs readOnly grants name a group, and go with the workspace and App Insights', async () => {
    const { registered, captured } = await deploy(
      '../../src/logs/Logs',
      'Logs',
      'logs-sandbox',
      { rsGroup, groupRoles: envGroupRoles, workspace: { enabled: true, appInsightEnabled: true } },
      (c) => c.workspace.id,
    );

    expectGoesWith(
      registered,
      'logs-sandbox-wp-logs-readonly',
      ['drunk:azure:Logs', 'logs-sandbox'],
      ['azure-native:operationalinsights:Workspace', 'logs-sandbox-wp'],
    );
    expectGoesWith(
      registered,
      'logs-sandbox-ais-logs-readonly',
      ['drunk:azure:Logs', 'logs-sandbox'],
      ['azure-native:applicationinsights:Component', 'logs-sandbox-ais'],
    );
    const types = captured
      .filter((c) => c.type === 'drunk:azure:RoleAssignment' && c.name.endsWith('-logs-readonly'))
      .map((c) => c.inputs.principalType);
    expect(types).toEqual(['Group', 'Group']);
  });
});
