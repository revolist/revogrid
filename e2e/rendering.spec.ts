import { expect } from '@playwright/test';
import { test, type E2EPage } from '@stencil/playwright';
import {
  SELECTORS,
  buildColumns,
  dataCell,
  dispatchClipboardEvent,
  pinnedTopCell,
  pinnedBottomCell,
  mainDataRows,
  mountGrid,
  scrollToCell,
  withHeaderTestId,
  type SampleRow,
} from './helpers';

test.describe('rendering', () => {
  test('renders grid with expected dimensions', async ({ page }) => {
    const source: SampleRow[] = [
      { id: 101, name: 'Alice', role: 'Engineer', city: 'Lisbon' },
      { id: 102, name: 'Ben', role: 'Designer', city: 'Porto' },
      { id: 103, name: 'Cara', role: 'Manager', city: 'Braga' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID', ...withHeaderTestId('header-id') },
      { prop: 'name', name: 'Name', ...withHeaderTestId('header-name') },
      { prop: 'role', name: 'Role', ...withHeaderTestId('header-role') },
      { prop: 'city', name: 'City', ...withHeaderTestId('header-city') },
    ]);

    await mountGrid(page, { columns, source });

    await expect(page.locator(SELECTORS.grid)).toBeVisible();
    await expect(page.locator(SELECTORS.actualHeaderCells)).toHaveCount(
      columns.length,
    );
    await expect(mainDataRows(page)).toHaveCount(source.length);
  });

  test('keeps unchanged header cells stable when columns are replaced', async ({
    page,
  }) => {
    const source: SampleRow[] = [
      { id: 101, name: 'Alice', role: 'Engineer', city: 'Lisbon' },
      { id: 102, name: 'Ben', role: 'Designer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID', ...withHeaderTestId('header-id') },
      { prop: 'name', name: 'Name', ...withHeaderTestId('header-name') },
      { prop: 'role', name: 'Role', ...withHeaderTestId('header-role') },
    ]);

    await mountGrid(page, { columns, source });

    await expect(page.locator(SELECTORS.actualHeaderCells)).toHaveCount(3);
    await page.evaluate((headerSelector: string) => {
      const headers = Array.from(document.querySelectorAll(headerSelector));
      const nameHeader = headers.find(
        (header) => header.textContent?.trim() === 'Name',
      );
      const roleHeader = headers.find(
        (header) => header.textContent?.trim() === 'Role',
      );
      if (!nameHeader || !roleHeader) {
        throw new Error('Expected initial headers to be rendered');
      }
      (window as any).__stableHeaders = { nameHeader, roleHeader };
    }, SELECTORS.actualHeaderCells);

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      const helpers = (globalThis as any).__revoGridE2EHelpers;
      if (!grid || !helpers) {
        throw new Error('Grid or E2E helpers were not found');
      }
      grid.columns = [
        {
          prop: 'name',
          name: 'Name',
          columnProperties: helpers.toColumnProperties('header-name'),
        },
        {
          prop: 'role',
          name: 'Role',
          columnProperties: helpers.toColumnProperties('header-role'),
        },
        {
          prop: 'city',
          name: 'City',
          columnProperties: helpers.toColumnProperties('header-city'),
        },
      ];
    });
    await page.waitForChanges();

    await expect(page.locator(SELECTORS.actualHeaderCells)).toHaveCount(3);
    await expect(page.locator(SELECTORS.actualHeaderCells)).toContainText([
      'Name',
      'Role',
      'City',
    ]);
    await expect
      .poll(() => page.locator(SELECTORS.actualHeaderCells).allTextContents())
      .toEqual(['Name', 'Role', 'City']);
    await expect(
      page.evaluate((headerSelector: string) => {
        const stable = (window as any).__stableHeaders;
        const headers = Array.from(document.querySelectorAll(headerSelector));
        const nameHeader = headers.find(
          (header) => header.textContent?.trim() === 'Name',
        );
        const roleHeader = headers.find(
          (header) => header.textContent?.trim() === 'Role',
        );
        return {
          namePreserved: stable.nameHeader === nameHeader,
          rolePreserved: stable.roleHeader === roleHeader,
        };
      }, SELECTORS.actualHeaderCells),
    ).resolves.toEqual({ namePreserved: true, rolePreserved: true });
  });

  test('keeps duplicate-prop header cells distinct when columns are replaced', async ({
    page,
  }) => {
    const source = [
      { name: 'Alice', role: 'Engineer' },
      { name: 'Ben', role: 'Designer' },
    ];

    const columns = buildColumns([
      { prop: 'name', name: 'First Name', ...withHeaderTestId('first-name') },
      { prop: 'name', name: 'Second Name', ...withHeaderTestId('second-name') },
      { prop: 'role', name: 'Role', ...withHeaderTestId('role') },
    ]);

    await mountGrid(page, { columns, source });

    await expect(page.locator(SELECTORS.actualHeaderCells)).toHaveCount(3);
    await expect(page.locator(SELECTORS.actualHeaderCells)).toContainText([
      'First Name',
      'Second Name',
      'Role',
    ]);

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      const helpers = (globalThis as any).__revoGridE2EHelpers;
      if (!grid || !helpers) {
        throw new Error('Grid or E2E helpers were not found');
      }
      grid.columns = [
        {
          prop: 'name',
          name: 'Second Name Updated',
          columnProperties: helpers.toColumnProperties('second-name-updated'),
        },
        {
          prop: 'name',
          name: 'First Name Updated',
          columnProperties: helpers.toColumnProperties('first-name-updated'),
        },
        {
          prop: 'role',
          name: 'Role',
          columnProperties: helpers.toColumnProperties('role'),
        },
      ];
    });
    await page.waitForChanges();

    await expect(page.locator(SELECTORS.actualHeaderCells)).toContainText([
      'Second Name Updated',
      'First Name Updated',
      'Role',
    ]);
    await expect(page.getByTestId('second-name-updated')).toHaveText(
      /Second Name Updated/,
    );
    await expect(page.getByTestId('first-name-updated')).toHaveText(
      /First Name Updated/,
    );
  });
});

async function mountScrollGrid(page: E2EPage) {
  await mountGrid(page, {
    columns: [{ prop: 'id' }, { prop: 'name' }],
    source: Array.from({ length: 100 }, (_, id) => ({ id, name: 'row ' + id })),
    rowSize: 30,
    height: 300,
    width: 500,
  });
}

async function checkScrollReuse(page: E2EPage) {
  const viewport = page
    .locator('revogr-viewport-scroll.rgCol .vertical-inner')
    .first();
  for (const top of [90, 0]) {
    const { rendered, entering } = await viewport.evaluate(async (el, top) => {
      const rows = () =>
        Array.from(el.querySelectorAll('.rgRow'), (row) =>
          Number(row.getAttribute('data-rgrow')),
        );
      const previous = rows();
      const rendered: number[] = [];
      const data = el.querySelector('revogr-data[type="rgRow"]')!;
      const record = (event: Event) =>
        rendered.push((event as CustomEvent).detail.model.rowIndex);
      data.addEventListener('beforecellrender', record);
      await new Promise<void>((resolve) => {
        data.addEventListener('afterrender', () => resolve(), { once: true });
        el.scrollTop = top;
      });
      data.removeEventListener('beforecellrender', record);
      return {
        rendered,
        entering: rows().filter((id) => !previous.includes(id)),
      };
    }, top);
    expect(entering.length).toBeGreaterThan(0);
    expect(rendered).toEqual(entering.flatMap((id) => [id, id]));
  }
  return viewport;
}

test('vertical scrolling reuses rows after sorting completes', async ({
  page,
}) => {
  await mountScrollGrid(page);
  await page.evaluate(() =>
    document
      .querySelector('revo-grid')!
      .updateColumnSorting({ prop: 'id' }, 'desc', false),
  );
  await expect(dataCell(page, 0, 0)).toHaveText('99');
  await checkScrollReuse(page);
});

test('vertical scrolling renders cells only for entering rows', async ({
  page,
}) => {
  await mountScrollGrid(page);
  const viewport = await checkScrollReuse(page);
  await page.evaluate(async () => {
    const grid = document.querySelector('revo-grid')!;
    const data = grid.querySelector(
      'revogr-data[type="rgRow"][col-type="rgCol"]',
    )!;
    // A refresh can arrive in the same render as a viewport rotation.
    data.addEventListener(
      'beforedatarender',
      () => {
        grid.source[4].name = 'updated';
        void grid.refresh();
      },
      { once: true },
    );
    data.closest('.vertical-inner')!.scrollTop = 90;
  });
  await expect(viewport.locator('[data-rgrow="4"][data-rgcol="1"]')).toHaveText(
    'updated',
  );
});

test('vertical scrolling reuses rows after an application render job settles', async ({
  page,
}) => {
  await mountScrollGrid(page);
  await page.evaluate(async () => {
    const grid = document.querySelector('revo-grid')!;
    const data = grid.querySelector(
      'revogr-data[type="rgRow"][col-type="rgCol"]',
    )!;
    const rendered = new Promise<void>((resolve) => {
      data.addEventListener('afterrender', () => resolve(), { once: true });
    });
    grid.jobsBeforeRender = [Promise.resolve()];
    await rendered;
  });
  await checkScrollReuse(page);
});

test('vertical scrolling refreshes retained cells when the viewport widens', async ({
  page,
}) => {
  await mountScrollGrid(page);
  await page.evaluate(() => {
    const grid = document.querySelector('revo-grid')!;
    grid.columns = [
      {
        prop: 'id',
        cellTemplate: (_, { providers }) =>
          providers.viewport.get('clientSize') > 550 ? 'wide' : 'narrow',
      },
    ];
  });
  const retained = dataCell(page, 4, 0);
  await expect(retained).toHaveText('narrow');
  await retained.evaluate((cell) => {
    const grid = cell.closest('revo-grid')!;
    const viewport = cell.closest('revogr-viewport-scroll')!;
    grid.addEventListener(
      'viewportscroll',
      () => {
        // Growing the viewport can keep the existing column window.
        viewport.dispatchEvent(
          new CustomEvent('resizeviewport', {
            bubbles: true,
            detail: { dimension: 'rgCol', size: 600 },
          }),
        );
      },
      { once: true },
    );
    cell.closest('.vertical-inner')!.scrollTop = 90;
  });
  await expect(dataCell(page, 0, 0)).toHaveCount(0);
  await expect(retained).toHaveText('wide');
});

test('vertical scrolling refreshes retained cells when an offscreen row size changes', async ({
  page,
}) => {
  await mountScrollGrid(page);
  await page.evaluate(() => {
    const grid = document.querySelector('revo-grid')!;
    grid.columns = [
      {
        prop: 'id',
        cellTemplate: (_, { providers }) =>
          String(
            providers.dimension.get('sizes')[80] ??
              providers.dimension.get('originItemSize'),
          ),
      },
    ];
  });
  const retained = dataCell(page, 4, 0);
  await expect(retained).toHaveText('30');
  await retained.evaluate((cell) => {
    const grid = cell.closest('revo-grid')!;
    const dimension = cell.closest('revogr-data')!.dimensionRow;
    grid.addEventListener(
      'viewportscroll',
      () => {
        dimension.set('sizes', { 80: 60 });
      },
      { once: true },
    );
    cell.closest('.vertical-inner')!.scrollTop = 90;
  });
  await expect(dataCell(page, 0, 0)).toHaveCount(0);
  await expect(retained).toHaveText('60');
});

test('vertical scrolling refreshes retained cells when column groups change', async ({
  page,
}) => {
  await mountScrollGrid(page);
  await page.evaluate(() => {
    const grid = document.querySelector('revo-grid')!;
    grid.columns = [
      {
        prop: 'id',
        cellTemplate: (_, { providers }) =>
          providers.columns.get('groups')[0]?.[0]?.name ?? 'ungrouped',
      },
    ];
  });
  const retained = dataCell(page, 4, 0);
  await expect(retained).toHaveText('ungrouped');
  await retained.evaluate(async (cell) => {
    const grid = cell.closest('revo-grid')!;
    const store = await grid.getColumnStore();
    grid.addEventListener(
      'viewportscroll',
      () => {
        store.set('groups', {
          0: [{ name: 'Identity', children: [{ prop: 'id' }], indexes: [0] }],
        });
      },
      { once: true },
    );
    cell.closest('.vertical-inner')!.scrollTop = 90;
  });
  await expect(dataCell(page, 0, 0)).toHaveCount(0);
  await expect(retained).toHaveText('Identity');
});

for (const trigger of ['viewportscroll', 'beforedatarender'] as const) {
  test(`vertical scrolling respects a forced source update during ${trigger}`, async ({
    page,
  }) => {
    await mountScrollGrid(page);
    const retained = dataCell(page, 4, 1);
    await expect(retained).toHaveText('row 4');
    await retained.evaluate(async (cell, event) => {
      const grid = cell.closest('revo-grid')!;
      const store = await grid.getSourceStore();
      const target =
        event === 'viewportscroll' ? grid : cell.closest('revogr-data')!;
      target.addEventListener(
        event,
        () => {
          store.get('source')[4].name = 'updated';
          store.forceUpdate('source');
        },
        { once: true },
      );
      cell.closest('.vertical-inner')!.scrollTop = 90;
    }, trigger);
    await expect(dataCell(page, 0, 0)).toHaveCount(0);
    await expect(retained).toHaveText('updated');
  });
}

for (const rowType of ['rowPinStart', 'rowPinEnd'] as const) {
  for (const edit of ['setDataAt', 'editor', 'paste'] as const) {
    test(`vertical scrolling updates retained cells after a ${rowType} edit via ${edit}`, async ({
      page,
    }) => {
      await mountGrid(page, {
        accessible: false,
        columns: [{ prop: 'id' }, { prop: 'name' }],
        source: Array.from({ length: 100 }, (_, id) => ({ id })),
        pinnedTopSource: [{ id: 1 }],
        pinnedBottomSource: [{ id: 1 }],
        rowSize: 30,
        height: 300,
        width: 500,
      });
      await page.evaluate((type) => {
        const grid = document.querySelector('revo-grid')!;
        const pinned =
          type === 'rowPinStart'
            ? grid.pinnedTopSource
            : grid.pinnedBottomSource;
        grid.columns = [
          { prop: 'id' },
          { prop: 'name', cellTemplate: () => 'PIN ' + pinned[0].id },
        ];
      }, rowType);
      const retained = dataCell(page, 4, 1);
      await expect(retained).toHaveText('PIN 1');
      const pinned =
        rowType === 'rowPinStart'
          ? pinnedTopCell(page, 0, 0)
          : pinnedBottomCell(page, 0, 0);
      if (edit === 'editor') {
        await page.evaluate(
          (type) =>
            document.querySelector('revo-grid')!.setCellEdit(0, 'id', type),
          rowType,
        );
        const input = page.locator(SELECTORS.editInput);
        await input.fill('123');
        await input.press('Tab');
      } else if (edit === 'paste') {
        await pinned.click();
        await page.waitForChanges();
        await dispatchClipboardEvent(page, 'paste', '123');
      } else {
        await page.evaluate(
          (type) =>
            document.querySelector('revo-grid')!.setDataAt({
              rowType: type,
              row: 0,
              col: 0,
              val: 123,
            }),
          rowType,
        );
      }
      await expect(pinned).toHaveText('123');
      await retained.evaluate((el) => {
        el.closest('.vertical-inner')!.scrollTop = 90;
      });
      await expect(dataCell(page, 0, 0)).toHaveCount(0);
      await expect(retained).toHaveText('PIN 123');
    });
  }
}

test('vertical scrolling moves a spanning cell to the first rendered row', async ({
  page,
}) => {
  await mountScrollGrid(page);
  await page.evaluate(async () => {
    const grid = document.querySelector('revo-grid')!;
    const data = grid.querySelector(
      'revogr-data[type="rgRow"][col-type="rgCol"]',
    ) as HTMLRevogrDataElement;
    // A vertical merge hides covered cells and moves its origin to the
    // window boundary while the original row is outside the viewport.
    data.addEventListener('beforecellrender', (event) => {
      const { row, column } = event.detail;
      if (column.itemIndex !== 0 || row.itemIndex >= 8) {
        return;
      }
      const viewport = data.viewportRow;
      if (row !== viewport.get('items')[viewport.get('start')]) {
        event.preventDefault();
        return;
      }
      event.detail.row = { ...row, size: 8 * row.size };
      event.detail.model.model = grid.source[0];
    });
    await grid.refresh();
  });
  await expect(dataCell(page, 2, 0)).toHaveCount(0);
  await scrollToCell(page, 0, 90);
  await expect(dataCell(page, 0, 0)).toHaveCount(0);
  await expect(dataCell(page, 2, 0)).toHaveText('0');
  await scrollToCell(page, 0, 0);
  await expect(dataCell(page, 0, 0)).toHaveText('0');
  await expect(dataCell(page, 2, 0)).toHaveCount(0);
});
