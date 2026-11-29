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
const mergeBase = git('merge-base', base, 'HEAD').trim();
const files = git(
  'diff',
  '--name-only',
  '--diff-filter=ACMR',
  '-z',
  mergeBase,
  'HEAD',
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
    previous = git('show', `${mergeBase}:${file}`);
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
  const changes = git('diff', '--unified=0', mergeBase, 'HEAD', '--', file);
  const changedLines = [];
  for (const match of changes.matchAll(
    /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm,
  )) {
    const start = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    // A deletion-only hunk describes a gap between two remaining lines.
    // Include it only when that gap lies inside the checked statement.
    changedLines.push(
      count ? [start, start + count - 1] : [start + 1, start],
    );
  }
  const source = ts.createSourceFile(
    file,
    current,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const changed = (from, to) => {
    const first = source.getLineAndCharacterOfPosition(from).line + 1;
    const last = source.getLineAndCharacterOfPosition(to - 1).line + 1;
    return changedLines.some(([start, end]) => start <= last && end >= first);
  };
  const check = (body, from, to = body.getEnd()) => {
    if (!ts.isBlock(body) && changed(from, to)) {
      const line =
        source.getLineAndCharacterOfPosition(body.getStart(source)).line + 1;
      console.error(`${file}:${line}: control-flow body needs braces`);
      failed = true;
    }
  };
  function visit(node) {
    if (ts.isIfStatement(node)) {
      check(node.thenStatement, node.getStart(source));
      if (node.elseStatement && !ts.isIfStatement(node.elseStatement)) {
        const elseKeyword = node
          .getChildren(source)
          .find(child => child.kind === ts.SyntaxKind.ElseKeyword);
        check(node.elseStatement, elseKeyword.getStart(source));
      }
    } else if (
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isWhileStatement(node) ||
      ts.isDoStatement(node)
    ) {
      check(node.statement, node.getStart(source), node.getEnd());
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
