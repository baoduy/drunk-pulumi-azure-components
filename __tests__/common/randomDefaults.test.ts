import { quietStackHooks, settle, withStack } from '../testUtils/pulumiMocks';

/**
 * DRK-3120 (brief §6a D4): the defaults used when no argument is passed, now applied with `??=` in the body instead
 * of an object-literal default parameter. Each omitted argument must still give today's literal defaults.
 */

const PASSWORD = 'random:index/randomPassword:RandomPassword';
const STRING = 'random:index/randomString:RandomString';
const YEAR = `${new Date().getFullYear()}`;

/** Creates the components `create` builds under stack "dev" and returns what registered. */
async function registered(create: (load: (path: string) => any) => { urn: any }) {
  const { pulumi, component, captured } = withStack('dev', (p) => ({
    pulumi: p,
    component: create((path) => require(path)),
  }));
  await settle(pulumi, component.urn);
  return (type: string) => captured.find((c) => c.type === type)!.inputs;
}

describe('Defaults when the argument is omitted', () => {
  quietStackHooks();

  test('new RandomPassword(name) makes a 50-character yearly password with every character class', async () => {
    const inputsOf = await registered((load) => new (load('../../src/common/RandomPassword').RandomPassword)('pwd'));

    expect(inputsOf(PASSWORD)).toEqual({
      keepers: { keepKey: YEAR },
      length: 50,
      minLower: 2,
      minUpper: 2,
      minNumeric: 2,
      minSpecial: 2,
      lower: true,
      upper: true,
      numeric: true,
      special: true,
      overrideSpecial: '#%&*+-/:<>?^_|~',
    });
  });

  test('new RandomString(name) makes a 25-character string without special characters', async () => {
    const inputsOf = await registered((load) => new (load('../../src/common/RandomString').RandomString)('str'));

    expect(inputsOf(STRING)).toEqual({
      length: 25,
      minLower: 2,
      minUpper: 2,
      minNumeric: 2,
      minSpecial: 0,
      lower: true,
      upper: true,
      numeric: true,
      special: false,
    });
  });

  test('createPassword() and createRandomString() make a 20-character password and a 10-character string, no special characters', async () => {
    const inputsOf = await registered((load) => {
      const { BaseResourceComponent } = load('../../src/base');
      class Probe extends BaseResourceComponent<any> {
        constructor() {
          super('Probe', 'probe', {});
          this.createPassword();
          this.createRandomString();
          this.registerOutputs();
        }
        getOutputs() {
          return {};
        }
      }
      return new Probe();
    });

    expect(inputsOf(PASSWORD)).toEqual({
      keepers: { keepKey: YEAR },
      length: 20,
      minLower: 2,
      minUpper: 2,
      minNumeric: 2,
      minSpecial: 0,
      special: false,
      overrideSpecial: '',
    });
    expect(inputsOf(STRING)).toEqual({
      length: 10,
      minLower: 2,
      minUpper: 2,
      minNumeric: 2,
      minSpecial: 0,
      special: false,
    });
  });
});
