import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import { callGridMethod, dataCell, mountGrid, pinnedCornerCell, pinnedTopCell } from './helpers';

test('looks up plugins and updates cells across grid regions', async ({ page }) => {
  await mountGrid(page, {
    columns: [{ prop: 'id', pin: 'colPinStart' }, { prop: 'name' }],
    source: [{ id: 'a', name: 'first' }, { id: 'b', name: 'second' }],
    pinnedTopSource: [{ id: 'top', name: 'pinned' }],
  });
  const result = await page.evaluate(async () => {
    const grid = document.querySelector('revo-grid')!;
    const plugin = (await grid.getPlugins())[0];
    const byClass = plugin && await grid.getPlugin(plugin.constructor as new (...args: any[]) => typeof plugin);
    const missing = await grid.getPlugin('missing');
    await grid.setDataAtCells([
      { row: 0, col: 0, val: 'changed' },
      { row: 0, col: 0, val: 'last' },
      { row: 0, col: 0, rowType: 'rowPinStart', val: 'top changed' },
      { row: 0, col: 0, rowType: 'rowPinStart', colType: 'colPinStart', val: 'corner changed' },
      { row: 1, col: 0, val: 'second changed' },
      { row: 999, col: 0, val: 'ignored' },
    ]);
    return { found: !!plugin, same: plugin === byClass, missing: missing === undefined, source: await grid.getSource(), top: await grid.getSource('rowPinStart') };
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

test('renders the current template value before a cell batch resolves', async ({ page }) => {
  await mountGrid(page, {
    columns: [{ prop: 'name' }],
    source: [{ name: 'trimmed' }, { name: 'before' }],
    trimmedRows: { 0: true },
  });
  await page.evaluate(() => {
    const grid = document.querySelector('revo-grid')!;
    grid.columns = [{
      prop: 'name',
      cellTemplate: (h, { value }) => h('button', {
        onClick: () => { grid.dataset.clickedValue = value; },
      }, value),
    }];
  });
  const button = dataCell(page, 0, 0).getByRole('button');
  await expect(button).toHaveText('before');

  const text = await page.evaluate(async () => {
    const grid = document.querySelector('revo-grid')!;
    await Promise.all([
      grid.setDataAtCells([{ row: 0, col: 0, val: 'intermediate' }]),
      grid.setDataAtCells([{ row: 0, col: 0, val: 'after' }]),
    ]);
    return grid.querySelector('revogr-data button')?.textContent;
  });
  expect(text).toBe('after');
  await button.click();
  await expect(page.locator('revo-grid')).toHaveAttribute('data-clicked-value', 'after');
});

test('keeps offscreen cell writes without rerendering the current viewport', async ({ page }) => {
  await mountGrid(page, {
    columns: [{ prop: 'name' }],
    source: Array.from({ length: 100 }, (_, index) => ({ name: `row ${index}` })),
  });
  await expect(dataCell(page, 0, 0)).toHaveText('row 0');
  await expect(dataCell(page, 99, 0)).toHaveCount(0);

  const renders = await page.evaluate(async () => {
    const grid = document.querySelector('revo-grid')!;
    let count = 0;
    const countRender = () => { count++; };
    grid.addEventListener('beforedatarender', countRender);
    await grid.setDataAtCells([{ row: 99, col: 0, val: 'offscreen update' }]);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    grid.removeEventListener('beforedatarender', countRender);
    return count;
  });
  expect(renders).toBe(0);

  await callGridMethod(page, 'scrollToRow', 99);
  await expect(dataCell(page, 99, 0)).toHaveText('offscreen update');
});
