import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeDeclarationImportsPortable } from './portable-declarations.mjs';

test('makes declaration module paths resolve in NodeNext without changing external imports', async () => {
  const root = await mkdtemp(join(tmpdir(), 'revogrid-portable-types-'));
  try {
    await mkdir(join(root, 'types'));
    await writeFile(
      join(root, 'types/index.d.ts'),
      'export interface Row {}\n',
    );
    await writeFile(join(root, 'model.d.ts'), 'export interface Model {}\n');
    await writeFile(
      join(root, 'index.d.ts'),
      "export * from './types';\nexport type Model = import('./model').Model;\nexport * from '@external/package';\nexport * from './model.js';\nexport type Literal = './model';\n",
    );
    await makeDeclarationImportsPortable(root);
    assert.equal(
      await readFile(join(root, 'index.d.ts'), 'utf8'),
      "export * from './types/index.js';\nexport type Model = import('./model.js').Model;\nexport * from '@external/package';\nexport * from './model.js';\nexport type Literal = './model';\n",
    );
    const first = await readFile(join(root, 'index.d.ts'), 'utf8');
    await makeDeclarationImportsPortable(root);
    assert.equal(await readFile(join(root, 'index.d.ts'), 'utf8'), first);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
