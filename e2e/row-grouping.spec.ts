import { expect } from '@playwright/test';
import { test, type E2EPage } from '@stencil/playwright';
import {
  SELECTORS,
  buildColumns,
  clickFilterButton,
  dataCell,
  dispatchClipboardEvent,
  editCellValue,
  expectFocusedCell,
  expectVisibleColumnValues,
  getCopiedText,
  mainDataRows,
  mountGrid,
  visibleColumnValues,
  withHeaderTestId,
} from './helpers';

test('bulk expansion renders a large group and its final row', async ({
  page,
}) => {
  await mountGrid(page, {
    columns: buildColumns([{ prop: 'id', name: 'ID' }]),
    source: [],
    grouping: { props: ['team'], expandedAll: true },
    rowSize: 20,
  });
  await page.evaluate(() => {
    document.querySelector<HTMLRevoGridElement>('revo-grid')!.source =
      Array.from({ length: 220000 }, (_, id) => ({ id, team: 'North' }));
  });
  await page.waitForChanges();
  await expect(mainDataRows(page).first()).toContainText('North');
  await page.evaluate(async () => {
    const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
    const plugin = (await grid.getPlugins()).find(
      (p) => 'setAllGroupsExpanded' in p,
    ) as unknown as { setAllGroupsExpanded(value: boolean): void };
    plugin.setAllGroupsExpanded(false);
  });
  await page.waitForChanges();
  await expect(mainDataRows(page)).toHaveCount(1);
  await page.evaluate(async () => {
    const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
    const plugin = (await grid.getPlugins()).find(
      (p) => 'setAllGroupsExpanded' in p,
    ) as unknown as { setAllGroupsExpanded(value: boolean): void };
    plugin.setAllGroupsExpanded(true);
    await grid.scrollToRow(220000);
  });
  await page.waitForChanges();
  await expect(mainDataRows(page).last()).toContainText('219999');
});

test('bulk expansion preserves filtered sorted rows and resized heights', async ({
  page,
}) => {
  await mountGrid(page, {
    columns: buildColumns([
      {
        prop: 'name',
        name: 'Name',
        sortable: true,
        ...withHeaderTestId('bulk-name'),
      },
      { prop: 'role', name: 'Role', filter: true },
    ]),
    source: [
      { name: 'Ben', team: 'North', role: 'Engineer' },
      { name: 'Alice', team: 'North', role: 'Manager' },
      { name: 'Cara', team: 'South', role: 'Manager' },
    ],
    grouping: { props: ['team'], expandedAll: true },
    filter: {
      multiFilterItems: {
        role: [{ id: 0, type: 'eq', value: 'Manager', relation: 'and' }],
      },
    },
    rowHeaders: true,
    rowSize: 36,
  });
  await page.getByTestId('bulk-name').click();
  await expectVisibleColumnValues(page, 0, ['Alice', 'Cara']);
  await enableRowResize(page);
  await dragResizeHandle(page, await rowIndexByText(page, 'Alice'), 24);
  const before = await rowHeightByText(page, 'Alice');
  async function toggle(expanded: boolean) {
    await page.evaluate(async (expanded) => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      const plugin = (await grid.getPlugins()).find(
        (p) => 'setAllGroupsExpanded' in p,
      ) as unknown as { setAllGroupsExpanded(value: boolean): void };
      if (!plugin) throw new Error('Bulk grouping API unavailable');
      plugin.setAllGroupsExpanded(expanded);
    }, expanded);
    await page.waitForChanges();
  }
  await toggle(false);
  await expect(mainDataRows(page)).toHaveCount(2);
  await expect(
    page.locator(`${SELECTORS.mainViewport} .groupingRow`),
  ).toContainText(['North', 'South']);
  await toggle(true);
  await expectVisibleColumnValues(page, 0, ['Alice', 'Cara']);
  expect(await rowHeightByText(page, 'Alice')).toBeCloseTo(before, 0);
  await toggle(false);
  await page.evaluate(() => {
    document.querySelector<HTMLRevoGridElement>('revo-grid')!.source = [
      { name: 'Eve', team: 'West', role: 'Manager' },
      { name: 'Finn', team: 'West', role: 'Engineer' },
    ];
  });
  await page.waitForChanges();
  await expect(mainDataRows(page)).toHaveCount(1);
  await toggle(true);
  await expectVisibleColumnValues(page, 0, ['Eve']);
  await page
    .locator(
      `${SELECTORS.mainViewport} .groupingRow ${SELECTORS.groupExpandButton}`,
    )
    .click();
  await expect(mainDataRows(page)).toHaveCount(1);
});

async function enableRowResize(page: E2EPage) {
  await page.evaluate(() => {
    const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
    if (!grid) throw new Error('Grid was not found');
    grid.resizeRow = true;
  });
  await page.evaluate(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await page.waitForChanges();
}

function resizeHandle(page: E2EPage, rowIndex: number) {
  return page.locator(
    `${SELECTORS.rowHeaderViewport} revogr-data[type="rgRow"][col-type="rowHeaders"] .rgRow[data-rgrow="${rowIndex}"] > .row-resize-handle`,
  );
}

async function rowIndexByText(page: E2EPage, text: string) {
  const index = await mainDataRows(page)
    .filter({ hasText: text })
    .first()
    .getAttribute('data-rgrow');
  if (index === null) throw new Error(`Row "${text}" was not found`);
  return Number(index);
}

async function rowHeightByText(page: E2EPage, text: string) {
  const box = await mainDataRows(page)
    .filter({ hasText: text })
    .first()
    .boundingBox();
  if (!box) throw new Error(`Row "${text}" was not rendered`);
  return box.height;
}

async function dragResizeHandle(
  page: E2EPage,
  rowIndex: number,
  deltaY: number,
  release = true,
) {
  const box = await resizeHandle(page, rowIndex).boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width / 2;
  const y = box!.y + 1;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + deltaY, { steps: 5 });
  if (release) {
    await page.mouse.up();
    await page.waitForChanges();
  }
}

test.describe('row grouping', () => {
  test('keeps row heights attached after grouping is cleared and rows are trimmed', async ({ page }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'South' },
        { name: 'Cara', team: 'North' },
      ],
      grouping: { props: ['team'], expandedAll: true },
      rowSize: 30,
      rowDefinitions: [{ type: 'rgRow', index: 1, size: 60 }],
    });

    await page.evaluate(() => {
      document.querySelector<HTMLRevoGridElement>('revo-grid')!.grouping = {};
    });
    await page.waitForChanges();
    await expectVisibleColumnValues(page, 0, ['Alice', 'Cara', 'Ben']);
    expect(await rowHeightByText(page, 'Ben')).toBeCloseTo(60, 0);

    await page.evaluate(async () => {
      await document.querySelector<HTMLRevoGridElement>('revo-grid')!.addTrimmed({ 1: true }, 'custom');
    });
    await page.waitForChanges();
    await expectVisibleColumnValues(page, 0, ['Alice', 'Cara']);
    expect(await rowHeightByText(page, 'Alice')).toBeCloseTo(30, 0);
    expect(await rowHeightByText(page, 'Cara')).toBeCloseTo(30, 0);

    await page.evaluate(async () => {
      await document.querySelector<HTMLRevoGridElement>('revo-grid')!.addTrimmed({}, 'custom');
    });
    await page.waitForChanges();
    await expectVisibleColumnValues(page, 0, ['Alice', 'Cara', 'Ben']);
    expect(await rowHeightByText(page, 'Ben')).toBeCloseTo(60, 0);
    expect(await rowHeightByText(page, 'Cara')).toBeCloseTo(30, 0);
  });

  test('honors grouping cleared by a beforegroupingapply callback', async ({ page }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'South' },
      ],
    });

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      grid.addEventListener('beforegroupingapply', () => {
        grid.grouping = {};
      }, { once: true });
      grid.grouping = { props: ['team'], expandedAll: true };
    });
    await page.waitForChanges();
    await expect(page.locator(`${SELECTORS.mainViewport} .groupingRow`)).toHaveCount(0);
    await expectVisibleColumnValues(page, 0, ['Alice', 'Ben']);

    await page.evaluate(() => {
      document.querySelector<HTMLRevoGridElement>('revo-grid')!.grouping = {
        props: ['team'], expandedAll: true,
      };
    });
    await page.waitForChanges();
    const north = page.locator(`${SELECTORS.mainViewport} .groupingRow`).filter({ hasText: 'North' });
    await north.locator(SELECTORS.groupExpandButton).click();
    await expectVisibleColumnValues(page, 0, ['Ben']);
    await north.locator(SELECTORS.groupExpandButton).click();
    await expectVisibleColumnValues(page, 0, ['Alice', 'Ben']);
  });

  test('preserves array-row properties through cell edits, paste and regrouping', async ({ page }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 0, name: 'Name' }, { prop: 1, name: 'Value' }]),
      source: [],
    });
    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      const shared = Object.assign(['Alice', '1'], { team: 'North' });
      grid.source = [shared, shared];
      grid.grouping = { props: ['team'], expandedAll: true };
    });
    await page.waitForChanges();

    await editCellValue(page, 2, 1, '9');
    await expect(dataCell(page, 1, 1)).toHaveText('1');
    await expect(dataCell(page, 2, 1)).toHaveText('9');
    await dataCell(page, 1, 1).click();
    await dispatchClipboardEvent(page, 'paste', '7');
    await expect(dataCell(page, 1, 1)).toHaveText('7');

    const rows = await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      grid.grouping = { ...grid.grouping };
      return (await grid.getSource()).map(row => ({
        array: Array.isArray(row), name: row[0], value: row[1], team: row.team,
      }));
    });
    await page.waitForChanges();
    expect(rows).toEqual([
      { array: true, name: 'Alice', value: '7', team: 'North' },
      { array: true, name: 'Alice', value: '9', team: 'North' },
    ]);
    await expect(page.locator(`${SELECTORS.mainViewport} .groupingRow`)).toHaveText('North');
    await expectVisibleColumnValues(page, 1, ['7', '9']);
  });

  test('keeps incoming rows when a source callback clears grouping', async ({ page }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [{ name: 'Alice', team: 'North' }],
      grouping: { props: ['team'], expandedAll: true },
    });
    const source = await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      grid.addEventListener('beforegroupingapply', () => {
        grid.grouping = {};
      }, { once: true });
      grid.source = [{ name: 'Ben', team: 'South' }];
      return grid.getSource();
    });
    await page.waitForChanges();

    expect(source).toEqual([{ name: 'Ben', team: 'South' }]);
    await expect(page.locator(`${SELECTORS.mainViewport} .groupingRow`)).toHaveCount(0);
    await expectVisibleColumnValues(page, 0, ['Ben']);
  });

  test('keeps a resized data row height when grouping is enabled', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name', name: 'Name' }]),
      source: [
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'North' },
        { name: 'Cara', team: 'South' },
      ],
      rowHeaders: true,
      rowSize: 36,
    });
    await enableRowResize(page);

    await dragResizeHandle(page, await rowIndexByText(page, 'Alice'), 24);
    expect(await rowHeightByText(page, 'Alice')).toBeCloseTo(60, 0);

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      grid.grouping = { props: ['team'], expandedAll: true };
    });
    await page.waitForChanges();

    expect(await rowHeightByText(page, 'Alice')).toBeCloseTo(60, 0);
    const northGroup = await mainDataRows(page)
      .filter({ hasText: 'North' })
      .first()
      .boundingBox();
    expect(northGroup?.height).toBeCloseTo(36, 0);
  });

  test('keeps group-header and child heights attached through regrouping', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name', name: 'Name' }]),
      source: [
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'North' },
        { name: 'Cara', team: 'South' },
      ],
      grouping: { props: ['team'], expandedAll: true },
      rowHeaders: true,
      rowSize: 36,
    });
    await enableRowResize(page);

    await dragResizeHandle(page, await rowIndexByText(page, 'North'), 12);
    await dragResizeHandle(page, await rowIndexByText(page, 'Alice'), 24);
    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      grid.grouping = { ...(grid.grouping as object) };
    });
    await page.waitForChanges();

    expect(await rowHeightByText(page, 'North')).toBeCloseTo(48, 0);
    expect(await rowHeightByText(page, 'Alice')).toBeCloseTo(60, 0);
    expect(await rowHeightByText(page, 'South')).toBeCloseTo(36, 0);
  });

  test('cancels an active resize before grouping rebuilds indexes', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name', name: 'Name' }]),
      source: [
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'South' },
      ],
      rowHeaders: true,
      rowSize: 36,
    });
    await enableRowResize(page);
    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      (
        globalThis as typeof globalThis & { __groupCancelCount?: number }
      ).__groupCancelCount = 0;
      grid.addEventListener('rowresizecancel', () => {
        (
          globalThis as typeof globalThis & { __groupCancelCount?: number }
        ).__groupCancelCount! += 1;
      });
    });

    await dragResizeHandle(page, 0, 24, false);
    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      grid.grouping = { props: ['team'], expandedAll: true };
    });
    await page.mouse.up();
    await page.waitForChanges();

    expect(
      await page.evaluate(
        () =>
          (globalThis as typeof globalThis & { __groupCancelCount?: number })
            .__groupCancelCount,
      ),
    ).toBe(1);
    expect(await rowHeightByText(page, 'North')).toBeCloseTo(36, 0);
    expect(await rowHeightByText(page, 'Alice')).toBeCloseTo(36, 0);
  });

  test('remaps resized rows when grouped source is replaced', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name', name: 'Name' }]),
      source: [
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'North' },
        { name: 'Cara', team: 'South' },
      ],
      grouping: { props: ['team'], expandedAll: true },
      rowHeaders: true,
      rowSize: 36,
    });
    await enableRowResize(page);
    await dragResizeHandle(page, await rowIndexByText(page, 'Alice'), 24);

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      grid.source = [
        { name: 'Dora', team: 'South' },
        { name: 'Evan', team: 'North' },
        { name: 'Finn', team: 'North' },
      ];
    });
    await page.waitForChanges();

    expect(await rowHeightByText(page, 'Dora')).toBeCloseTo(60, 0);
    expect(await rowHeightByText(page, 'South')).toBeCloseTo(36, 0);
    expect(await rowHeightByText(page, 'Evan')).toBeCloseTo(36, 0);
  });

  test('preserves a resized trailing row when replacement has fewer groups', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name', name: 'Name' }]),
      source: [
        { name: 'A0', team: 'A' },
        { name: 'A1', team: 'A' },
        { name: 'B0', team: 'B' },
        { name: 'B1', team: 'B' },
        { name: 'C0', team: 'C' },
        { name: 'C1', team: 'C' },
      ],
      grouping: { props: ['team'], expandedAll: true },
      rowHeaders: true,
      rowSize: 36,
    });
    await enableRowResize(page);
    await dragResizeHandle(page, await rowIndexByText(page, 'C1'), 24);

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      grid.source = Array.from({ length: 6 }, (_, index) => ({
        name: `New ${index}`,
        team: 'Only',
      }));
    });
    await page.waitForChanges();

    expect(await rowHeightByText(page, 'New 5')).toBeCloseTo(60, 0);
    expect(await rowHeightByText(page, 'New 4')).toBeCloseTo(36, 0);
  });

  test('maps resized rows by physical order when sorted source is replaced', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([
        {
          prop: 'name',
          name: 'Name',
          sortable: true,
          ...withHeaderTestId('sorted-replacement-resize-name'),
        },
      ]),
      source: [
        { name: 'Charlie', team: 'Team' },
        { name: 'Alice', team: 'Team' },
        { name: 'Dan', team: 'Team' },
        { name: 'Ben', team: 'Team' },
      ],
      grouping: { props: ['team'], expandedAll: true },
      rowHeaders: true,
      rowSize: 36,
    });
    await enableRowResize(page);
    await dragResizeHandle(page, await rowIndexByText(page, 'Charlie'), 24);
    await page.getByTestId('sorted-replacement-resize-name').click();
    await expectVisibleColumnValues(page, 0, [
      'Alice',
      'Ben',
      'Charlie',
      'Dan',
    ]);

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      grid.source = [
        { name: 'Zoe', team: 'Team' },
        { name: 'Adam', team: 'Team' },
        { name: 'Mike', team: 'Team' },
        { name: 'Beth', team: 'Team' },
      ];
    });
    await page.waitForChanges();

    expect(await rowHeightByText(page, 'Zoe')).toBeCloseTo(60, 0);
    expect(await rowHeightByText(page, 'Mike')).toBeCloseTo(36, 0);
  });

  test('cancels an active row resize before programmatic sorting', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([
        {
          prop: 'name',
          name: 'Name',
          sortable: true,
          ...withHeaderTestId('active-resize-sort-name'),
        },
      ]),
      source: [
        { name: 'Charlie', team: 'North' },
        { name: 'Alice', team: 'North' },
        { name: 'Dan', team: 'South' },
        { name: 'Ben', team: 'South' },
      ],
      grouping: { props: ['team'], expandedAll: true },
      rowHeaders: true,
      rowSize: 36,
    });
    await enableRowResize(page);
    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      (
        globalThis as typeof globalThis & { __resizeCancelCount?: number }
      ).__resizeCancelCount = 0;
      grid.addEventListener('rowresizecancel', () => {
        (
          globalThis as typeof globalThis & { __resizeCancelCount?: number }
        ).__resizeCancelCount! += 1;
      });
    });

    await dragResizeHandle(
      page,
      await rowIndexByText(page, 'Charlie'),
      24,
      false,
    );
    await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      await grid.updateColumnSorting({ prop: 'name' }, 'asc', false);
    });
    await expect
      .poll(() => visibleColumnValues(page, 0))
      .toEqual(['Alice', 'Charlie', 'Ben', 'Dan']);
    await page.mouse.up();
    await page.waitForChanges();

    expect(
      await page.evaluate(
        () =>
          (
            globalThis as typeof globalThis & {
              __resizeCancelCount?: number;
            }
          ).__resizeCancelCount,
      ),
    ).toBe(1);
    expect(await rowHeightByText(page, 'Alice')).toBeCloseTo(36, 0);
    expect(await rowHeightByText(page, 'Charlie')).toBeCloseTo(36, 0);
  });
  test('renders grouped rows and toggles expansion', async ({ page }) => {
    const source = [
      { id: 1, name: 'Alice', role: 'Engineer', city: 'Lisbon', team: 'North' },
      { id: 2, name: 'Ben', role: 'Designer', city: 'Porto', team: 'North' },
      { id: 3, name: 'Cara', role: 'Manager', city: 'Braga', team: 'South' },
      { id: 4, name: 'Dan', role: 'Analyst', city: 'Coimbra', team: 'South' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      { prop: 'role', name: 'Role' },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, {
      columns,
      source,
      grouping: {
        props: ['team'],
        expandedAll: true,
        prevExpanded: {
          North: true,
          South: true,
        },
      },
      rowHeaders: true,
    });

    const mainGroupRows = page.locator(
      `${SELECTORS.mainViewport} .groupingRow`,
    );
    const northGroupToggle = mainGroupRows
      .filter({ hasText: 'North' })
      .locator(SELECTORS.groupExpandButton);

    await expect(mainGroupRows).toContainText(['North', 'South']);
    await expect(mainGroupRows).toHaveCount(2);
    await expect(mainGroupRows.filter({ hasText: 'North' })).toHaveAttribute(
      'expanded',
      /^(|true)$/,
    );
    await expectVisibleColumnValues(page, 1, ['Alice', 'Ben', 'Cara', 'Dan']);

    await northGroupToggle.click();
    await expect(
      mainGroupRows.filter({ hasText: 'North' }),
    ).not.toHaveAttribute('expanded', /^(|true)$/);
    await expectVisibleColumnValues(page, 1, ['Cara', 'Dan']);

    await northGroupToggle.click();
    await expect(mainGroupRows.filter({ hasText: 'North' })).toHaveAttribute(
      'expanded',
      /^(|true)$/,
    );
    await expectVisibleColumnValues(page, 1, ['Alice', 'Ben', 'Cara', 'Dan']);
  });

  test('renders boolean false distinctly from an empty group value', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name', name: 'Name' }]),
      source: [
        { name: 'Boolean group', group: false },
        { name: 'Empty group', group: null },
      ],
      grouping: {
        props: ['group'],
        expandedAll: true,
        emptyGroupValue: '(empty)',
      },
    });

    const mainGroupRows = page.locator(
      `${SELECTORS.mainViewport} .groupingRow`,
    );
    await expect(mainGroupRows).toHaveCount(2);
    expect(
      (await mainGroupRows.allTextContents()).map((label) => label.trim()),
    ).toEqual(['false', '(empty)']);
  });

  test('keeps custom null and undefined group values through sorting', async ({ page }) => {
    await mountGrid(page, {
      columns: buildColumns([{
        prop: 'name', sortable: true, ...withHeaderTestId('custom-group-name'),
      }]),
      source: [
        { name: 'Null key', team: null },
        { name: 'Empty key', team: '' },
        { name: 'Undefined key' },
      ],
    });
    await page.evaluate(() => {
      document.querySelector<HTMLRevoGridElement>('revo-grid')!.grouping = {
        props: ['team'],
        expandedAll: true,
        emptyGroupValue: 'Default resolver only',
        getGroupValue: (model, prop) => model[prop],
      };
    });
    await page.waitForChanges();

    const groups = page.locator(`${SELECTORS.mainViewport} .groupingRow`);
    await expect(groups).toHaveCount(3);
    expect((await groups.allTextContents()).map(text => text.trim())).toEqual(['null', '', 'undefined']);
    await page.getByTestId('custom-group-name').click();
    await expectVisibleColumnValues(page, 0, ['Empty key', 'Null key', 'Undefined key']);
    await groups.filter({ hasText: 'undefined' }).locator(SELECTORS.groupExpandButton).click();
    await expectVisibleColumnValues(page, 0, ['Empty key', 'Null key']);
  });

  test('keeps the legacy full-row group label template unchanged', async ({ page }) => {
    await mountGrid(page, {
      columns: buildColumns([
        { prop: 'name', name: 'Name' },
        { prop: 'role', name: 'Role' },
      ]),
      source: [
        { name: 'Alice', role: 'Engineer', team: 'North' },
        { name: 'Ben', role: 'Designer', team: 'South' },
      ],
    });

    await page.evaluate(() => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      grid.grouping = {
        props: ['team'],
        expandedAll: true,
        groupLabelTemplate(createElement: any, { name }: any) {
          return createElement(
            'span',
            { 'data-testid': 'legacy-group-label' },
            `legacy:${name}`,
          );
        },
      };
    });
    await page.waitForChanges();

    const mainGroupRows = page.locator(
      `${SELECTORS.mainViewport} .groupingRow`,
    );
    await expect(mainGroupRows.getByTestId('legacy-group-label')).toHaveCount(
      2,
    );
    await expect(mainGroupRows.getByTestId('legacy-group-label')).toContainText(
      ['legacy:North', 'legacy:South'],
    );
    await expect(mainGroupRows.locator('.groupingCell')).toHaveCount(0);
  });

  test('renders the configured value for missing nested group keys', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([
        { prop: 'a', name: 'A' },
        { prop: 'b', name: 'B' },
      ]),
      source: [
        { a: '1', b: '1', key: 'b' },
        { a: '2', b: '2', key: 'b', key2: 'c' },
        { a: '3', b: '3', key: 'b', key2: 'd' },
        { a: '4', b: '4', key: 'a', key2: 'c' },
      ],
    });

    await page.evaluate(() => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      const props = ['key', 'key2'];
      grid.grouping = {
        props,
        expandedAll: true,
        emptyGroupValue: '(empty)',
        groupLabelTemplate(createElement: any, { name, depth }: any) {
          return createElement(
            'span',
            { 'data-testid': 'nullish-group-label' },
            `${props[depth]}: ${name}`,
          );
        },
      };
    });
    await page.waitForChanges();

    const labels = page.locator(
      `${SELECTORS.mainViewport} [data-testid="nullish-group-label"]`,
    );
    await expect(labels).toHaveCount(6);
    await expect(labels).toContainText([
      'key: b',
      'key2: (empty)',
      'key2: c',
      'key2: d',
      'key: a',
      'key2: c',
    ]);
    expect(
      (await labels.allTextContents()).some((label) => label.includes('null')),
    ).toBe(false);
  });

  test('renders custom group cells from the horizontal virtual viewport', async ({
    page,
  }) => {
    const metricColumns = Array.from({ length: 40 }, (_, index) => ({
      prop: `metric${index}`,
      name: `Metric ${index}`,
      size: 100,
    }));
    const metricValues = Object.fromEntries(
      metricColumns.map(({ prop }, index) => [prop, index]),
    );

    await mountGrid(page, {
      width: 340,
      columns: buildColumns([
        { prop: 'name', name: 'Group', size: 100 },
        ...metricColumns,
      ]),
      source: [
        { name: 'Alice', team: 'North', ...metricValues },
        { name: 'Ben', team: 'North', ...metricValues },
        { name: 'Cara', team: 'South', ...metricValues },
        { name: 'Dan', team: 'South', ...metricValues },
      ],
    });

    await page.evaluate(() => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      grid.grouping = {
        props: ['team'],
        expandedAll: true,
        groupLabelTemplate(createElement: any) {
          return createElement(
            'span',
            { 'data-testid': 'unused-legacy-group-label' },
            'legacy',
          );
        },
        groupCellTemplate(createElement: any, props: any) {
          const content = props.group.isLabelColumn
            ? `group:${props.group.name}`
            : `${String(props.column.prop)}:${String(props.value ?? '')}`;
          if (props.group.isLabelColumn) {
            return createElement(
              'button',
              {
                'data-testid': `virtual-group-toggle-${props.group.name}`,
                onClick: props.group.onExpand,
              },
              content,
            );
          }
          return createElement(
            'span',
            {
              'data-testid': 'virtual-group-value',
              'data-prop': String(props.column.prop),
            },
            content,
          );
        },
      };
    });
    await page.waitForChanges();

    await page.evaluate(async () => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      const store = await grid.getSourceStore();
      const syntheticRows = new Map(store.get('syntheticRows'));
      syntheticRows.forEach((row, id) => {
        const groupName = row['__rvgr-name'];
        const groupRow = { ...row };
        for (let index = 0; index < 40; index++) {
          groupRow[`metric${index}`] = `${groupName}-${index}`;
        }
        syntheticRows.set(id, groupRow);
      });
      store.set('syntheticRows', syntheticRows);
    });
    await page.waitForChanges();

    const mainGroupRows = page.locator(
      `${SELECTORS.mainViewport} .groupingRow`,
    );
    const groupCells = mainGroupRows.locator('.groupingCell');

    await expect(
      mainGroupRows.getByTestId('unused-legacy-group-label'),
    ).toHaveCount(0);
    await expect(
      mainGroupRows.getByTestId('virtual-group-toggle-North'),
    ).toHaveCount(1);
    await expect(
      mainGroupRows
        .filter({ hasText: 'group:North' })
        .locator('[data-testid="virtual-group-value"][data-prop="metric0"]'),
    ).toContainText('metric0:North-0');
    expect(await groupCells.count()).toBeLessThan(20);

    await dataCell(page, 0, 1).click();
    await expectFocusedCell(page, { x: 1, y: 0 });
    await page.keyboard.press('ArrowRight');
    await expectFocusedCell(page, { x: 2, y: 0 });
    await page.keyboard.press('ArrowDown');
    await expectFocusedCell(page, { x: 2, y: 1 });
    await page.keyboard.press('ArrowUp');
    await expectFocusedCell(page, { x: 2, y: 0 });

    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expectFocusedCell(page, { x: 0, y: 0 });
    expect(await getCopiedText(page)).toBe('North');

    await dataCell(page, 0, 2).click();
    await expectFocusedCell(page, { x: 2, y: 0 });
    expect(await getCopiedText(page)).toBe('North-1');
    await dispatchClipboardEvent(page, 'paste', 'Updated value');
    await expect(dataCell(page, 0, 2)).toHaveText('metric1:Updated value');
    const copiedGroupValue = await getCopiedText(page);
    expect(copiedGroupValue).toBe('Updated value');
    await dataCell(page, 1, 2).click();
    await dispatchClipboardEvent(page, 'paste', copiedGroupValue);
    await expect(dataCell(page, 1, 2)).toHaveText('Updated value');

    await mainGroupRows.getByTestId('virtual-group-toggle-North').click();
    await expect(
      page.locator(
        `${SELECTORS.mainViewport} ${SELECTORS.renderedRows}:not(.groupingRow)`,
      ),
    ).toHaveCount(2);

    const initialColumnIndexes = await groupCells.evaluateAll((cells) => [
      ...new Set(cells.map((cell) => Number(cell.getAttribute('data-rgCol')))),
    ]);
    expect(initialColumnIndexes).toContain(0);

    await page.evaluate(async () => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      await grid.scrollToColumnIndex(25);
    });
    await page.waitForChanges();

    await expect
      .poll(() =>
        groupCells
          .evaluateAll((cells) => [
            ...new Set(
              cells.map((cell) => Number(cell.getAttribute('data-rgCol'))),
            ),
          ])
          .then(
            (indexes) =>
              indexes.length > 0 && indexes.every((index) => index > 10),
          ),
      )
      .toBe(true);
    expect(await groupCells.count()).toBeLessThan(20);
  });

  test('filters collapsed grouped rows and keeps only matching branches visible', async ({
    page,
  }) => {
    const source = [
      { id: 1, name: 'Alice', role: 'Engineer', city: 'Lisbon', team: 'North' },
      { id: 2, name: 'Ben', role: 'Designer', city: 'Porto', team: 'North' },
      { id: 3, name: 'Cara', role: 'Manager', city: 'Braga', team: 'South' },
      { id: 4, name: 'Dan', role: 'Analyst', city: 'Coimbra', team: 'South' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('group-filter-role'),
      },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, {
      columns,
      source,
      filter: true,
      grouping: {
        props: ['team'],
        expandedAll: false,
      },
      rowHeaders: true,
    });

    await expect(mainDataRows(page)).toHaveCount(2);

    await clickFilterButton(page, 'group-filter-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await expect(filterPanel).toBeVisible();
    await filterPanel.getByRole('combobox').selectOption({ label: 'Contains' });
    await page.locator(SELECTORS.filterInput).fill('Manager');

    const mainGroupRows = page.locator(
      `${SELECTORS.mainViewport} .groupingRow`,
    );
    await expect(mainGroupRows).toHaveCount(1);
    await expect(mainGroupRows).toContainText(['South']);
    await expect(mainDataRows(page)).toHaveCount(1);

    await page.evaluate(() => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      grid.grouping = {
        ...(grid.grouping as Record<string, unknown>),
        expandedAll: true,
      };
    });

    await expectVisibleColumnValues(page, 1, ['Cara']);
    await expect(mainDataRows(page)).toHaveCount(2);
  });

  test('keeps matching groups collapsed when filtered source is replaced', async ({
    page,
  }) => {
    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      { prop: 'role', name: 'Role', filter: true },
    ]);

    await mountGrid(page, {
      columns,
      source: [
        { id: 1, name: 'Alice', role: 'Engineer', team: 'North' },
        { id: 2, name: 'Cara', role: 'Manager', team: 'South' },
      ],
      filter: {
        multiFilterItems: {
          role: [{ id: 0, type: 'eq', value: 'Manager', relation: 'and' }],
        },
      },
      grouping: {
        props: ['team'],
        expandedAll: false,
      },
      rowHeaders: true,
    });

    const mainGroupRows = page.locator(
      `${SELECTORS.mainViewport} .groupingRow`,
    );
    await expect(mainGroupRows).toHaveCount(1);
    await expect(mainGroupRows).toContainText(['South']);
    await expect(mainDataRows(page)).toHaveCount(1);

    await page.evaluate(() => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      grid.source = [
        { id: 3, name: 'Eve', role: 'Manager', team: 'West' },
        { id: 4, name: 'Finn', role: 'Designer', team: 'West' },
      ];
    });
    await page.waitForChanges();

    await expect(mainGroupRows).toHaveCount(1);
    await expect(mainGroupRows).toContainText(['West']);
    await expect(mainDataRows(page)).toHaveCount(1);

    await mainGroupRows.locator(SELECTORS.groupExpandButton).click();
    await expectVisibleColumnValues(page, 1, ['Eve']);
    await expect(mainDataRows(page)).toHaveCount(2);
  });

  test('keeps source slots and references stable through grouping, regrouping and clearing', async ({ page }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }, { prop: 'value' }]),
      source: [],
    });
    const result = await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      const shared = { name: 'A', value: 1, bucket: 'all' };
      grid.source = [shared, { name: 'B', value: 2, bucket: 'all' }, shared];
      const store = await grid.getSourceStore();
      const source = store.get('source');
      grid.grouping = { props: ['name'], expandedAll: true };
      const grouped = {
        sameSource: source === store.get('source'),
        sameModels: store.get('source')[0] === shared && store.get('source')[2] === shared,
        order: [...store.get('proxyItems')],
      };
      grid.grouping = { props: ['bucket'], expandedAll: true };
      const regrouped = {
        sameSource: source === store.get('source'),
        order: [...store.get('proxyItems')],
      };
      const row = store.get('items').indexOf(2);
      await grid.setDataAt({ row, col: 1, val: 9 });
      const edited = store.get('source').map(model => model.value);
      grid.grouping = { props: [] };
      return {
        grouped,
        regrouped,
        edited,
        cleared: store.get('source').map(model => model.value),
        hasSynthetic: !!store.get('syntheticRows'),
      };
    });
    expect(result.grouped).toEqual({ sameSource: true, sameModels: true, order: [-2, 0, 2, -3, 1] });
    expect(result.regrouped.sameSource).toBe(true);
    expect(result.regrouped.order.filter(id => id >= 0).sort()).toEqual([0, 1, 2]);
    expect(result.edited).toEqual([1, 2, 9]);
    expect(result.cleared).toEqual([1, 2, 9]);
    expect(result.hasSynthetic).toBe(false);
  });

  test('preserves collapsed groups on source replacement while new groups use the default', async ({ page }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'South' },
      ],
      grouping: { props: ['team'], expandedAll: true },
    });
    const groups = page.locator(`${SELECTORS.mainViewport} .groupingRow`);
    await groups.filter({ hasText: 'North' }).locator(SELECTORS.groupExpandButton).click();
    await expectVisibleColumnValues(page, 0, ['Ben']);

    await page.evaluate(() => {
      document.querySelector<HTMLRevoGridElement>('revo-grid')!.source = [
        { name: 'Alicia', team: 'North' },
        { name: 'Bobby', team: 'South' },
        { name: 'Cara', team: 'West' },
      ];
    });
    await page.waitForChanges();
    await expect(groups).toHaveCount(3);
    await expectVisibleColumnValues(page, 0, ['Bobby', 'Cara']);

    await groups.filter({ hasText: 'North' }).locator(SELECTORS.groupExpandButton).click();
    await expectVisibleColumnValues(page, 0, ['Alicia', 'Bobby', 'Cara']);
  });

  test('keeps filter trims mapped when grouping is cleared', async ({ page }) => {
    const source = [
      { id: 1, name: 'Alice', role: 'Engineer', city: 'Lisbon', team: 'North' },
      { id: 2, name: 'Ben', role: 'Designer', city: 'Porto', team: 'North' },
      { id: 3, name: 'Cara', role: 'Manager', city: 'Braga', team: 'South' },
      { id: 4, name: 'Dan', role: 'Analyst', city: 'Coimbra', team: 'South' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('clear-grouping-filter-role'),
      },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, {
      columns,
      source,
      filter: true,
      grouping: {
        props: ['team'],
        expandedAll: true,
      },
      rowHeaders: true,
    });

    await clickFilterButton(page, 'clear-grouping-filter-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await expect(filterPanel).toBeVisible();
    await filterPanel.getByRole('combobox').selectOption({ label: 'Contains' });
    await page.locator(SELECTORS.filterInput).fill('Manager');

    await expectVisibleColumnValues(page, 1, ['Cara']);

    await page.evaluate(() => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      grid.grouping = { props: [] };
    });
    await page.waitForChanges();

    await expect(
      page.locator(`${SELECTORS.mainViewport} .groupingRow`),
    ).toHaveCount(0);
    await expectVisibleColumnValues(page, 1, ['Cara']);
    await expect(mainDataRows(page)).toHaveCount(1);
  });

  test('recalculates filtered group rows against freshly updated source', async ({
    page,
  }) => {
    const source = [
      { id: 1, name: 'Alice', role: 'Engineer', city: 'Lisbon', team: 'North' },
      { id: 2, name: 'Ben', role: 'Designer', city: 'Porto', team: 'North' },
      { id: 3, name: 'Cara', role: 'Manager', city: 'Braga', team: 'South' },
      { id: 4, name: 'Dan', role: 'Analyst', city: 'Coimbra', team: 'South' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('source-update-filter-role'),
      },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, {
      columns,
      source,
      filter: true,
      grouping: {
        props: ['team'],
        expandedAll: true,
      },
      rowHeaders: true,
    });

    await clickFilterButton(page, 'source-update-filter-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await expect(filterPanel).toBeVisible();
    await filterPanel.getByRole('combobox').selectOption({ label: 'Contains' });
    await page.locator(SELECTORS.filterInput).fill('Manager');

    await expect(
      page.locator(`${SELECTORS.mainViewport} .groupingRow`),
    ).toContainText(['South']);
    await expectVisibleColumnValues(page, 1, ['Cara']);

    await filterPanel.getByRole('button', { name: 'ok' }).click();
    await expect(filterPanel).not.toBeVisible();

    await page.evaluate(() => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      grid.source = [
        { id: 5, name: 'Eve', role: 'Manager', city: 'Madrid', team: 'West' },
        { id: 6, name: 'Finn', role: 'Designer', city: 'Paris', team: 'East' },
      ];
    });
    await page.waitForChanges();

    await expect(
      page.locator(`${SELECTORS.mainViewport} .groupingRow`),
    ).toContainText(['West']);
    await expect(
      page.locator(`${SELECTORS.mainViewport} .groupingRow`),
    ).not.toContainText(['South']);
    await expectVisibleColumnValues(page, 1, ['Eve']);
    await expect(mainDataRows(page)).toHaveCount(2);
  });

  test('sorts grouped rows and restores source order when sorting is cleared', async ({
    page,
  }) => {
    const source = [
      {
        id: 1,
        name: 'Charlie',
        role: 'Engineer',
        city: 'Lisbon',
        team: 'North',
      },
      { id: 2, name: 'Alice', role: 'Designer', city: 'Porto', team: 'North' },
      { id: 3, name: 'Dan', role: 'Analyst', city: 'Coimbra', team: 'South' },
      { id: 4, name: 'Ben', role: 'Manager', city: 'Braga', team: 'South' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      {
        prop: 'name',
        name: 'Name',
        sortable: true,
        ...withHeaderTestId('group-sort-name'),
      },
      { prop: 'role', name: 'Role' },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, {
      columns,
      source,
      grouping: {
        props: ['team'],
        expandedAll: true,
      },
      rowHeaders: true,
    });

    await expectVisibleColumnValues(page, 1, [
      'Charlie',
      'Alice',
      'Dan',
      'Ben',
    ]);

    await page.getByTestId('group-sort-name').click();
    await expectVisibleColumnValues(page, 1, [
      'Alice',
      'Charlie',
      'Ben',
      'Dan',
    ]);
    await expect(
      page.locator(`${SELECTORS.mainViewport} .groupingRow`),
    ).toContainText(['North', 'South']);

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      grid.grouping = {
        ...(grid.grouping as Record<string, unknown>),
      };
    });
    await page.waitForChanges();
    await expectVisibleColumnValues(page, 1, [
      'Alice',
      'Charlie',
      'Ben',
      'Dan',
    ]);

    await page.getByTestId('group-sort-name').click();
    await expectVisibleColumnValues(page, 1, [
      'Dan',
      'Ben',
      'Charlie',
      'Alice',
    ]);
    await expect(
      page.locator(`${SELECTORS.mainViewport} .groupingRow`),
    ).toContainText(['South', 'North']);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
          if (!grid) throw new Error('Grid was not found');
          const store = await grid.getSourceStore();
          return store
            .get('source')
            .map((row: Record<string, unknown>) => row.name)
            .filter((name): name is string => typeof name === 'string');
        }),
      )
      .toEqual(['Charlie', 'Alice', 'Dan', 'Ben']);

    await page.getByTestId('group-sort-name').click();
    await expectVisibleColumnValues(page, 1, [
      'Charlie',
      'Alice',
      'Dan',
      'Ben',
    ]);
    await expect(
      page.locator(`${SELECTORS.mainViewport} .groupingRow`),
    ).toContainText(['North', 'South']);
  });

  test('restores source order after grouping is cleared during sorting', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([
        {
          prop: 'name',
          name: 'Name',
          sortable: true,
          ...withHeaderTestId('clear-grouping-sort-name'),
        },
      ]),
      source: [
        { name: 'Charlie', team: 'North' },
        { name: 'Alice', team: 'North' },
        { name: 'Dan', team: 'South' },
        { name: 'Ben', team: 'South' },
      ],
      grouping: { props: ['team'], expandedAll: true },
    });

    const header = page.getByTestId('clear-grouping-sort-name');
    await header.click();
    await expectVisibleColumnValues(page, 0, [
      'Alice',
      'Charlie',
      'Ben',
      'Dan',
    ]);

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      grid.grouping = { props: [] };
    });
    await page.waitForChanges();
    await expectVisibleColumnValues(page, 0, [
      'Alice',
      'Ben',
      'Charlie',
      'Dan',
    ]);

    await header.click();
    await header.click();
    await expectVisibleColumnValues(page, 0, [
      'Charlie',
      'Alice',
      'Dan',
      'Ben',
    ]);
  });

  test('preserves grouped multi-column sort priority when grouping is rebuilt', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([
        {
          prop: 'priority',
          name: 'Priority',
          sortable: true,
          ...withHeaderTestId('group-multi-sort-priority'),
        },
        {
          prop: 'name',
          name: 'Name',
          sortable: true,
          ...withHeaderTestId('group-multi-sort-name'),
        },
      ]),
      source: [
        { priority: 2, name: 'Charlie', team: 'North' },
        { priority: 1, name: 'Ben', team: 'North' },
        { priority: 1, name: 'Alice', team: 'North' },
        { priority: 2, name: 'Dan', team: 'South' },
        { priority: 1, name: 'Zoe', team: 'South' },
        { priority: 1, name: 'Aaron', team: 'South' },
      ],
      grouping: {
        props: ['team'],
        expandedAll: true,
      },
    });

    const priorityHeader = page.getByTestId('group-multi-sort-priority');
    const nameHeader = page.getByTestId('group-multi-sort-name');
    const groupRows = page.locator(`${SELECTORS.mainViewport} .groupingRow`);

    await expectVisibleColumnValues(page, 1, [
      'Charlie',
      'Ben',
      'Alice',
      'Dan',
      'Zoe',
      'Aaron',
    ]);

    await priorityHeader.click();
    await expectVisibleColumnValues(page, 1, [
      'Ben',
      'Alice',
      'Charlie',
      'Zoe',
      'Aaron',
      'Dan',
    ]);

    await nameHeader.click({ modifiers: ['Shift'] });
    await expectVisibleColumnValues(page, 1, [
      'Aaron',
      'Zoe',
      'Dan',
      'Alice',
      'Ben',
      'Charlie',
    ]);
    await expect(groupRows).toContainText(['South', 'North']);
    await expect(priorityHeader.locator('.sort-order-index')).toHaveText('1');
    await expect(nameHeader.locator('.sort-order-index')).toHaveText('2');

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      grid.grouping = {
        ...(grid.grouping as Record<string, unknown>),
      };
    });
    await page.waitForChanges();

    await expectVisibleColumnValues(page, 1, [
      'Aaron',
      'Zoe',
      'Dan',
      'Alice',
      'Ben',
      'Charlie',
    ]);
    await expect(groupRows).toContainText(['South', 'North']);
    await expect(priorityHeader.locator('.sort-order-index')).toHaveText('1');
    await expect(nameHeader.locator('.sort-order-index')).toHaveText('2');

    await priorityHeader.click();
    await priorityHeader.click();
    await expectVisibleColumnValues(page, 1, [
      'Charlie',
      'Ben',
      'Alice',
      'Dan',
      'Zoe',
      'Aaron',
    ]);
    await expect(groupRows).toContainText(['North', 'South']);
  });

  test('sorts nested groups and restores their original hierarchy order', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([
        {
          prop: 'name',
          name: 'Name',
          sortable: true,
          ...withHeaderTestId('nested-group-sort-name'),
        },
      ]),
      source: [
        { name: 'Zoe', region: 'Europe', team: 'North' },
        { name: 'Mia', region: 'Europe', team: 'North' },
        { name: 'Yuri', region: 'Europe', team: 'South' },
        { name: 'Amy', region: 'Asia', team: 'East' },
        { name: 'Ben', region: 'Asia', team: 'West' },
      ],
      grouping: {
        props: ['region', 'team'],
        expandedAll: true,
      },
    });

    const groupRows = page.locator(`${SELECTORS.mainViewport} .groupingRow`);
    await expectVisibleColumnValues(page, 0, [
      'Zoe',
      'Mia',
      'Yuri',
      'Amy',
      'Ben',
    ]);
    await expect(groupRows).toContainText([
      'Europe',
      'North',
      'South',
      'Asia',
      'East',
      'West',
    ]);

    await groupRows
      .filter({ hasText: 'North' })
      .locator(SELECTORS.groupExpandButton)
      .click();
    await expectVisibleColumnValues(page, 0, ['Yuri', 'Amy', 'Ben']);

    await page.getByTestId('nested-group-sort-name').click();
    await expectVisibleColumnValues(page, 0, ['Amy', 'Ben', 'Yuri']);
    await expect(groupRows).toContainText([
      'Asia',
      'East',
      'West',
      'Europe',
      'North',
      'South',
    ]);

    await groupRows
      .filter({ hasText: 'North' })
      .locator(SELECTORS.groupExpandButton)
      .click();
    await expectVisibleColumnValues(page, 0, [
      'Amy',
      'Ben',
      'Mia',
      'Zoe',
      'Yuri',
    ]);

    await page.getByTestId('nested-group-sort-name').click();
    await expectVisibleColumnValues(page, 0, [
      'Zoe',
      'Mia',
      'Yuri',
      'Ben',
      'Amy',
    ]);
    await expect(groupRows).toContainText([
      'Europe',
      'North',
      'South',
      'Asia',
      'West',
      'East',
    ]);

    await page.getByTestId('nested-group-sort-name').click();
    await expectVisibleColumnValues(page, 0, [
      'Zoe',
      'Mia',
      'Yuri',
      'Amy',
      'Ben',
    ]);
    await expect(groupRows).toContainText([
      'Europe',
      'North',
      'South',
      'Asia',
      'East',
      'West',
    ]);
  });

  test('sorts replacement grouped source and clears to its original grouped order', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([
        {
          prop: 'name',
          name: 'Name',
          sortable: true,
          ...withHeaderTestId('replacement-group-sort-name'),
        },
      ]),
      source: [
        { name: 'Charlie', team: 'North' },
        { name: 'Alice', team: 'North' },
      ],
      grouping: {
        props: ['team'],
        expandedAll: true,
      },
    });

    await page.getByTestId('replacement-group-sort-name').click();
    await expectVisibleColumnValues(page, 0, ['Alice', 'Charlie']);

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      grid.source = [
        { name: 'Zoe', team: 'West' },
        { name: 'Adam', team: 'East' },
        { name: 'Mike', team: 'West' },
      ];
    });
    await page.waitForChanges();

    await expectVisibleColumnValues(page, 0, ['Adam', 'Mike', 'Zoe']);
    await expect(
      page.locator(`${SELECTORS.mainViewport} .groupingRow`),
    ).toContainText(['East', 'West']);

    await page.getByTestId('replacement-group-sort-name').click();
    await expectVisibleColumnValues(page, 0, ['Zoe', 'Mike', 'Adam']);

    await page.getByTestId('replacement-group-sort-name').click();
    await expectVisibleColumnValues(page, 0, ['Zoe', 'Mike', 'Adam']);
    await expect(
      page.locator(`${SELECTORS.mainViewport} .groupingRow`),
    ).toContainText(['West', 'East']);
  });

  test('does not reopen collapsed groups when sorting', async ({ page }) => {
    const source = [
      {
        id: 1,
        name: 'Charlie',
        role: 'Engineer',
        city: 'Lisbon',
        team: 'North',
      },
      { id: 2, name: 'Alice', role: 'Designer', city: 'Porto', team: 'North' },
      { id: 3, name: 'Dan', role: 'Analyst', city: 'Coimbra', team: 'South' },
      { id: 4, name: 'Ben', role: 'Manager', city: 'Braga', team: 'South' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      {
        prop: 'name',
        name: 'Name',
        sortable: true,
        ...withHeaderTestId('group-sort-preserve-collapse-name'),
      },
      { prop: 'role', name: 'Role' },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, {
      columns,
      source,
      grouping: {
        props: ['team'],
        expandedAll: true,
      },
      rowHeaders: true,
    });

    const mainGroupRows = page.locator(
      `${SELECTORS.mainViewport} .groupingRow`,
    );
    await mainGroupRows
      .filter({ hasText: 'North' })
      .locator(SELECTORS.groupExpandButton)
      .click();

    await expectVisibleColumnValues(page, 1, ['Dan', 'Ben']);

    await page.getByTestId('group-sort-preserve-collapse-name').click();

    await expect(
      page.locator(`${SELECTORS.mainViewport} .groupingRow`),
    ).toContainText(['North', 'South']);
    await expect(mainGroupRows).toHaveCount(2);
    await expectVisibleColumnValues(page, 1, ['Ben', 'Dan']);

    await mainGroupRows
      .filter({ hasText: 'North' })
      .locator(SELECTORS.groupExpandButton)
      .click();
    await expectVisibleColumnValues(page, 1, [
      'Alice',
      'Charlie',
      'Ben',
      'Dan',
    ]);
  });

  test('allows row reordering inside a group and blocks dragging across groups', async ({
    page,
  }) => {
    const source = [
      { id: 1, name: 'Alice', role: 'Engineer', city: 'Lisbon', team: 'North' },
      { id: 2, name: 'Ben', role: 'Designer', city: 'Porto', team: 'North' },
      { id: 3, name: 'Cara', role: 'Manager', city: 'Braga', team: 'South' },
      { id: 4, name: 'Dan', role: 'Analyst', city: 'Coimbra', team: 'South' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name', rowDrag: true },
      { prop: 'role', name: 'Role' },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, {
      columns,
      source,
      grouping: {
        props: ['team'],
        expandedAll: true,
      },
      rowHeaders: true,
    });

    await expectVisibleColumnValues(page, 1, ['Alice', 'Ben', 'Cara', 'Dan']);

    const benDragHandle = mainDataRows(page)
      .nth(2)
      .locator('[data-rgCol="1"] .revo-draggable');
    const aliceRow = mainDataRows(page).nth(1);
    const benHandleBox = await benDragHandle.boundingBox();
    const aliceRowBox = await aliceRow.boundingBox();

    expect(benHandleBox).not.toBeNull();
    expect(aliceRowBox).not.toBeNull();

    await page.mouse.move(
      benHandleBox!.x + benHandleBox!.width / 2,
      benHandleBox!.y + benHandleBox!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      aliceRowBox!.x + aliceRowBox!.width / 2,
      aliceRowBox!.y - 20,
      { steps: 12 },
    );
    await page.mouse.up();

    await expectVisibleColumnValues(page, 1, ['Ben', 'Alice', 'Cara', 'Dan']);

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid was not found');
      grid.grouping = {
        ...(grid.grouping as Record<string, unknown>),
      };
    });
    await page.waitForChanges();
    await expectVisibleColumnValues(page, 1, ['Ben', 'Alice', 'Cara', 'Dan']);

    const aliceDragHandle = mainDataRows(page)
      .nth(2)
      .locator('[data-rgCol="1"] .revo-draggable');
    const caraRow = mainDataRows(page).nth(4);
    const aliceHandleBox = await aliceDragHandle.boundingBox();
    const caraRowBox = await caraRow.boundingBox();

    expect(aliceHandleBox).not.toBeNull();
    expect(caraRowBox).not.toBeNull();

    await page.mouse.move(
      aliceHandleBox!.x + aliceHandleBox!.width / 2,
      aliceHandleBox!.y + aliceHandleBox!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      caraRowBox!.x + caraRowBox!.width / 2,
      caraRowBox!.y + caraRowBox!.height + 20,
      { steps: 12 },
    );
    await page.mouse.up();

    await expect
      .poll(() => visibleColumnValues(page, 1))
      .toEqual(['Ben', 'Alice', 'Cara', 'Dan']);
  });

  test('blocks dropping a row onto the next group header', async ({ page }) => {
    await mountGrid(page, {
      columns: buildColumns([
        { prop: 'name', name: 'Name', rowDrag: true },
        { prop: 'role', name: 'Role' },
      ]),
      source: [
        { name: 'Alice', role: 'Engineer', team: 'North' },
        { name: 'Ben', role: 'Designer', team: 'North' },
        { name: 'Cara', role: 'Manager', team: 'South' },
      ],
      grouping: { props: ['team'], expandedAll: true },
    });

    const rows = mainDataRows(page);
    const initialRows = [/North/, /Alice/, /Ben/, /South/, /Cara/];
    await expect(rows).toHaveText(initialRows);

    await page.evaluate(() => {
      document
        .querySelector('revo-grid')!
        .addEventListener('rowdragendinit', () => {
          document.body.dataset.rowDragEnded = 'true';
        });
    });

    const handleBox = await rows
      .nth(1)
      .locator('[data-rgCol="0"] .revo-draggable')
      .boundingBox();
    const southHeaderBox = await rows.nth(3).boundingBox();
    expect(handleBox).not.toBeNull();
    expect(southHeaderBox).not.toBeNull();

    await page.mouse.move(
      handleBox!.x + handleBox!.width / 2,
      handleBox!.y + handleBox!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      southHeaderBox!.x + southHeaderBox!.width / 2,
      southHeaderBox!.y + southHeaderBox!.height / 2,
      { steps: 12 },
    );
    await page.mouse.up();

    await expect(page.locator('body')).toHaveAttribute(
      'data-row-drag-ended',
      'true',
    );
    await page.waitForChanges();
    await expect(rows).toHaveText(initialRows);
  });
});
