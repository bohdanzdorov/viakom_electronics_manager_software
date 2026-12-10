/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  // Root is the whole backend (not just test/) so src/ is in Jest's module map
  // and `jest --findRelatedTests src/...` works; only files in test/ are tests.
  roots: ['<rootDir>'],
  testMatch: ['<rootDir>/test/**/*.test.js'],
  modulePathIgnorePatterns: ['<rootDir>/coverage/', '<rootDir>/uploads/'],
  setupFiles: ['<rootDir>/test/setup.js'],
  setupFilesAfterEnv: ['<rootDir>/test/setupAfterEnv.js'],
  clearMocks: true,
  collectCoverageFrom: ['src/**/*.js'],
  coverageReporters: ['text-summary', 'lcov', 'json-summary'],
  // Floor a little below the current numbers (~97% lines, ~81% branches),
  // so coverage can't quietly drop. Raise it as coverage grows.
  coverageThreshold: {
    global: { lines: 90, statements: 90, functions: 90, branches: 75 }
  }
};
