import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import { clickFilterButton, mountGrid, withHeaderTestId } from './helpers';

test('filter list does not inherit document list spacing', async ({ page }) => {
  await mountGrid(page, {
    columns: [{ prop: 'name', name: 'Name', filter: true, ...withHeaderTestId('name-header') }],
    source: [{ name: 'Alice' }, { name: 'Bob' }],
    filter: true,
  });
  await page.evaluate(() => document.body.classList.add('vp-doc'));
  await page.addStyleTag({ content: '.vp-doc ul { margin: 16px 0; padding-left: 20px; }' });
  await clickFilterButton(page, 'name-header');
  const list = page.locator('revogr-filter-panel .multi-filter-list-container');
  await expect(list).toHaveCSS('margin-top', '0px');
  await expect(list).toHaveCSS('margin-bottom', '0px');
  await expect(list).toHaveCSS('padding-left', '0px');
});
