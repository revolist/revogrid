import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import { focusApprovedCell } from './fixtures/approved-grid-focus';
import { getFocused, mountGrid } from './helpers';

test('uses approved Core operations to reveal a cell outside the rendered viewport', async ({
  page,
}) => {
  await mountGrid(page, {
    columns: [{ prop: 'name', name: 'Name' }],
    source: Array.from({ length: 1_000 }, (_, row) => ({
      name: `Record ${row}`,
    })),
  });
  await page.locator('revo-grid').evaluate((grid) => {
    grid.id = 'orders';
  });

  const last = page.getByRole('gridcell', { name: 'Record 999', exact: true });
  await expect(last).toHaveCount(0);
  const request = { gridId: 'orders', row: 999, column: 0, field: 'name' };
  await expect(
    page.evaluate(focusApprovedCell, {
      ...request,
      approved: false,
    }),
  ).rejects.toThrow('did not approve');
  expect(await getFocused(page)).toBeNull();

  await expect(
    page.evaluate(focusApprovedCell, {
      ...request,
      approved: true,
      field: 'obsolete',
    }),
  ).rejects.toThrow('outside the current view');
  expect(await getFocused(page)).toBeNull();

  await expect(
    page.evaluate(focusApprovedCell, {
      ...request,
      approved: true,
    }),
  ).resolves.toEqual({ x: 0, y: 999 });
  await expect(last).toBeVisible();
});
