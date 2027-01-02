import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

/** Resolve relative declaration references to explicit Node ESM paths. */
export function normalizeDeclarationImports(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const edits = [];
  function record(literal) {
    const specifier = literal.text;
    if (!specifier.startsWith('.')) return;
    const base = resolve(dirname(file), specifier);
    let suffix = '';
    if (existsSync(`${base}.d.ts`)) suffix = '.js';
    else if (existsSync(join(base, 'index.d.ts'))) suffix = '/index.js';
    if (suffix)
      edits.push({
        start: literal.getStart(source) + 1,
        end: literal.end - 1,
        value: specifier + suffix,
      });
  }
  function visit(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    )
      record(node.moduleSpecifier);
    else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
    )
      record(node.argument.literal);
    else if (
      ts.isExternalModuleReference(node) &&
      node.expression &&
      ts.isStringLiteralLike(node.expression)
    )
      record(node.expression);
    ts.forEachChild(node, visit);
  }
  visit(source);
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    text = text.slice(0, edit.start) + edit.value + text.slice(edit.end);
  }
  return text;
}
