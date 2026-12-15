import { expect } from '@playwright/test';
import { test, type E2EPage } from '@stencil/playwright';
import {
  callGridMethod,
  dataCell,
  dispatchClipboardEvent,
  editCellValue,
  getCutText,
  getCutClipboardResult,
  getFocused,
  getSelectedRange,
  getVisibleSource,
  mountGrid,
  SELECTORS,
  setCellEdit,
  setCellsFocus,
} from './helpers';

type Row = { id: number; name: string; note: string };

const rows: Row[] = [
  { id: 1, name: 'Zed', note: 'one' },
  { id: 2, name: 'Amy', note: 'two' },
  { id: 3, name: 'Ben', note: 'three' },
];

async function mountEditableRows(page: E2EPage) {
  await mountGrid(page, {
    columns: [{ prop: 'name', sortable: true }, { prop: 'note' }],
    source: rows,
    range: true,
  });
}

function readRows(page: E2EPage) {
  return callGridMethod<Row[]>(page, 'getSource');
}

test.describe('data integrity', () => {
  test('drops a pending edit when the application replaces its row without cancelling beforeedit', async ({
    page,
  }) => {
    await mountEditableRows(page);
    const replacement = [{ id: 4, name: 'New', note: 'new' }, ...rows.slice(1)];
    const grid = page.locator(SELECTORS.grid);
    const applied = await grid.evaluateHandle((node, source) => {
      const element = node as HTMLRevoGridElement;
      const events: string[] = [];
      element.addEventListener('afteredit', () => events.push('afteredit'));
      element.addEventListener(
        'beforeedit',
        () => {
          element.source = source;
        },
        { once: true },
      );
      return events;
    }, replacement);

    await editCellValue(page, 0, 'name', 'Stale');
    await expect(dataCell(page, 0, 0)).toHaveText('New');
    expect(await readRows(page)).toEqual(replacement);
    expect(await applied.jsonValue()).toEqual([]);

    await editCellValue(page, 0, 'name', 'Fresh');
    await expect(dataCell(page, 0, 0)).toHaveText('Fresh');
    expect(await applied.jsonValue()).toEqual(['afteredit']);
  });

  test('applies the value supplied by beforeedit when the same record remains at the target', async ({
    page,
  }) => {
    await mountEditableRows(page);
    await page.locator(SELECTORS.grid).evaluate((node) => {
      const element = node as HTMLRevoGridElement;
      element.addEventListener(
        'beforeedit',
        (event) => {
          const { detail } = event;
          detail.val = detail.val.trim().toUpperCase();
          element.source = [...element.source];
        },
        { once: true },
      );
    });

    await editCellValue(page, 0, 'name', '  normalized  ');
    await expect(dataCell(page, 0, 0)).toHaveText('NORMALIZED');
    expect(await readRows(page)).toEqual([
      { ...rows[0], name: 'NORMALIZED' },
      ...rows.slice(1),
    ]);
  });

  test('keeps a commit from mutating a different record after sorting in beforeedit', async ({
    page,
  }) => {
    await mountEditableRows(page);
    const grid = page.locator(SELECTORS.grid);
    await grid.evaluate((node) => {
      const element = node as HTMLRevoGridElement;
      element.addEventListener(
        'beforeedit',
        () => void element.updateColumnSorting({ prop: 'name' }, 'asc', false),
        { once: true },
      );
    });

    await editCellValue(page, 0, 'note', 'Changes Zed only');
    await expect
      .poll(async () =>
        (await getVisibleSource<Row>(page)).map((row) => row.id),
      )
      .toEqual([2, 3, 1]);
    expect(await readRows(page)).toEqual([
      { ...rows[0], note: 'Changes Zed only' },
      ...rows.slice(1),
    ]);
  });

  test('drops a pending edit when trimming remaps its row during beforeedit', async ({
    page,
  }) => {
    await mountEditableRows(page);
    const applied = await page.locator(SELECTORS.grid).evaluateHandle(
      (element: HTMLRevoGridElement) => {
        const events: string[] = [];
        element.addEventListener('afteredit', () => events.push('afteredit'));
        element.addEventListener(
          'beforeedit',
          () => void element.addTrimmed({ 0: true }),
          { once: true },
        );
        return events;
      },
    );

    await editCellValue(page, 0, 'note', 'Stale note');
    await expect(dataCell(page, 0, 0)).toHaveText('Amy');
    expect((await getVisibleSource<Row>(page)).map((row) => row.id)).toEqual([
      2, 3,
    ]);
    expect(await readRows(page)).toEqual(rows);
    expect(await applied.jsonValue()).toEqual([]);

    await editCellValue(page, 0, 'note', 'Fresh note');
    await expect(dataCell(page, 0, 1)).toHaveText('Fresh note');
    expect(await readRows(page)).toEqual([
      rows[0],
      { ...rows[1], note: 'Fresh note' },
      rows[2],
    ]);
    expect(await applied.jsonValue()).toEqual(['afteredit']);
  });

  test('never saves an existing draft to the record that replaces its row after sorting', async ({
    page,
  }) => {
    await mountEditableRows(page);
    await setCellEdit(page, 0, 'note');
    const input = page.locator(SELECTORS.editInput);
    await expect(input).toHaveValue('one');
    await input.fill('draft');

    await callGridMethod(
      page,
      'updateColumnSorting',
      { prop: 'name' },
      'asc',
      false,
    );
    await expect(dataCell(page, 0, 0)).toHaveText('Amy');
    // Both preserving the original record and closing the invalidated editor
    // are safe outcomes. In either case Enter cannot write to Amy or Ben.
    await page.keyboard.press('Enter');
    await page.waitForChanges();
    const actual = await readRows(page);
    expect(actual.slice(1)).toEqual(rows.slice(1));
    expect(actual[0]).toMatchObject({ id: 1, name: 'Zed' });
    expect(['one', 'draft']).toContain(actual[0].note);
  });

  test('commits to the original property when columns are reordered and pinned in beforeedit', async ({
    page,
  }) => {
    await mountEditableRows(page);
    const grid = page.locator(SELECTORS.grid);
    await grid.evaluate((node) => {
      const element = node as HTMLRevoGridElement;
      element.addEventListener(
        'beforeedit',
        () => {
          element.columns = [
            { prop: 'note' },
            { prop: 'name', pin: 'colPinEnd' },
          ];
        },
        { once: true },
      );
    });

    await editCellValue(page, 0, 'name', 'Renamed');
    await expect(page.locator(SELECTORS.pinnedEndViewport)).toContainText(
      'Renamed',
    );
    expect(await readRows(page)).toEqual([
      { ...rows[0], name: 'Renamed' },
      ...rows.slice(1),
    ]);
  });

  test('commits successive Enter and Tab edits by record and property while application updates source', async ({
    page,
  }) => {
    await mountEditableRows(page);
    const edits = await page.locator(SELECTORS.grid).evaluateHandle((node) => {
      const element = node as HTMLRevoGridElement;
      const events: Array<{ id: number; prop: string; value: string }> = [];
      element.addEventListener('afteredit', (event) => {
        const { detail } = event;
        if (!('model' in detail)) {
          throw new Error('Expected a cell edit');
        }
        events.push({
          id: detail.model.id,
          prop: String(detail.prop),
          value: detail.val,
        });
        element.source = element.source.map((row) =>
          row.id === detail.model.id && detail.prop === 'name'
            ? { ...row, note: `saved-${row.id}` }
            : row,
        );
      });
      return events;
    });

    const input = page.locator(SELECTORS.editInput);
    await setCellEdit(page, 0, 'name');
    await input.fill('First');
    await input.press('Enter');
    await expect
      .poll(() => getFocused(page))
      .toMatchObject({ cell: { x: 0, y: 1 } });

    await page.keyboard.press('Enter');
    await expect(input).toHaveValue('Amy');
    await input.fill('Second');
    await input.press('Tab');
    await expect
      .poll(() => getFocused(page))
      .toMatchObject({ cell: { x: 1, y: 1 } });

    await page.keyboard.press('Enter');
    await expect(input).toHaveValue('saved-2');
    await input.fill('Third');
    await input.press('Enter');

    await expect
      .poll(() => edits.jsonValue())
      .toEqual([
        { id: 1, prop: 'name', value: 'First' },
        { id: 2, prop: 'name', value: 'Second' },
        { id: 2, prop: 'note', value: 'Third' },
      ]);
    await expect
      .poll(() => readRows(page))
      .toEqual([
        { id: 1, name: 'First', note: 'saved-1' },
        { id: 2, name: 'Second', note: 'Third' },
        rows[2],
      ]);
  });

  test('pastes only into visible writable cells of a sorted, filtered, grouped source', async ({
    page,
  }) => {
    const source = [
      {
        id: 1,
        team: 'North',
        status: 'active',
        rank: 1,
        value: 'A',
        locked: 'a',
      },
      {
        id: 2,
        team: 'South',
        status: 'active',
        rank: 3,
        value: 'B',
        locked: 'b',
      },
      {
        id: 3,
        team: 'South',
        status: 'hidden',
        rank: 1,
        value: 'C',
        locked: 'c',
      },
      {
        id: 4,
        team: 'South',
        status: 'active',
        rank: 2,
        value: 'D',
        locked: 'd',
      },
    ];
    await mountGrid(page, {
      columns: [
        { prop: 'rank', sortable: true },
        { prop: 'status', filter: true },
        { prop: 'value' },
        { prop: 'locked', readonly: true },
      ],
      source,
      range: true,
      filter: {
        multiFilterItems: {
          status: [{ id: 0, type: 'eq', value: 'active', relation: 'and' }],
        },
      },
      grouping: { props: ['team'], expandedAll: true },
    });
    await page
      .locator(SELECTORS.groupRows)
      .filter({ hasText: 'North' })
      .locator(SELECTORS.groupExpandButton)
      .click();
    await callGridMethod(
      page,
      'updateColumnSorting',
      { prop: 'rank' },
      'asc',
      false,
    );

    await expect
      .poll(async () => {
        const visible = await getVisibleSource<(typeof source)[number]>(page);
        return visible.flatMap((row, index) =>
          row.id ? [[index, row.id]] : [],
        );
      })
      .toEqual([
        [2, 4],
        [3, 2],
      ]);

    await setCellsFocus(page, { x: 2, y: 2 });
    await dispatchClipboardEvent(
      page,
      'paste',
      'first\tblocked\nsecond\tblocked\nunused\tblocked',
    );

    const actual = await callGridMethod<typeof source>(page, 'getSource');
    const records = actual
      .filter(({ id }) => id)
      .map(({ id, team, status, rank, value, locked }) => ({
        id,
        team,
        status,
        rank,
        value,
        locked,
      }))
      .sort((a, b) => a.id - b.id);
    expect(records).toEqual([
      source[0],
      { ...source[1], value: 'second' },
      source[2],
      { ...source[3], value: 'first' },
    ]);
    expect(
      actual.filter(({ id }) => !id).every((row) => row.value === undefined),
    ).toBe(true);
    await expect(dataCell(page, 2, 2)).toHaveText('first');
    await expect(dataCell(page, 3, 2)).toHaveText('second');
  });

  test('vetoes paste and cut mutations while keeping a valid selection', async ({
    page,
  }) => {
    await mountEditableRows(page);
    const start = { x: 0, y: 0 };
    const end = { x: 0, y: 1 };
    const trace = await page
      .locator(SELECTORS.grid)
      .evaluateHandle((element) => {
        const events: string[] = [];
        element.addEventListener('beforerangeedit', (event) => {
          events.push(event.type);
          event.preventDefault();
        });
        element.addEventListener('afteredit', (event) =>
          events.push(event.type),
        );
        return events;
      });
    await setCellsFocus(page, start, end);
    await dispatchClipboardEvent(page, 'paste', 'new\tnew\nnew\tnew');
    expect(await readRows(page)).toEqual(rows);
    expect(await getSelectedRange(page)).toMatchObject({
      x: 0,
      y: 0,
      x1: 1,
      y1: 1,
    });

    expect(await getCutText(page)).toBe('Zed\tone\nAmy\ttwo');
    expect(await readRows(page)).toEqual(rows);
    expect(await getSelectedRange(page)).toMatchObject({
      x: 0,
      y: 0,
      x1: 1,
      y1: 1,
    });
    expect(await trace.jsonValue()).toEqual([
      'beforerangeedit',
      'beforerangeedit',
    ]);
  });

  test('cancels a cut before either writing clipboard data or clearing cells', async ({
    page,
  }) => {
    await mountEditableRows(page);
    await setCellsFocus(page, { x: 0, y: 0 }, { x: 1, y: 1 });
    const trace = await page
      .locator(SELECTORS.grid)
      .evaluateHandle((element) => {
        const events: string[] = [];
        for (const type of [
          'beforecut',
          'beforecopy',
          'beforerangeedit',
          'afteredit',
        ]) {
          element.addEventListener(type, (event) => {
            events.push(event.type);
            if (event.type === 'beforecut') {
              event.preventDefault();
            }
          });
        }
        return events;
      });

    const { writeCount } = await getCutClipboardResult(page);
    expect(writeCount).toBe(0);
    expect(await readRows(page)).toEqual(rows);
    expect(await trace.jsonValue()).toEqual(['beforecut']);
  });
});

test.describe('drag autofill', () => {
  async function startFill(page: E2EPage) {
    const handle = page.locator(`${SELECTORS.mainViewport} .autofill-handle`);
    await expect(handle).toBeVisible();
    const start = await handle.boundingBox();
    if (!start) {
      throw new Error('Autofill handle is missing');
    }
    await page.mouse.move(
      start.x + start.width / 2,
      start.y + start.height / 2,
    );
    await page.mouse.down();
  }

  async function finishFill(page: E2EPage, row: number, col: number) {
    const target = dataCell(page, row, col);
    await expect(target).toBeInViewport();
    const end = await target.boundingBox();
    if (!end) {
      throw new Error('Autofill destination is missing');
    }
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, {
      steps: 8,
    });
    await expect(
      page.locator(`${SELECTORS.mainViewport} revogr-temp-range.AutoFill`),
    ).toBeVisible();
    await page.mouse.up();
    await page.waitForChanges();
  }

  test('repeats a multi-row pattern across virtual windows and leaves readonly cells intact', async ({
    page,
  }) => {
    const source = Array.from({ length: 1_000 }, (_, id) => ({
      id,
      name: `row-${id}`,
      note: `note-${id}`,
    }));
    await mountGrid(page, {
      columns: [{ prop: 'name' }, { prop: 'note', readonly: true }],
      source,
      range: true,
    });

    await callGridMethod(page, 'scrollToRow', 799);
    await setCellsFocus(page, { x: 0, y: 800 }, { x: 1, y: 801 });
    await expect(dataCell(page, 815, 1)).toHaveCount(0);
    await startFill(page);
    await callGridMethod(page, 'scrollToRow', 808);
    await finishFill(page, 815, 1);

    const expected = source.map((row) =>
      row.id >= 802 && row.id <= 815
        ? { ...row, name: source[800 + (row.id % 2)].name }
        : row,
    );
    expect(await readRows(page)).toEqual(expected);
    await expect(dataCell(page, 815, 0)).toHaveText('row-801');
    await expect(dataCell(page, 815, 1)).toHaveText('note-815');
    expect(await getSelectedRange(page)).toMatchObject({
      x: 0,
      y: 800,
      x1: 1,
      y1: 815,
    });
  });

  test('repeats a multi-column pattern when dragging left', async ({
    page,
  }) => {
    const source = [
      { a: 'A', b: 'B', c: 'C', d: 'D', e: 'E' },
      { a: 'one', b: 'two' },
    ];
    await mountGrid(page, {
      columns: ['a', 'b', 'c', 'd', 'e'].map((prop) => ({ prop })),
      source,
      range: true,
    });

    await setCellsFocus(page, { x: 4, y: 0 }, { x: 3, y: 0 });
    await startFill(page);
    await finishFill(page, 0, 1);

    expect(await callGridMethod(page, 'getSource')).toEqual([
      { a: 'A', b: 'D', c: 'E', d: 'D', e: 'E' },
      source[1],
    ]);
    await expect(dataCell(page, 0, 1)).toHaveText('D');
    expect(await getSelectedRange(page)).toMatchObject({
      x: 1,
      y: 0,
      x1: 4,
      y1: 0,
    });
  });
});
