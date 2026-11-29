import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import { dataCell, mountGrid, pinnedCornerCell, pinnedTopCell } from './helpers';

test('looks up plugins and updates cells across grid regions', async ({ page }) => {
  await mountGrid(page, {
    columns: [{ prop: 'id', pin: 'colPinStart' }, { prop: 'name' }],
    source: [{ id: 'a', name: 'first' }, { id: 'b', name: 'second' }],
    pinnedTopSource: [{ id: 'top', name: 'pinned' }],
  });
  const result = await page.evaluate(async () => {
    const grid = document.querySelector('revo-grid')!;
    const sorting = await grid.getPlugin('SortingPlugin');
    const byClass = sorting && await grid.getPlugin(sorting.constructor as new (...args: any[]) => typeof sorting);
    const missing = await grid.getPlugin('missing');
    await grid.setDataAtCells([
      { row: 0, col: 0, val: 'changed' },
      { row: 0, col: 0, val: 'last' },
      { row: 0, col: 0, rowType: 'rowPinStart', val: 'top changed' },
      { row: 0, col: 0, rowType: 'rowPinStart', colType: 'colPinStart', val: 'corner changed' },
      { row: 1, col: 0, val: 'second changed' },
      { row: 999, col: 0, val: 'ignored' },
    ]);
    return { found: !!sorting, same: sorting === byClass, missing: missing === undefined, source: await grid.getSource(), top: await grid.getSource('rowPinStart') };
  });
  expect(result.found).toBe(true);
  expect(result.same).toBe(true);
  expect(result.missing).toBe(true);
  expect(result.source).toEqual([{ id: 'a', name: 'last' }, { id: 'b', name: 'second changed' }]);
  expect(result.top).toEqual([{ id: 'corner changed', name: 'top changed' }]);
  await expect(dataCell(page, 0, 0)).toHaveText('last');
  await expect(pinnedTopCell(page, 0, 0)).toHaveText('top changed');
  await expect(pinnedCornerCell(page, 'rowPinStart', 'colPinStart', 0)).toHaveText('corner changed');
});
