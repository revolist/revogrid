import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import prettier from 'prettier';
import ts from 'typescript';

const git = (...args) =>
  execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const base =
  process.env.FORMAT_BASE ||
  (process.env.GITHUB_BASE_REF
    ? `origin/${process.env.GITHUB_BASE_REF}`
    : 'HEAD^');
const files = git(
  'diff',
  '--name-only',
  '--diff-filter=ACMR',
  '-z',
  `${base}...HEAD`,
)
  .split('\0')
  .filter(
    file => /\.(?:[cm]?[jt]sx?|mdx?)$/.test(file) && !file.endsWith('.d.ts'),
  );
let failed = false;
for (const file of files) {
  const current = await readFile(file, 'utf8');
  const config = {
    ...(await prettier.resolveConfig(file, { editorconfig: true })),
    filepath: file,
  };
  let previous;
  try {
    previous = git('show', `${base}:${file}`);
  } catch {
    previous = undefined;
  }
  const previousFormatted =
    previous === undefined ||
    (await prettier.format(previous, config)) === previous;
  if (
    previousFormatted &&
    (await prettier.format(current, config)) !== current
  ) {
    console.error(`${file}: run prettier`);
    failed = true;
  } else if (!previousFormatted) {
    console.log(`${file}: legacy formatting baseline; Prettier check skipped`);
  }
  if (!/\.[cm]?[jt]sx?$/.test(file)) {
    continue;
  }
  const changes = git('diff', '--unified=0', `${base}...HEAD`, '--', file);
  const changedLines = [];
  for (const match of changes.matchAll(
    /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm,
  )) {
    const start = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    if (count) {
      changedLines.push([start, start + count - 1]);
    }
  }
  const source = ts.createSourceFile(
    file,
    current,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const changed = node => {
    const line =
      source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    return changedLines.some(([start, end]) => line >= start && line <= end);
  };
  const check = (owner, body) => {
    if (body && !ts.isBlock(body) && (changed(owner) || changed(body))) {
      const line =
        source.getLineAndCharacterOfPosition(body.getStart(source)).line + 1;
      console.error(`${file}:${line}: control-flow body needs braces`);
      failed = true;
    }
  };
  function visit(node) {
    if (ts.isIfStatement(node)) {
      check(node, node.thenStatement);
      if (node.elseStatement && !ts.isIfStatement(node.elseStatement)) {
        check(node, node.elseStatement);
      }
    } else if (
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isWhileStatement(node) ||
      ts.isDoStatement(node)
    ) {
      check(node, node.statement);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
if (failed) {
  process.exitCode = 1;
} else {
  console.log('Formatting and control-flow checks passed.');
}
