import type { Config } from 'jest';

const base = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  moduleFileExtensions: ['ts', 'js', 'json'],
  moduleNameMapper: {
    '^@app/(.*)$': '<rootDir>/src/app/$1',
    '^@vendor/(.*)$': '<rootDir>/src/@vendor/$1',
    '^@src/(.*)$': '<rootDir>/src/$1',
    '^@tests/(.*)$': '<rootDir>/tests/$1',
  },
};
const slow = { ...base, setupFilesAfterEnv: ['<rootDir>/tests/support/long-timeout.ts'] };

const config: Config = {
  projects: [
    { ...base, displayName: 'unit', testMatch: ['<rootDir>/src/**/*.spec.ts', '<rootDir>/tools/**/*.spec.ts', '<rootDir>/tests/arch/**/*.spec.ts'] },
    { ...slow, displayName: 'int', testMatch: ['<rootDir>/tests/integration/**/*.int-spec.ts'] },
    { ...slow, displayName: 'e2e', testMatch: ['<rootDir>/tests/e2e/**/*.e2e-spec.ts'] },
    { ...slow, displayName: 'spike', testMatch: ['<rootDir>/tests/spike/**/*.e2e-spec.ts'] },
  ],
};

export default config;
