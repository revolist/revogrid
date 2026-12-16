import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import {
  callGridMethod,
  dataCell,
  getVisibleSource,
  mountGrid,
  pinnedStartCell,
  rowHeaderCell,
  scrollToCell,
} from './helpers';

test.describe('setDataAt', () => {
  test('refreshes dependent cells after a pinned edit and vertical scroll', async ({
    page,
  }) => {
    await mountGrid(page, {
      accessible: false,
      columns: [{ prop: 'id', pin: 'colPinStart' }, { prop: 'name' }],
      source: Array.from({ length: 100 }, (_, id) => ({
        id,
        name: 'row ' + id,
      })),
      rowSize: 30,
      height: 300,
      width: 500,
    });
    await page.evaluate(() => {
      const grid = document.querySelector('revo-grid')!;
      grid.rowHeaders = {
        prop: 'id',
        cellTemplate: (_, p) => 'ID ' + p.model.id,
      };
      grid.columns = [
        { prop: 'id', pin: 'colPinStart' },
        { prop: 'name', cellTemplate: (_, p) => 'ID ' + p.model.id },
      ];
    });
    const cell = dataCell(page, 4, 0);
    await expect(cell).toHaveText('ID 4');
    await expect(rowHeaderCell(page, 4)).toHaveText('ID 4');
    await callGridMethod(page, 'setDataAt', {
      row: 4,
      col: 0,
      colType: 'colPinStart',
      val: 123,
    });
    await expect(pinnedStartCell(page, 4)).toHaveText('123');
    await cell.evaluate((el) => {
      el.closest('.vertical-inner')!.scrollTop = 90;
    });
    await expect(dataCell(page, 0, 0)).toHaveCount(0);
    await expect(cell).toHaveText('ID 123');
    await expect(rowHeaderCell(page, 4)).toHaveText('ID 123');
  });

  test('refreshes a keyed cell after repeated targeted updates', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [{ prop: 'a' }, { prop: 'b' }],
      source: [{ a: 'A', b: 'B' }],
    });
    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      grid.columns = [
        { prop: 'a', cellProperties: () => ({ key: 0.5 }) },
        { prop: 'b' },
      ];
    });
    await page.waitForChanges();
    await expect(dataCell(page, 0, 0)).toHaveText('A');

    await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      // Force the old random invalidation key to match the column's key.
      const random = Math.random;
      try {
        Math.random = () => 0.5;
        await grid.setDataAt({ row: 0, col: 0, val: 'first' });
        await grid.setDataAt({ row: 0, col: 0, val: 'second' });
      } finally {
        Math.random = random;
      }
    });
    await expect(dataCell(page, 0, 0)).toHaveText('second');

    await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      grid.source[0].a = 'refreshed';
      await grid.refresh();
    });
    await expect(dataCell(page, 0, 0)).toHaveText('refreshed');
    await expect(dataCell(page, 0, 1)).toHaveText('B');
  });

  test('refreshes the requested cell after horizontal virtualization', async ({
    page,
  }) => {
    const columns = Array.from({ length: 30 }, (_, index) => ({
      prop: `c${index}`,
      size: 100,
    }));
    const source = [
      Object.fromEntries(columns.map(({ prop }) => [prop, prop])),
    ];
    await mountGrid(page, { columns, source, width: 350 });

    await scrollToCell(page, 2000, 0);
    await expect(dataCell(page, 0, 20)).toHaveText('c20');
    await expect(dataCell(page, 0, 0)).toHaveCount(0);

    await callGridMethod(page, 'setDataAt', {
      row: 0,
      col: 20,
      val: 'updated',
    });
    expect((await getVisibleSource(page))[0].c20).toBe('updated');
    await expect(dataCell(page, 0, 20)).toHaveText('updated');
    await expect(dataCell(page, 0, 21)).toHaveText('c21');

    // Offscreen updates must not redraw another visible column.
    await callGridMethod(page, 'setDataAt', {
      row: 0,
      col: 0,
      val: 'offscreen',
    });
    await expect(dataCell(page, 0, 20)).toHaveText('updated');
    await expect(dataCell(page, 0, 21)).toHaveText('c21');
    await scrollToCell(page, 0, 0);
    await expect(dataCell(page, 0, 0)).toHaveText('offscreen');
    await scrollToCell(page, 2000, 0);
    await expect(dataCell(page, 0, 20)).toHaveText('updated');
  });

  test('refreshes by column identity when an earlier cell render is prevented', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [{ prop: 'a' }, { prop: 'b' }, { prop: 'c' }],
      source: [{ a: 'A', b: 'B', c: 'C' }],
    });
    await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      grid.addEventListener('beforecellrender', (event) => {
        if (
          event.detail.colType === 'rgCol' &&
          event.detail.column.itemIndex === 0
        ) {
          event.preventDefault();
        }
      });
      await grid.refresh();
    });
    await page.waitForChanges();
    await expect(dataCell(page, 0, 0)).toHaveCount(0);
    await expect(dataCell(page, 0, 1)).toHaveText('B');

    await callGridMethod(page, 'setDataAt', { row: 0, col: 1, val: 'updated' });
    expect((await getVisibleSource(page))[0].b).toBe('updated');
    await expect(dataCell(page, 0, 1)).toHaveText('updated');
    await expect(dataCell(page, 0, 2)).toHaveText('C');

    await callGridMethod(page, 'setDataAt', { row: 0, col: 0, val: 'hidden' });
    await expect(dataCell(page, 0, 0)).toHaveCount(0);
    await expect(dataCell(page, 0, 1)).toHaveText('updated');
    await expect(dataCell(page, 0, 2)).toHaveText('C');
  });

  test('preserves normal, pinned and render-only updates', async ({ page }) => {
    await mountGrid(page, {
      columns: [
        { prop: 'pinned', pin: 'colPinStart' },
        { prop: 'a' },
        { prop: 'b' },
      ],
      source: [{ pinned: 'P', a: 'A', b: 'B' }],
    });
    await expect(dataCell(page, 0, 0)).toHaveText('A');
    await expect(pinnedStartCell(page, 0)).toHaveText('P');
    await callGridMethod(page, 'setDataAt', { row: 0, col: 0, val: 'updated' });
    await expect(dataCell(page, 0, 0)).toHaveText('updated');
    await expect(dataCell(page, 0, 1)).toHaveText('B');
    await expect(pinnedStartCell(page, 0)).toHaveText('P');

    await callGridMethod(page, 'setDataAt', {
      row: 0,
      col: 0,
      colType: 'colPinStart',
      val: 'pinned update',
    });
    await expect(pinnedStartCell(page, 0)).toHaveText('pinned update');
    await expect(dataCell(page, 0, 0)).toHaveText('updated');

    await page.evaluate(() => {
      document.querySelector<HTMLRevoGridElement>('revo-grid')!.source[0].a =
        'external';
    });
    await callGridMethod(page, 'setDataAt', {
      row: 0,
      col: 0,
      val: 'ignored',
      skipDataUpdate: true,
    });
    await expect(dataCell(page, 0, 0)).toHaveText('external');
    expect((await getVisibleSource(page))[0].a).toBe('external');

    await callGridMethod(page, 'setDataAt', {
      row: 999,
      col: 0,
      skipDataUpdate: true,
    });
    await expect(dataCell(page, 0, 0)).toHaveText('external');
  });

  test('keeps the cell redraw function out of the DOM', async ({ page }) => {
    await mountGrid(page, {
      columns: [{ prop: 'a' }, { prop: 'b' }],
      source: [{ a: 'A', b: 'B' }],
    });
    await expect(dataCell(page, 0, 1)).toHaveText('B');
    await expect(page.locator('revogr-data [redraw]')).toHaveCount(0);

    await callGridMethod(page, 'setDataAt', { row: 0, col: 1, val: 'updated' });
    await expect(dataCell(page, 0, 1)).toHaveText('updated');
    await expect(dataCell(page, 0, 0)).toHaveText('A');
  });
});
