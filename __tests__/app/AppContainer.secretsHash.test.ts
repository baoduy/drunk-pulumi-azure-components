import * as pulumi from '@pulumi/pulumi';

const apps: Record<string, any> = {};
pulumi.runtime.setMocks({
  newResource: (args: pulumi.runtime.MockResourceArgs) => {
    if (args.type === 'azure-native:app:ContainerApp') apps[args.name] = args.inputs;
    return { id: `/x/${args.name}`, state: { ...args.inputs, name: args.name } };
  },
  call: (args: pulumi.runtime.MockCallArgs) => args.inputs,
});

import { AppContainer } from '../../src/app/AppContainer';

const hashOf = async (name: string, value: string) => {
  const c = new AppContainer(name, {
    rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
    managedEnvironmentId: 'env',
    template: { containers: [{ image: 'nginx' }] },
    configuration: { secrets: [{ name: 'db-pass', value }] },
  } as any);
  await pulumi.output(c.id).promise();
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  const env = apps[name].template.containers[0].env as { name: string; value?: string; secretRef?: string }[];
  expect(env).toContainEqual({ name: 'db-pass', secretRef: 'db-pass' });
  return env.find((e) => e.name === 'SECRETS_HASH')?.value;
};

// Azure starts no new revision when only secrets change, so the template must change with them.
test('a secret change changes the container template', async () => {
  const a = await hashOf('app-a', 'one');
  const b = await hashOf('app-b', 'two');
  expect(a).toMatch(/^[0-9a-f]{16}$/);
  expect(b).toMatch(/^[0-9a-f]{16}$/);
  expect(a).not.toBe(b);
}, 15000);
