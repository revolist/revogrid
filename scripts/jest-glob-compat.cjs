const { createRequire } = require('node:module');

const requireFromCli = createRequire(require.resolve('jest-cli'));
const requireFromCore = createRequire(requireFromCli.resolve('@jest/core'));

// Jest 29 calls glob.default.sync in coverage thresholds and module suggestions.
for (const packageName of ['@jest/reporters', 'jest-runtime']) {
  const requireFromJest = createRequire(requireFromCore.resolve(packageName));
  const glob = requireFromJest('glob');
  glob.default ??= glob.glob;
}
