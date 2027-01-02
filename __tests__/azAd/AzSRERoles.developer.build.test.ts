import { dropExitListenerHooks, quietStackHooks } from '../testUtils/pulumiMocks';
import { captureResourceParents, RegisteredResource } from '../testUtils/pulumiParentSpy';
import { AZURE_ASSIGNMENT, deployWith, groupOf, ROLE_DEFINITION } from './infraRolesHarness';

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
    expect(role.props.roleName).toBe('Infra As Code Key Reader');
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
});
