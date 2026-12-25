import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import {
  buildColumns,
  expectVisibleColumnValues,
  mountGrid,
  withHeaderTestId,
  type SampleRow,
} from './helpers';

test.describe('sorting', () => {
  test('sorts rows correctly', async ({ page }) => {
    const source: SampleRow[] = [
      { id: 301, name: 'Charlie', role: 'Engineer', city: 'Porto' },
      { id: 302, name: 'Alice', role: 'Designer', city: 'Lisbon' },
      { id: 303, name: 'Bob', role: 'Manager', city: 'Braga' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID', ...withHeaderTestId('sort-header-id') },
      {
        prop: 'name',
        name: 'Name',
        sortable: true,
        ...withHeaderTestId('sort-header-name'),
      },
      { prop: 'role', name: 'Role', ...withHeaderTestId('sort-header-role') },
    ]);

    await mountGrid(page, { columns, source });

    await expectVisibleColumnValues(page, 1, ['Charlie', 'Alice', 'Bob']);

    await page.getByTestId('sort-header-name').click();
    await expectVisibleColumnValues(page, 1, ['Alice', 'Bob', 'Charlie']);

    await page.getByTestId('sort-header-name').click();
    await expectVisibleColumnValues(page, 1, ['Charlie', 'Bob', 'Alice']);
  });

  test('honors sorting configured before a grid mounts', async ({ page }) => {
    await page.setContent(
      '<div id="grid-host" style="width:600px;height:300px"></div>',
    );
    const grid = page.locator('#grid-host revo-grid');
    const source = [
      { id: 1, team: 'B', amount: 10 },
      { id: 2, team: 'A', amount: 20 },
      { id: 3, team: 'A', amount: 30 },
      { id: 4, team: 'B', amount: 40 },
    ];
    await page.evaluate((rows) => {
      const element = document.createElement('revo-grid');
      element.style.cssText = 'display:block;width:100%;height:100%';
      element.columns = [
        { prop: 'id', name: 'ID' },
        // Explicit sorting configuration takes precedence over column order.
        { prop: 'team', name: 'Team', sortable: true, order: 'desc' },
        { prop: 'amount', name: 'Amount', sortable: true },
      ];
      element.sorting = {
        columns: [
          { prop: 'team', order: 'asc' },
          { prop: 'amount', order: 'desc' },
        ],
      };
      element.source = rows;
      document.getElementById('grid-host')!.append(element);
    }, source);
    await page.waitForChanges();
    await expectVisibleColumnValues(page, 0, ['3', '2', '4', '1']);
    await expect
      .poll(() =>
        grid.evaluate(async (element: HTMLRevoGridElement) =>
          (await element.getVisibleSource()).map((row) => row.id),
        ),
      )
      .toEqual([3, 2, 4, 1]);
    await expect
      .poll(() =>
        grid.evaluate(async (element: HTMLRevoGridElement) =>
          (await element.getSource()).map((row) => row.id),
        ),
      )
      .toEqual([1, 2, 3, 4]);

    // Replacing the source and clearing the sort leave physical identity intact.
    await grid.evaluate((element: HTMLRevoGridElement) => {
      element.source = [
        { id: 5, team: 'B', amount: 60 },
        { id: 6, team: 'A', amount: 50 },
        { id: 7, team: 'A', amount: 70 },
      ];
    });
    await expectVisibleColumnValues(page, 0, ['7', '6', '5']);
    await grid.evaluate((element: HTMLRevoGridElement) =>
      element.clearSorting(),
    );
    await expectVisibleColumnValues(page, 0, ['5', '6', '7']);
  });

  test('distinguishes an empty initial sorting config from column defaults', async ({
    page,
  }) => {
    await page.setContent(
      '<div id="grid-host" style="width:600px;height:300px"></div>',
    );
    const mount = async (explicit: boolean) => {
      await page.evaluate((explicit) => {
        const element = document.createElement('revo-grid');
        element.style.cssText = 'display:block;width:100%;height:100%';
        element.columns = [
          { prop: 'id', name: 'ID', sortable: true, order: 'desc' },
        ];
        element.source = [{ id: 2 }, { id: 1 }, { id: 3 }];
        if (explicit) element.sorting = { columns: [] };
        document.getElementById('grid-host')!.replaceChildren(element);
      }, explicit);
      await page.waitForChanges();
    };
    await mount(false);
    await expectVisibleColumnValues(page, 0, ['3', '2', '1']);
    await mount(true);
    await expectVisibleColumnValues(page, 0, ['2', '1', '3']);
  });

  test('keeps current sorting across DOM moves instead of replaying initial config', async ({
    page,
  }) => {
    await page.setContent(
      '<div id="grid-host" style="width:600px;height:300px"></div>',
    );
    const grid = page.locator('#grid-host revo-grid');
    await page.evaluate(() => {
      const element = document.createElement('revo-grid');
      element.style.cssText = 'display:block;width:100%;height:100%';
      element.columns = [
        { prop: 'id', name: 'ID', sortable: true, order: 'desc' },
        { prop: 'team', name: 'Team', sortable: true },
      ];
      element.sorting = { columns: [{ prop: 'team', order: 'asc' }] };
      element.source = [
        { id: 1, team: 'B' },
        { id: 2, team: 'A' },
        { id: 3, team: 'C' },
      ];
      document.getElementById('grid-host')!.append(element);
    });
    await page.waitForChanges();
    await expectVisibleColumnValues(page, 0, ['2', '1', '3']);

    const move = async () => {
      await grid.evaluate((element: HTMLRevoGridElement) => {
        const parent = element.parentElement!;
        element.remove();
        parent.append(element);
      });
      await page.waitForChanges();
    };
    await move();
    await expectVisibleColumnValues(page, 0, ['2', '1', '3']);
    await expect(grid.locator('.sort-indicator i.asc')).toHaveCount(1);

    // Updating or clearing through the API changes plugin state, not the
    // initial sorting prop. Reconnecting must not reapply the initial prop.
    await grid.evaluate((element: HTMLRevoGridElement) =>
      element.updateColumnSorting({ prop: 'team' }, 'desc', false),
    );
    await expectVisibleColumnValues(page, 0, ['3', '1', '2']);
    await move();
    await expect(grid.locator('.sort-indicator i.desc')).toHaveCount(1);
    await grid.evaluate((element: HTMLRevoGridElement) => {
      element.source = [
        { id: 4, team: 'A' },
        { id: 5, team: 'C' },
        { id: 6, team: 'B' },
      ];
    });
    await expectVisibleColumnValues(page, 0, ['5', '6', '4']);

    await grid.evaluate((element: HTMLRevoGridElement) =>
      element.clearSorting(),
    );
    await expectVisibleColumnValues(page, 0, ['4', '5', '6']);
    await move();
    await expect(grid.locator('.sort-indicator i.sort-off')).toHaveCount(2);
    await grid.evaluate((element: HTMLRevoGridElement) => {
      element.source = [
        { id: 7, team: 'B' },
        { id: 8, team: 'C' },
        { id: 9, team: 'A' },
      ];
    });
    await expectVisibleColumnValues(page, 0, ['7', '8', '9']);

    // The consumer may update the prop while the element is detached.
    await grid.evaluate((element: HTMLRevoGridElement) => {
      const parent = element.parentElement!;
      element.remove();
      element.sorting = { columns: [{ prop: 'team', order: 'asc' }] };
      parent.append(element);
    });
    await expectVisibleColumnValues(page, 0, ['9', '7', '8']);
    await expect(grid.locator('.sort-indicator i.asc')).toHaveCount(1);

    // Data can also be updated while the element is temporarily detached.
    await grid.evaluate((element: HTMLRevoGridElement) => {
      const parent = element.parentElement!;
      element.remove();
      element.source = [
        { id: 10, team: 'C' },
        { id: 11, team: 'A' },
        { id: 12, team: 'B' },
      ];
      parent.append(element);
    });
    await expectVisibleColumnValues(page, 0, ['11', '12', '10']);
  });

  test('sorts NaN before finite numeric values', async ({ page }) => {
    const source: SampleRow[] = [
      { id: Number.NaN, name: 'Invalid', role: 'Engineer', city: 'Porto' },
      { id: 9, name: 'Nine', role: 'Designer', city: 'Lisbon' },
      { id: 2, name: 'Two', role: 'Manager', city: 'Braga' },
    ];
    const columns = buildColumns([
      {
        prop: 'id',
        name: 'ID',
        sortable: true,
        ...withHeaderTestId('sort-header-id-nan'),
      },
    ]);

    await mountGrid(page, { columns, source });
    await expectVisibleColumnValues(page, 0, ['NaN', '9', '2']);

    await page.getByTestId('sort-header-id-nan').click();
    await expectVisibleColumnValues(page, 0, ['NaN', '2', '9']);
  });
});
