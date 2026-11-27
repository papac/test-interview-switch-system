import type { Config } from 'jest';

const base = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  moduleFileExtensions: ['ts', 'js', 'json'],
};
const slow = { ...base, setupFilesAfterEnv: ['<rootDir>/test/support/long-timeout.ts'] };

const config: Config = {
  projects: [
    { ...base, displayName: 'unit', testMatch: ['<rootDir>/src/**/*.spec.ts', '<rootDir>/tools/**/*.spec.ts', '<rootDir>/test/arch/**/*.spec.ts'] },
    { ...slow, displayName: 'int', testMatch: ['<rootDir>/test/integration/**/*.int-spec.ts'] },
    { ...slow, displayName: 'e2e', testMatch: ['<rootDir>/test/e2e/**/*.e2e-spec.ts'] },
    { ...slow, displayName: 'spike', testMatch: ['<rootDir>/test/spike/**/*.e2e-spec.ts'] },
  ],
};

export default config;
