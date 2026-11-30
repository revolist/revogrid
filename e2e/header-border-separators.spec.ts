import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import { mountGrid } from './helpers';

for (const theme of ['default', 'compact', 'darkCompact', 'material'] as const) {
  test(`${theme} grouped headers paint each horizontal separator once`, async ({ page }) => {
    await mountGrid(page, {
      theme,
      columns: [{ name: 'Group', children: [{ prop: 'name', name: 'Name' }, { prop: 'role', name: 'Role' }] }],
      source: [{ name: 'Alice', role: 'Engineer' }],
    });
    const group = page.locator('revo-grid revogr-header .header-rgRow.group').first();
    const leaf = page.locator('revo-grid revogr-header .header-rgRow:not(.group)').first();
    await expect(group).toBeVisible();
    await expect(leaf).toBeVisible();
    const outerLines = (shadow: string) =>
      (shadow.match(/rgba?\([^)]*\)\s+[^,]+/g) ?? []).filter((line) => !line.includes('inset'));
    expect(outerLines(await leaf.evaluate((element) => getComputedStyle(element).boxShadow))).toHaveLength(0);
    if (theme === 'default') {
      for (const cell of [group.locator('.rgHeaderCell').first(), leaf.locator('.rgHeaderCell').first()]) {
        expect(outerLines(await cell.evaluate((element) => getComputedStyle(element).boxShadow))).toHaveLength(0);
      }
    }
  });
}
