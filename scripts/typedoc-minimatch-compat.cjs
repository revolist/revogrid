const { createRequire } = require('node:module');

exports.load = function load() {
  const requireFromTypeDoc = createRequire(require.resolve('typedoc'));
  const { Minimatch } = requireFromTypeDoc('minimatch');

  // TypeDoc checks whether any compiled pattern can match a directory prefix.
  // Minimatch 11 exposes that operation through match(path, true).
  Minimatch.prototype.matchOne ??= function matchOne(parts, _pattern, partial) {
    return this.match(parts.join('/'), partial) !== this.negate;
  };
};
