import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';
import { AZURE_ASSIGNMENT, deploy, deployWith, groupOf, keyReadRoleOf, ROLE_DEFINITION } from './infraRolesHarness';

/**
 * DRK-3008 Build — what the ATs do not pin of the developer group: resource names (a rename replaces live
 * resources), descriptions, the custom role's name, and the parent and ordering of the raw Azure resources.
 */

const DEVELOPER = 'ROL INFRA AS CODE AZ-DEVELOPER';
const PREFIX = 'roles-azsreroles-iac-developer';

describe('AzSRERoles — developer group resources (DRK-3008)', () => {
  quietStackHooks();
  dropExitListenerHooks();

  test('keep their names, descriptions and parent', async () => {
    let spy: { captured: RegisteredResource[]; restore: () => void } | undefined;
    const { result, captured, error } = await deployWith((azAd) => {
      // patch the module registry this deploy uses, which deployWith has just reset
      spy = captureResourceParents();
      return new azAd.AzSRERoles('roles-azsreroles', {
        subscriptions: [
          { id: 'sub-dev', isPrd: false },
          { id: 'sub-test', isPrd: false },
        ],
        infraAsCodeDeveloper: { members: ['iac-dev-1'] },
      });
    });
    spy!.restore();
    if (error) throw error;

    const group = groupOf(captured, DEVELOPER);
    expect(group.inputs.description).toBe(
      'Preview infrastructure-as-code changes on the Non-Prod subscription: read Azure resources, AKS and Key Vault secrets, and list the keys a preview reads. No change rights, nothing on Production. Standing membership for developers.',
    );

    const [role] = spy!.captured.filter((r) => r.type === ROLE_DEFINITION);
    expect(role.name).toBe(`${PREFIX}-key-read`);
    expect(role.props.roleName).toBe('Infra As Code Key Reader (sub-dev)');
    expect(role.props.description).toBe(
      'Lists the access keys pulumi preview reads; cannot create, change or delete any resource.',
    );
    expect(role.parent).toBe(result);

    const keyRead = spy!.captured.filter((r) => r.type === AZURE_ASSIGNMENT && r.name.endsWith('-key-read'));
    expect(keyRead.map((r) => r.name)).toEqual([`${PREFIX}-sub-dev-key-read`, `${PREFIX}-sub-test-key-read`]);
    keyRead.forEach((r) => {
      expect(r.parent).toBe(result);
      // pulumi hands dependsOn on as an array
      const dependsOn = r.opts.dependsOn as unknown[];
      expect(dependsOn).toHaveLength(1);
      expect(dependsOn[0]).toBe(role.res);
    });
  });

  // B1 (DRK-3009): a scope change replaces the definition, and Pulumi creates the new one before deleting the old one;
  // a fixed name would hit Azure's tenant-unique role name rule (409 RoleDefinitionWithSameNameExists).
  test('role name follows its scope subscription, so a replacement never reuses the old name', async () => {
    const sre = (subscriptions: object[]) => ({ subscriptions, infraAsCodeDeveloper: { members: ['iac-dev-1'] } });
    const first = await deploy(
      'AzSRERoles',
      sre([
        { id: 'sub-dev', isPrd: false },
        { id: 'sub-test', isPrd: false },
      ]),
    );
    const again = await deploy('AzSRERoles', sre([{ id: 'sub-test', isPrd: false }]));

    expect(keyReadRoleOf(first.captured).inputs).toMatchObject({
      scope: '/subscriptions/sub-dev',
      roleName: 'Infra As Code Key Reader (sub-dev)',
    });
    expect(keyReadRoleOf(again.captured).inputs).toMatchObject({
      scope: '/subscriptions/sub-test',
      roleName: 'Infra As Code Key Reader (sub-test)',
    });
  });
});
