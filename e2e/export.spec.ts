import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import type { ExportFilePlugin } from '../src/plugins/export/export.plugin';
import {
  SAMPLE_ROWS,
  basicColumns,
  getExportCsv,
  mountGrid,
  SELECTORS,
} from './helpers';

test.describe('export', () => {
  test('enables exporting after mount', async ({ page }) => {
    await mountGrid(page, {
      columns: basicColumns(),
      source: SAMPLE_ROWS.pair,
    });
    expect(await getExportCsv(page)).toBeNull();

    await page.locator<HTMLRevoGridElement>(SELECTORS.grid).evaluate((grid) => {
      grid.exporting = true;
    });
    expect(await getExportCsv(page)).toContain('1,Alice,Engineer,Lisbon');
  });

  test('cancels file download before export and still allows a later download', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: basicColumns(),
      source: SAMPLE_ROWS.pair,
      exporting: true,
    });
    const clicks = await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      let downloadClicks = 0;
      grid.addEventListener(
        'click',
        (event) => {
          if ((event.target as HTMLElement).tagName === 'A') downloadClicks++;
        },
        true,
      );
      grid.addEventListener('beforeexport', (event) => event.preventDefault(), {
        once: true,
      });
      const plugin = (await grid.getPlugins()).find(
        (plugin) => 'exportFile' in plugin,
      ) as ExportFilePlugin;
      await plugin.exportFile({ filename: 'cancelled' });
      return downloadClicks;
    });
    expect(clicks).toBe(0);
    expect(await page.locator('revo-grid a[download]').count()).toBe(0);

    const downloadPromise = page.waitForEvent('download');
    await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      const plugin = (await grid.getPlugins()).find(
        (plugin) => 'exportFile' in plugin,
      ) as ExportFilePlugin;
      await plugin.exportFile({ filename: 'allowed' });
    });
    expect((await downloadPromise).suggestedFilename()).toBe('allowed.csv');
  });

  test('uses a default file name when none is provided', async ({ page }) => {
    await mountGrid(page, {
      columns: basicColumns(),
      source: SAMPLE_ROWS.pair,
      exporting: true,
    });
    const downloadPromise = page.waitForEvent('download');
    await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      const plugin = (await grid.getPlugins()).find(
        (plugin) => 'exportFile' in plugin,
      ) as ExportFilePlugin;
      await plugin.exportFile();
    });
    expect((await downloadPromise).suggestedFilename()).toBe('export.csv');
  });

  test('uses csv when fileKind is undefined', async ({ page }) => {
    await mountGrid(page, {
      columns: basicColumns(),
      source: SAMPLE_ROWS.pair,
      exporting: true,
    });
    const downloadPromise = page.waitForEvent('download');
    await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      const plugin = (await grid.getPlugins()).find(
        (plugin) => 'exportFile' in plugin,
      ) as ExportFilePlugin;
      await plugin.exportFile({ fileKind: undefined });
    });
    expect((await downloadPromise).suggestedFilename()).toBe('export.csv');
  });

  test('exports the visible grid data as csv', async ({ page }) => {
    await mountGrid(page, {
      columns: basicColumns(),
      source: SAMPLE_ROWS.pair,
      exporting: true,
    });

    const csv = await getExportCsv(page);
    expect(csv).toContain('\uFEFF');
    expect(csv).toContain('"ID","Name","Role","City"');
    expect(csv).toContain('1,Alice,Engineer,Lisbon');
    expect(csv).toContain('2,Ben,Designer,Porto');
  });

  test('exports 200,000 rows in order with pinned rows', async ({ page }) => {
    const rowCount = 200_000;
    await mountGrid(page, {
      columns: [{ prop: 'id', name: 'ID' }],
      source: [],
      pinnedTopSource: [{ id: 'top' }],
      pinnedBottomSource: [{ id: 'bottom' }],
      exporting: true,
    });

    await page
      .locator<HTMLRevoGridElement>(SELECTORS.grid)
      .evaluate((grid, count) => {
        grid.source = Array.from({ length: count }, (_, id) => ({ id }));
      }, rowCount);
    await page.waitForChanges();

    const lines = (await getExportCsv(page))?.split('\r\n') ?? [];
    expect(lines).toHaveLength(rowCount + 3);
    expect(lines[0]).toBe('\uFEFF"ID"');
    expect(lines[1]).toBe('top');
    expect(lines[rowCount + 2]).toBe('bottom');
    const firstWrongRow = lines
      .slice(2, -1)
      .findIndex((line, id) => line !== String(id));
    expect(firstWrongRow).toBe(-1);
  });
});
