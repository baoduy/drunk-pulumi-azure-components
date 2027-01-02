import { CallerError, compileCallers } from './harness';

/**
 * DRK-3162 §5: the published types of the group role member's name and of 4 optional settings narrow, so a caller's
 * compiler refuses an explicit `undefined` where SonarCloud flagged one (S1788, S4782). Each caller below is compiled
 * against `src/` in memory, with `exactOptionalPropertyTypes` on or off in that program only.
 */

const RS_GROUP = `const rsGroup = { resourceGroupName: 'rg', location: 'southeastasia' };`;

/** A caller that sets one setting of one component; `entry` is `, <setting>: <value>` or empty to leave it out. */
const SETTINGS = [
  {
    component: 'API management',
    setting: 'additional locations',
    property: 'additionalLocations',
    value: `[{ location: 'southeastasia', sku: { name: 'Premium', capacity: 1 } }]`,
    caller: (entry: string) => `import { Apim } from '../src/apim/Apim';
${RS_GROUP}
new Apim('apim-hub', { rsGroup, disableSignIn: true${entry} });`,
  },
  {
    component: 'app registration',
    setting: 'members',
    property: 'members',
    value: `['member_oid']`,
    caller: (entry: string) => `import { AppRegistration } from '../src/azAd/AppRegistration';
new AppRegistration('app-payments', {
  appRoles: [
    {
      allowedMemberTypes: ['User'],
      description: 'Payments reader',
      displayName: 'Payments reader',
      id: '00000000-0000-0000-0000-000000000001',
      value: 'payments.read'${entry},
    },
  ],
});`,
  },
  {
    component: 'logs',
    setting: 'Defender for log archive',
    property: 'defender',
    value: `{ enabled: true }`,
    caller: (entry: string) => `import { Logs } from '../src/logs/Logs';
${RS_GROUP}
new Logs('logs-hub', { rsGroup, storage: { enabled: true${entry} } });`,
  },
  {
    component: 'logs',
    setting: 'firewall for log archive',
    property: 'network',
    value: `{ bypass: 'AzureServices' }`,
    caller: (entry: string) => `import { Logs } from '../src/logs/Logs';
${RS_GROUP}
new Logs('logs-hub', { rsGroup, storage: { enabled: true${entry} } });`,
  },
];

const GROUP_ROLE_MEMBER_WITHOUT_NAME = `import { GroupRoleMember } from '../src/azAd/GroupRoleMember';
new GroupRoleMember(undefined, {
  role: { objectId: 'group_oid', displayName: 'ROL DEV PAYMENTS' },
  identity: { principalId: 'member_oid' },
});`;

const id = (...parts: string[]) => parts.join(' ').replace(/[^a-zA-Z0-9]+/g, '-');

// One program per setting of "exact optional property types": a program is the slow part, a caller is not.
let exactOn: Record<string, CallerError[]>;
let exactOff: Record<string, CallerError[]>;

beforeAll(() => {
  exactOn = compileCallers(true, {
    'group-role-member-without-name': GROUP_ROLE_MEMBER_WITHOUT_NAME,
    ...Object.fromEntries(
      SETTINGS.flatMap((s) => [
        [id(s.component, s.setting, 'undefined'), s.caller(`, ${s.property}: undefined`)],
        [id(s.component, s.setting, 'left out'), s.caller('')],
        [id(s.component, s.setting, 'value'), s.caller(`, ${s.property}: ${s.value}`)],
      ]),
    ),
  });
  exactOff = compileCallers(
    false,
    Object.fromEntries(
      SETTINGS.map((s) => [id(s.component, s.setting, 'undefined'), s.caller(`, ${s.property}: undefined`)]),
    ),
  );
}, 300_000);

describe('Scenario: A group role member without a real name is refused', () => {
  test('a caller passing undefined as the name gets a compile error on the name', () => {
    expect(exactOn['group-role-member-without-name']).toEqual([
      {
        at: 'undefined',
        code: 2345,
        message: "Argument of type 'undefined' is not assignable to parameter of type 'string'.",
      },
    ]);
  });
});

describe('Scenario Outline: An explicit undefined is refused with exact optional property types on', () => {
  test.each(SETTINGS.map((s) => [s.component, s.setting, s.property]))(
    'the "%s" with its "%s" written as undefined gets a compile error on that setting',
    (component, setting, property) => {
      // TypeScript reports an exact-optional mismatch on the enclosing object literal, then names the property.
      const errors = exactOn[id(component, setting, 'undefined')];
      expect(errors.map((e) => e.message.split('\n')[1]?.trim())).toEqual([
        `Types of property '${property}' are incompatible.`,
      ]);
    },
  );
});

describe('Scenario Outline: The 4 settings keep working for other callers', () => {
  test.each([
    ['API management', 'additional locations', 'on', 'left out'],
    ['API management', 'additional locations', 'on', 'one location "southeastasia"'],
    ['API management', 'additional locations', 'off', 'undefined'],
    ['app registration', 'members', 'on', 'left out'],
    ['app registration', 'members', 'on', 'one member id'],
    ['app registration', 'members', 'off', 'undefined'],
    ['logs', 'Defender for log archive', 'on', 'left out'],
    ['logs', 'Defender for log archive', 'on', 'Defender turned on'],
    ['logs', 'Defender for log archive', 'off', 'undefined'],
    ['logs', 'firewall for log archive', 'on', 'left out'],
    ['logs', 'firewall for log archive', 'on', 'bypass "AzureServices"'],
    ['logs', 'firewall for log archive', 'off', 'undefined'],
  ])('the "%s" with its "%s", exact %s, given as %s compiles without errors', (component, setting, exact, value) => {
    const kind = value === 'left out' || value === 'undefined' ? value : 'value';
    expect((exact === 'on' ? exactOn : exactOff)[id(component, setting, kind)]).toEqual([]);
  });
});
