import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import { mountGrid } from './helpers';

test('looks up an active plugin by constructor', async ({ page }) => {
  await mountGrid(page, { columns: [{ prop: 'name' }], source: [{ name: 'row' }] });
  const result = await page.evaluate(async () => {
    const grid = document.querySelector('revo-grid')!;
    const plugin = (await grid.getPlugins())[0];
    const byClass = plugin && await grid.getPlugin(plugin.constructor as new (...args: any[]) => typeof plugin);
    return { found: !!plugin, same: plugin === byClass, missing: (await grid.getPlugin('missing')) === undefined };
  });
  expect(result).toEqual({ found: true, same: true, missing: true });
});
