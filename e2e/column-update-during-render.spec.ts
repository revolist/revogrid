import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import { dataCell, mountGrid } from './helpers';

test.describe('column updates during rendering', () => {
  test('applies a column change made while an earlier cell renders', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [{ prop: 'a' }, { prop: 'b' }],
      source: [{ a: 'A', b: 'B' }],
    });
    await expect(dataCell(page, 0, 1)).toHaveText('B');
    await expect(dataCell(page, 0, 1)).not.toHaveClass(/\bdisabled\b/);

    await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      const providers = (await grid.getProviders())!;
      let done = false;
      grid.addEventListener('beforecellrender', (event) => {
        if (
          done ||
          event.detail.colType !== 'rgCol' ||
          event.detail.column.itemIndex !== 0
        ) {
          return;
        }
        done = true;
        providers.column.updateColumns([{ prop: 'b', readonly: true }]);
      });
      grid.source = [{ a: 'A2', b: 'B2' }];
    });

    await expect(dataCell(page, 0, 1)).toHaveText('B2');
    await expect(dataCell(page, 0, 1)).toHaveClass(/\bdisabled\b/);
    await expect(dataCell(page, 0, 0)).not.toHaveClass(/\bdisabled\b/);
  });
});
