import * as pulumi from '@pulumi/pulumi';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

pulumi.runtime.setMocks({
  newResource: (args: pulumi.runtime.MockResourceArgs) => ({ id: `${args.name}_id`, state: args.inputs }),
  call: (args: pulumi.runtime.MockCallArgs) => args.inputs,
});

import { getCert, getCertsOutput } from '../../src/helpers/certHelpers';

/** DRK-3118: `getCertsOutput` is no longer `async` but still returns a Promise of the certificates Output. */
describe('getCertsOutput', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'certs-'));
    await writeFile(path.join(dir, 'cert.pfx'), 'pfx-bytes');
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  test('returns a Promise of an Output holding every certificate in order, a file read as base64', async () => {
    const result = getCertsOutput(
      [
        { encodedCertificate: 'ZW5jb2RlZA==', certificatePassword: 'p1' },
        { certificatePath: path.join(dir, 'cert.pfx'), certificatePassword: 'p2' },
      ],
      { resourceName: 'kv', resourceGroupName: 'rg', id: 'kv_id' } as any,
    );

    expect(result).toBeInstanceOf(Promise);
    const certs = await new Promise((resolve) =>
      (result as Promise<pulumi.Output<unknown>>).then((o) => o.apply(resolve)),
    );
    expect(certs).toEqual([
      { encodedCertificate: 'ZW5jb2RlZA==', certificatePassword: 'p1' },
      { encodedCertificate: 'cGZ4LWJ5dGVz', certificatePassword: 'p2' },
    ]);
  });
});

describe('getCert', () => {
  test('a vault certificate without vault info is refused', async () => {
    await expect(getCert({ vaultCertName: 'tls' })).rejects.toThrow('vaultInfo is required for VaultCertType');
  });

  test('a value that is no certificate type is refused', async () => {
    await expect(getCert({} as any)).rejects.toThrow('Invalid certificate type');
  });
});
