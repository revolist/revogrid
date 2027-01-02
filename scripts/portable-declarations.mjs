import { normalizeDeclarationImports } from './node-next-declarations.mjs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';

/** Keep Stencil's inferred declaration types within the published package. */
export async function makeDeclarationImportsPortable(typesDirectory) {
  function localSpecifier(file, target) {
    const path = relative(
      dirname(file),
      resolve(typesDirectory, target),
    ).replaceAll('\\', '/');
    return path.startsWith('.') ? path : './' + path;
  }

  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(file);
      } else if (entry.name.endsWith('.d.ts')) {
        const original = await readFile(file, 'utf8');
        const portable = original
          .replace(/(['"])(@type|@store)\1/g, (_, quote, alias) => {
            const target =
              alias === '@type' ? 'types/index.js' : 'store/index.js';
            return quote + localSpecifier(file, target) + quote;
          })
          .replace(
            /import\((['"])@stencil\/core\1\)\.VNode\b/g,
            () =>
              `import("${localSpecifier(file, 'stencil-public-runtime.js')}").VNode`,
          )
          .replace(
            /import\((['"])lodash\1\)\.DebouncedFunc\b/g,
            () =>
              `import("${localSpecifier(file, 'debounced-callback.js')}").DebouncedCallback`,
          );
        const normalized = normalizeDeclarationImports(file, portable);
        if (normalized !== original) await writeFile(file, normalized);
      }
    }
  }

  await visit(typesDirectory);
  await writeFile(
    resolve(typesDirectory, 'debounced-callback.d.ts'),
    'export interface DebouncedCallback<T extends (...args: any[]) => any> {\n' +
      '  (...args: Parameters<T>): ReturnType<T> | undefined;\n' +
      '  cancel(): void;\n' +
      '  flush(): ReturnType<T> | undefined;\n' +
      '}\n',
  );
}
