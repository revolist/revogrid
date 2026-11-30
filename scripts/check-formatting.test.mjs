import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const script = fileURLToPath(
  new URL('./check-formatting.mjs', import.meta.url),
);

function fixture(t, original) {
  const cwd = mkdtempSync(join(tmpdir(), 'rv-format-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
  const commit = content => {
    writeFileSync(join(cwd, 'fixture.ts'), content);
    git('add', 'fixture.ts');
    git('commit', '-qm', 'fixture');
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Formatting test');
  git('config', 'user.email', 'formatting@example.test');
  commit(original);
  git('branch', 'feature');
  return {
    git,
    commit,
    run: () =>
      spawnSync(process.execPath, [script], {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, FORMAT_BASE: 'main' },
      }),
  };
}

test('uses the merge base rather than the diverged main tip', t => {
  const repo = fixture(t, 'const ready=true;\nconst count=1;\n');
  repo.commit('const ready = true;\nconst count = 1;\n');
  repo.git('checkout', '-q', 'feature');
  repo.commit('const ready=true;\nconst count=2;\n');
  const result = repo.run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /legacy formatting baseline/);
});

test('checks a multiline header when braces are removed', t => {
  const repo = fixture(
    t,
    'const ready=true;\nif (\n  ready\n) {\n  run();\n}\n',
  );
  repo.git('checkout', '-q', 'feature');
  repo.commit('const ready=true;\nif (\n  ready\n)\n  run();\n');
  const result = repo.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /control-flow body needs braces/);
});

test('checks deletion-only changes inside a statement', t => {
  const repo = fixture(t, 'const ready=true;\nif (ready)\n{\n  run();\n}\n');
  repo.git('checkout', '-q', 'feature');
  repo.commit('const ready=true;\nif (ready)\n  run();\n');
  const result = repo.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /control-flow body needs braces/);
});

test('does not report unchanged legacy bodies outside changed spans', t => {
  const repo = fixture(
    t,
    'const ready=true;\nif (ready)\n  run();\nconst count=1;\n',
  );
  repo.git('checkout', '-q', 'feature');
  repo.commit('const ready=true;\nif (ready)\n  run();\nconst count=2;\n');
  const result = repo.run();
  assert.equal(result.status, 0, result.stderr);
});

test('checks the edited else body without reporting the then body', t => {
  const repo = fixture(
    t,
    'const ready=true;\nif (ready)\n  run();\nelse {\n  stop();\n}\n',
  );
  repo.git('checkout', '-q', 'feature');
  repo.commit('const ready=true;\nif (ready)\n  run();\nelse\n  stop();\n');
  const result = repo.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /fixture\.ts:5: control-flow body needs braces/);
  assert.doesNotMatch(result.stderr, /fixture\.ts:3:/);
});
