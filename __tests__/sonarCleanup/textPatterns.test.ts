import * as pulumi from '@pulumi/pulumi';
import { removeDashes } from '../../src/helpers/rsHelpers';
import { createAzureDevOpsAgentJob } from '../../src/app/appContainerHelper';

/**
 * DRK-3111 §5 "The text patterns give the same results as today" and "A long input is cleaned quickly".
 * The result tables are today's behaviour (spec examples plus brief §6a D1/D2); the two timing tests are RED
 * until the Build replaces the quadratic patterns (`rsHelpers.ts` `/^-+|-+$/g`, `appContainerHelper.ts` `/\/+$/`).
 */

const LIMIT_MS = 1000;

/** The `organization-url` secret value the agent job stores for `organizationUrl`. */
async function cleanOrganizationUrl(organizationUrl: string): Promise<string> {
  const job = createAzureDevOpsAgentJob({
    configuration: {
      organizationUrl,
      poolName: 'pool',
      azpTokenSecret: { keyVaultUrl: 'https://kv.vault.azure.net/secrets/azp-pat', identity: 'System' },
    },
    container: { image: 'agent:1.0' },
  });
  const secret = job.configuration.secrets!.find((s: any) => s.name === 'organization-url') as any;
  return new Promise((resolve) => pulumi.output(secret.value).apply((v) => resolve(v as string)));
}

/** Wall time of `run` in ms, with its result. */
async function timed<T>(run: () => T | Promise<T>): Promise<{ result: T; ms: number }> {
  const start = performance.now();
  const result = await run();
  return { result, ms: performance.now() - start };
}

describe('Scenario Outline: The text patterns give the same results as today', () => {
  test.each([
    // spec §5 examples
    ['--test--', 'test'],
    ['hello--world--test', 'hello-world-test'],
    // brief §6a D1
    ['', ''],
    ['----', ''],
    ['a', 'a'],
    ['-a-', 'a'],
    ['a-b', 'a-b'],
    ['a--b', 'a-b'],
  ])('name "%s" is cleaned to "%s"', (input, result) => {
    expect(removeDashes(input)).toBe(result);
  });

  test.each([
    // spec §5 examples
    ['https://dev.azure.com/contoso///', 'https://dev.azure.com/contoso'],
    ['https://dev.azure.com/contoso', 'https://dev.azure.com/contoso'],
    // brief §6a D2
    ['https://dev.azure.com/contoso/', 'https://dev.azure.com/contoso'],
    ['///', ''],
    ['', ''],
    ['contoso/org/x', 'contoso/org/x'],
  ])('organization address "%s" is cleaned to "%s"', async (input, result) => {
    expect(await cleanOrganizationUrl(input)).toBe(result);
  });
});

describe('Scenario Outline: A long input is cleaned quickly', () => {
  test('a name with 100,000 "-" characters between 2 letters is cleaned in under 1 second', async () => {
    const input = 'a' + '-'.repeat(100_000) + 'b';
    const { result, ms } = await timed(() => removeDashes(input));
    expect(result).toBe('a-b');
    expect(ms).toBeLessThan(LIMIT_MS);
  });

  test('an organization address with 100,000 "/" characters between 2 letters is cleaned in under 1 second', async () => {
    const input = 'https://dev.azure.com/contoso' + '/'.repeat(100_000) + 'x';
    const { result, ms } = await timed(() => cleanOrganizationUrl(input));
    // No trailing slash, so the address is kept as it is.
    expect(result === input).toBe(true);
    expect(ms).toBeLessThan(LIMIT_MS);
  });
});
