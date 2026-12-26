/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/*.test.ts'],
  // Tests reset the module registry and re-require @pulumi/azure-native; on a cold ts-jest cache the first
  // test in a file can exceed the 5 s default.
  testTimeout: 30000,
  // Closes the inspector sessions Pulumi leaves open — see __tests__/testUtils/inspectorSessions.ts.
  setupFilesAfterEnv: ['<rootDir>/__tests__/testUtils/jestSetup.ts'],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: 'tsconfig.test.json',
      },
    ],
  },
};
