import { Captured, registrationOf } from '../testUtils/pulumiMocks';
import { AGENT, APP, deployStack, readOnlyAgentHooks } from '../azAd/readOnlyAgentHarness';

/**
 * DRK-3084 / brief DRK-3085 — auto-tags skip component resources. One test per §7 scenario and §6a row.
 * The stack transformation `registerAutoTags` registers is captured and applied through `opts.transformations`,
 * which runs it on the resource itself and every child, as the root stack's transformations do on `pulumi up`.
 */

const AUTO_TAGS = { environment: 'dev', organization: 'drunk', 'pulumi-project': 'demo' };
const DEPLOYER = 'drunk:azure:InfraPulumiDeployer';
const RS_GROUP = 'drunk:azure:RsGroup';
const RESOURCE_GROUP = 'azure-native:resources:ResourceGroup';

type Transformation = import('@pulumi/pulumi').ResourceTransformation;

/** The transformation `registerAutoTags(AUTO_TAGS)` hands to the stack, from the module copy the stack loaded. */
function autoTagTransformation(): Transformation {
  const pulumi: typeof import('@pulumi/pulumi') = require('@pulumi/pulumi');
  const { registerAutoTags }: typeof import('../../src/helpers/autoTags') = require('../../src/helpers/autoTags');
  let registered: Transformation | undefined;
  const spy = jest
    .spyOn(pulumi.runtime, 'registerStackTransformation')
    .mockImplementation((t) => void (registered = t));
  registerAutoTags(AUTO_TAGS);
  spy.mockRestore();
  expect(registered).toBeDefined();
  return registered!;
}

const inputsOf = (captured: Captured[], type: string, name: string) => registrationOf(captured, type, name);

describe('auto-tags skip component resources', () => {
  readOnlyAgentHooks();

  test('ReadOnlyAgentApp builds with auto-tags registered', async () => {
    const args = {};
    const { error, captured } = await deployStack(
      ({ azAd }) => new azAd.ReadOnlyAgentApp('agent', args, { transformations: [autoTagTransformation()] }),
    );

    expect(error).toBeUndefined();
    expect(args).toEqual({});
    expect(inputsOf(captured, AGENT, 'agent')).not.toHaveProperty('tags');
    // D6: an ignored custom type inside it stays untagged.
    expect(inputsOf(captured, APP, 'dev-agent')).not.toHaveProperty('tags');
  });

  test('InfraPulumiDeployer builds with auto-tags registered, args untouched', async () => {
    const args = { enableEntraDeployment: true };
    const { error, captured } = await deployStack(
      ({ azAd }) => new azAd.InfraPulumiDeployer('deployer', args, { transformations: [autoTagTransformation()] }),
    );

    expect(error).toBeUndefined();
    expect(args).toEqual({ enableEntraDeployment: true });
    expect(inputsOf(captured, DEPLOYER, 'deployer')).not.toHaveProperty('tags');
  });

  test('a taggable child inside a component still gets the auto tags', async () => {
    const args = {};
    const { error, captured } = await deployStack(() => {
      const { RsGroup }: typeof import('../../src/common/RsGroup') = require('../../src/common/RsGroup');
      return new RsGroup('rg', args, { transformations: [autoTagTransformation()] });
    });

    expect(error).toBeUndefined();
    expect(inputsOf(captured, RESOURCE_GROUP, 'rg').tags).toEqual({
      environment: 'dev',
      organization: 'drunk',
      'pulumi-project': 'demo',
    });
    expect(args).toEqual({});
    expect(inputsOf(captured, RS_GROUP, 'rg')).not.toHaveProperty('tags');
  });

  test('a component of any type, third-party included, keeps its args untouched', async () => {
    const args = { size: 'small' };
    const { error, captured } = await deployStack(() => {
      const pulumi: typeof import('@pulumi/pulumi') = require('@pulumi/pulumi');
      return new pulumi.ComponentResource('vendor:widgets:Widget', 'widget', args, {
        transformations: [autoTagTransformation()],
      });
    });

    expect(error).toBeUndefined();
    expect(args).toEqual({ size: 'small' });
    expect(inputsOf(captured, 'vendor:widgets:Widget', 'widget')).not.toHaveProperty('tags');
  });

  test('a taggable custom resource keeps its own tags and the auto tags win on a clash', async () => {
    const { error, captured } = await deployStack(() => {
      const resources: typeof import('@pulumi/azure-native/resources') = require('@pulumi/azure-native/resources');
      return new resources.ResourceGroup(
        'rg-tagged',
        { tags: { team: 'platform', environment: 'old' } },
        { transformations: [autoTagTransformation()] },
      );
    });

    expect(error).toBeUndefined();
    expect(inputsOf(captured, RESOURCE_GROUP, 'rg-tagged').tags).toEqual({
      team: 'platform',
      environment: 'dev',
      organization: 'drunk',
      'pulumi-project': 'demo',
    });
  });

  test('an ignored custom type gets no tags', async () => {
    const { error, captured } = await deployStack(() => {
      const azuread: typeof import('@pulumi/azuread') = require('@pulumi/azuread');
      return new azuread.Application('app', { displayName: 'app' }, { transformations: [autoTagTransformation()] });
    });

    expect(error).toBeUndefined();
    expect(inputsOf(captured, APP, 'app')).not.toHaveProperty('tags');
  });
});
