import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import type { EditorCtrCallable } from '../src/types/selection';
import {
  callGridMethod,
  dataCell,
  dispatchClipboardEvent,
  getCopiedText,
  getExportCsv,
  getFocused,
  getSelectedRange,
  mountGrid,
  pinnedCornerCell,
  pinnedStartCell,
  scrollToCell,
  SELECTORS,
} from './helpers';

test('copies and edits at a deep RTL viewport with compression on both axes', async ({
  page,
}) => {
  // A short prefix of oversized items exceeds browser scroll limits without
  // allocating a million records. The tail has normal interactive cells.
  const largeItems = 1024;
  const largeSize = 65_536;
  const tailItems = 60;
  const targetRow = largeItems + 10;
  const targetCol = largeItems + 12;
  const rowSize = 32;
  const colSize = 100;
  const prefixSize = largeItems * largeSize;
  const row = (index: number) => ({
    id: 'R' + index,
    left: 'left-' + index,
    right: 'right-' + index,
    ['c' + targetCol]: 'A' + index,
    ['c' + (targetCol + 1)]: 'B' + index,
  });

  await mountGrid(page, {
    columns: [
      { prop: 'left', pin: 'colPinStart', size: 85 },
      ...Array.from({ length: largeItems + tailItems }, (_, index) => ({
        prop: 'c' + index,
        size: index < largeItems ? largeSize : colSize,
      })).reverse(),
      { prop: 'right', pin: 'colPinEnd', size: 85 },
    ],
    source: Array.from({ length: largeItems + tailItems }, (_, index) =>
      row(index),
    ),
    rowDefinitions: Array.from({ length: largeItems }, (_, index) => ({
      index,
      size: largeSize,
      type: 'rgRow',
    })),
    range: true,
    rtl: true,
    rowSize,
    width: 750,
    height: 300,
  });

  const logical = await callGridMethod<{ x: number; y: number }>(
    page,
    'getContentSize',
  );
  expect(logical.x).toBeGreaterThan(prefixSize);
  expect(logical.y).toBeGreaterThan(prefixSize);
  const viewport = page.locator(SELECTORS.mainViewport);
  const physical = await viewport.evaluate((host) => ({
    width: host.scrollWidth,
    height: host.querySelector('.vertical-inner')!.scrollHeight,
  }));
  expect(physical.width).toBeLessThan(logical.x);
  expect(physical.height).toBeLessThan(logical.y);

  const x = prefixSize + (targetCol - largeItems - 1) * colSize;
  const y = prefixSize + (targetRow - largeItems - 1) * rowSize;
  await scrollToCell(page, x, y);
  const first = dataCell(page, targetRow, targetCol);
  const last = dataCell(page, targetRow + 1, targetCol + 1);
  await expect(first).toHaveText('A' + targetRow);
  await expect(last).toHaveText('B' + (targetRow + 1));
  await expect(first).toBeInViewport();
  await expect(last).toBeInViewport();

  const firstBox = await first.boundingBox();
  await expect(page.locator('[dir=rtl]')).toBeVisible();
  const pinned = pinnedStartCell(page, targetRow);
  await expect(pinned).toHaveText('left-' + targetRow);
  expect(Math.abs((await pinned.boundingBox())!.y - firstBox!.y)).toBeLessThan(
    2,
  );

  await last.click();
  await expect
    .poll(() => getFocused(page))
    .toMatchObject({
      cell: { x: targetCol + 1, y: targetRow + 1 },
    });
  await first.click({ modifiers: ['Shift'] });
  await expect
    .poll(() => getSelectedRange(page))
    .toMatchObject({
      x: targetCol,
      y: targetRow,
      x1: targetCol + 1,
      y1: targetRow + 1,
    });
  const expectedCopy = [
    ['A' + targetRow, 'B' + targetRow].join('\t'),
    ['A' + (targetRow + 1), 'B' + (targetRow + 1)].join('\t'),
  ].join('\n');
  expect(await getCopiedText(page)).toBe(expectedCopy);

  await last.dblclick();
  const editor = page.locator(SELECTORS.editInput);
  await editor.fill('deep edit');
  await editor.press('Enter');
  await expect
    .poll(() =>
      viewport.evaluate(async (host, index) => {
        const grid = host.closest('revo-grid')!;
        const source = await grid.getSource();
        return source.slice(index, index + 3);
      }, targetRow),
    )
    .toEqual([
      row(targetRow),
      { ...row(targetRow + 1), ['c' + (targetCol + 1)]: 'deep edit' },
      row(targetRow + 2),
    ]);

  // Enter advances focus through the keyboard queue. Let that navigation
  // finish before resetting the viewport to check the edited cell again.
  await expect(editor).toHaveCount(0);
  await expect
    .poll(() => getFocused(page))
    .toMatchObject({
      cell: { x: targetCol + 1, y: targetRow + 2 },
    });
  await callGridMethod(page, 'clearFocus');
  await scrollToCell(page, 0, 0);
  await expect(dataCell(page, 0, 0)).toBeInViewport();
  await scrollToCell(page, x, y);
  await expect(last).toHaveText('deep edit');
  await expect(last).toBeInViewport();
});

test('moves keyboard focus across pinned sections and keeps a reverse range within its section', async ({
  page,
}) => {
  const values = (label: string) => ({
    left: label + '-left',
    a: label + '-A',
    b: label + '-B',
    right: label + '-right',
  });
  await mountGrid(page, {
    columns: [
      { prop: 'left', pin: 'colPinStart' },
      { prop: 'a' },
      { prop: 'b' },
      { prop: 'right', pin: 'colPinEnd' },
    ],
    source: [values('first'), values('second')],
    pinnedTopSource: [values('top')],
    pinnedBottomSource: [values('bottom')],
    range: true,
    width: 510,
  });
  await pinnedCornerCell(page, 'rowPinStart', 'colPinStart', 0).click();
  await page.keyboard.press('ArrowDown');
  await expect
    .poll(() => getFocused(page))
    .toMatchObject({
      colType: 'colPinStart',
      rowType: 'rgRow',
      cell: { x: 0, y: 0 },
    });
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() => getFocused(page))
    .toMatchObject({
      colType: 'rgCol',
      rowType: 'rgRow',
      cell: { x: 0, y: 0 },
    });

  await dataCell(page, 1, 1).click();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect
    .poll(() => getSelectedRange(page))
    .toMatchObject({
      x: 0,
      x1: 1,
      y: 0,
      y1: 1,
      colType: 'rgCol',
      rowType: 'rgRow',
    });
  expect(await getCopiedText(page)).toBe(
    'first-A\tfirst-B\nsecond-A\tsecond-B',
  );
  await page.keyboard.press('Delete');
  await expect(dataCell(page, 1, 1)).toHaveText('');
  expect(await callGridMethod(page, 'getSource')).toEqual([
    { ...values('first'), a: '', b: '' },
    { ...values('second'), a: '', b: '' },
  ]);
  expect(await callGridMethod(page, 'getSource', 'rowPinStart')).toEqual([
    values('top'),
  ]);
  expect(await callGridMethod(page, 'getSource', 'rowPinEnd')).toEqual([
    values('bottom'),
  ]);
});

test('reveals updated data in a hidden grid and navigates to its last record', async ({
  page,
}) => {
  await page.setContent(`
    <div id="tab" hidden style="width: 430px; height: 250px">
      <revo-grid style="display:block; width:100%; height:100%"></revo-grid>
    </div>
  `);
  const grid = page.locator('revo-grid');
  await grid.evaluate(async (element: HTMLRevoGridElement) => {
    await element.componentOnReady();
    element.columns = [{ prop: 'name' }, { prop: 'state' }];
    element.source = [{ name: 'obsolete', state: 'old' }];
  });
  await page.waitForChanges();
  await expect(grid).toBeHidden();
  await grid.evaluate((element: HTMLRevoGridElement) => {
    element.source = Array.from({ length: 60 }, (_, index) => ({
      name: 'new-' + index,
      state: 'ready',
    }));
  });
  await expect.poll(() => callGridMethod(page, 'getSource')).toHaveLength(60);
  await expect(grid).toBeHidden();
  await grid.evaluate((element) => {
    element.parentElement!.hidden = false;
  });
  await expect(dataCell(page, 0, 0)).toHaveText('new-0');
  await dataCell(page, 0, 0).click();
  await page.keyboard.press('Control+ArrowDown');
  const last = dataCell(page, 59, 0);
  await expect(last).toHaveText('new-59');
  await expect(last).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect
    .poll(() => getFocused(page))
    .toMatchObject({
      cell: { x: 1, y: 59 },
    });
  await page.keyboard.press('Enter');
  const editor = page.locator(SELECTORS.editInput);
  await editor.fill('done');
  await editor.press('Enter');
  await expect(dataCell(page, 59, 1)).toHaveText('done');
});

for (const accessible of [true, false]) {
  for (const { exitKey, row, remaining } of [
    { exitKey: 'Escape', row: 0, remaining: 'first' },
    { exitKey: 'Enter', row: 1, remaining: 'edited' },
  ]) {
    for (const clearKey of ['Delete', 'Backspace']) {
      test(`${clearKey} clears the selected cell after ${exitKey} closes its editor (accessible: ${accessible})`, async ({
        page,
      }) => {
        await mountGrid(page, {
          accessible,
          columns: [{ prop: 'value' }],
          source: [{ value: 'first' }, { value: 'last' }],
        });

        const cell = dataCell(page, row, 0);
        await cell.dblclick();
        const editor = page.locator(SELECTORS.editInput);
        await editor.fill('edited');
        await editor.press(exitKey);
        await expect(editor).toHaveCount(0);
        await expect(cell).toHaveText(remaining);
        await expect(cell).toBeFocused();
        await expect
          .poll(() => getFocused(page))
          .toMatchObject({ cell: { x: 0, y: row } });

        await page.keyboard.press(clearKey);
        await expect(cell).toHaveText('');
        expect(await callGridMethod(page, 'getSource')).toEqual([
          { value: row === 0 ? '' : 'first' },
          { value: row === 1 ? '' : 'last' },
        ]);
      });
    }
  }
}

test('keeps focus on an external control when the editor closes', async ({
  page,
}) => {
  await mountGrid(page, {
    columns: [{ prop: 'value' }],
    source: [{ value: 'original' }],
  });
  const cell = dataCell(page, 0, 0);
  await cell.dblclick();
  const editor = page.locator(SELECTORS.editInput);
  await editor.evaluate((input) => {
    const button = document.createElement('button');
    button.textContent = 'Return to toolbar';
    document.body.append(button);
    input.addEventListener('keydown', () => button.focus(), { once: true });
  });
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Return to toolbar' }),
  ).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(cell).toHaveText('original');
});

test('isolates clipboard, editing, and clear keys across nested and sibling grids', async ({
  page,
}) => {
  await page.setContent(`
    <revo-grid id="parent" style="display:block;width:440px;height:340px">
      <revo-grid id="nested" slot="footer" style="display:block;height:140px"></revo-grid>
    </revo-grid>
    <revo-grid id="sibling" style="display:block;width:440px;height:140px"></revo-grid>
  `);
  for (const id of ['parent', 'nested', 'sibling']) {
    await page.locator('#' + id).evaluate(async (grid: HTMLRevoGridElement) => {
      await grid.componentOnReady();
      grid.columns = [{ prop: 'value' }];
      grid.source = [{ value: grid.id }];
      grid.range = true;
    });
  }
  const cell = (id: string) =>
    page
      .locator('.rgCell[data-rgrow="0"][data-rgcol="0"]')
      .filter({ hasText: new RegExp('^' + id + '$') });
  const read = () =>
    page.locator('revo-grid').evaluateAll(async (grids) =>
      Object.fromEntries(
        await Promise.all(
          grids.map(async (element) => {
            const grid = element as HTMLRevoGridElement;
            return [grid.id, (await grid.getSource())[0].value];
          }),
        ),
      ),
    );
  const expectClipboardOwner = async (id: string, value: string) => {
    await expect
      .poll(() =>
        page
          .locator('revogr-clipboard')
          .evaluateAll((clipboards) =>
            clipboards.map((clipboard) => clipboard.closest('revo-grid')?.id),
          ),
      )
      .toEqual([id]);
    expect(await getCopiedText(page)).toBe(value);
  };

  await cell('parent').click();
  await cell('nested').click();
  await expectClipboardOwner('nested', 'nested');
  await dispatchClipboardEvent(page, 'paste', 'nested changed');
  await expect.poll(read).toEqual({
    parent: 'parent',
    nested: 'nested changed',
    sibling: 'sibling',
  });

  await cell('parent').click();
  await expectClipboardOwner('parent', 'parent');

  const editEvents = await page.locator('#parent').evaluateHandle((parent) => {
    const events: string[] = [];
    for (const type of ['beforeedit', 'afteredit']) {
      parent.addEventListener(type, (event) => {
        const owner = event.composedPath()[0];
        if (owner instanceof HTMLElement) {
          events.push(`${event.type}:${owner.id}`);
        }
      });
    }
    return events;
  });
  await cell('nested changed').dblclick();
  const nestedEditor = page.locator('#nested revogr-edit input');
  await nestedEditor.fill('nested edited');
  await nestedEditor.press('Enter');
  await expect.poll(read).toEqual({
    parent: 'parent',
    nested: 'nested edited',
    sibling: 'sibling',
  });

  expect(await editEvents.jsonValue()).toEqual([
    'beforeedit:nested',
    'afteredit:nested',
  ]);

  await cell('sibling').dblclick();
  const editor = page.locator('#sibling revogr-edit input');
  await editor.fill('sibling changed');
  await editor.press('Enter');
  await cell('parent').click();
  await expectClipboardOwner('parent', 'parent');
  const expected = {
    parent: 'parent',
    nested: 'nested edited',
    sibling: 'sibling changed',
  };
  await expect.poll(read).toEqual(expected);

  const grids = page.locator('revo-grid');
  await grids.evaluateAll(async (elements: HTMLRevoGridElement[]) => {
    const cell = { x: 0, y: 0 };
    for (const grid of elements) {
      await grid.setCellsFocus(cell, cell);
    }
  });
  await expect
    .poll(() =>
      grids.evaluateAll((elements: HTMLRevoGridElement[]) =>
        Promise.all(elements.map(async (grid) => !!(await grid.getFocused()))),
      ),
    )
    .toEqual([true, true, true]);

  const ownerlessDispatches = await page.evaluate(() =>
    [document.body, document].map((target) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Delete',
          code: 'Delete',
          bubbles: true,
          cancelable: true,
          composed: true,
        }),
      ),
    ),
  );
  expect(ownerlessDispatches).toEqual([true, true]);
  await page.waitForChanges();
  expect(await read()).toEqual(expected);

  const nestedCell = cell('nested edited');
  await nestedCell.focus();
  await expect(nestedCell).toBeFocused();
  await page.keyboard.press('Delete');
  const cleared = { ...expected, nested: '' };
  await expect.poll(read).toEqual(cleared);

  const consumedByChild = await page.evaluate(() => {
    const event = new KeyboardEvent('keydown', {
      key: 'Delete',
      code: 'Delete',
      bubbles: true,
      cancelable: true,
      composed: true,
    });
    document.querySelector('#nested')!.dispatchEvent(event);
    const childPreventedDefault = event.defaultPrevented;
    document.querySelector('#sibling')!.dispatchEvent(event);
    return childPreventedDefault;
  });
  expect(consumedByChild).toBe(true);
  await page.waitForChanges();
  expect(await read()).toEqual(cleared);
});

test('keeps a custom editor draft while canceling and saving edits in its nested grid', async ({
  page,
}) => {
  await mountGrid(page, {
    columns: [{ prop: 'value' }],
    source: [{ value: 'original' }],
    rowSize: 140,
    colSize: 280,
  });
  const grid = page.locator(SELECTORS.grid);
  await grid.evaluate((element: HTMLRevoGridElement) => {
    const editor: EditorCtrCallable = (column, save) => {
      let draft = column.model.value;
      const choices = [{ choice: 'Choice in editor' }];
      const columns = [{ prop: 'choice' }];
      return {
        render(h) {
          return h(
            'div',
            null,
            h(
              'div',
              { style: { display: 'flex', height: '24px' } },
              h('input', {
                'aria-label': 'Draft',
                style: { minWidth: '0' },
                value: draft,
                onInput: (event: Event) => {
                  draft = (event.target as HTMLInputElement).value;
                },
              }),
              h(
                'button',
                { style: { flexShrink: '0' }, onClick: () => save(draft) },
                'Save draft',
              ),
            ),
            h('revo-grid', {
              id: 'editor-grid',
              style: { display: 'block', height: '84px' },
              columns,
              source: choices,
            }),
          );
        },
      };
    };
    element.columns = [{ prop: 'value', editor }];
  });

  await dataCell(page, 0, 0).dblclick();
  const draft = page.getByRole('textbox', { name: 'Draft' });
  await draft.fill('unsaved draft');
  await page
    .locator('#editor-grid .rgCell')
    .filter({ hasText: 'Choice in editor' })
    .click();
  await expect(draft).toHaveValue('unsaved draft');

  const child = page.locator('#editor-grid');
  const childEditor = child.locator('revogr-edit input');
  await page.keyboard.press('Enter');
  await childEditor.fill('discarded');
  await childEditor.press('Escape');
  await expect(childEditor).toHaveCount(0);
  await expect(child.locator('.rgCell')).toHaveText('Choice in editor');
  await expect(draft).toHaveValue('unsaved draft');

  await child.locator('.rgCell').dblclick();
  await childEditor.fill('saved choice');
  await childEditor.press('Enter');
  await expect(childEditor).toHaveCount(0);
  await expect(child.locator('.rgCell')).toHaveText('saved choice');
  await expect(draft).toHaveValue('unsaved draft');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(draft).toHaveCount(0);
  await expect(dataCell(page, 0, 0)).toHaveText('unsaved draft');
});

test('cancels a live row resize when detached and can resize after reconnect', async ({
  page,
}) => {
  await mountGrid(page, {
    columns: [{ prop: 'value' }],
    source: [{ value: 'One' }, { value: 'Two' }],
    rowHeaders: true,
    resizeRow: true,
    rowSize: 36,
  });
  const grid = page.locator(SELECTORS.grid);
  await grid.evaluate((element) => {
    element.addEventListener('rowresizecancel', (event) => {
      element.dataset.cancelled = (event as CustomEvent).detail.reason;
    });
    element.addEventListener('afterrowresize', () => {
      element.dataset.commits = String(
        Number(element.dataset.commits ?? 0) + 1,
      );
    });
  });
  const handle = page.locator(
    SELECTORS.rowHeaderViewport + ' .rgRow[data-rgrow="0"] .row-resize-handle',
  );
  const first = dataCell(page, 0, 0);
  const height = async () => (await first.boundingBox())?.height;
  const drag = async (delta: number) => {
    const box = (await handle.boundingBox())!;
    await handle.hover({ position: { x: box.width / 2, y: 1 } });
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 1 + delta, {
      steps: 4,
    });
  };

  const initialHeight = (await first.boundingBox())!.height;
  await drag(28);
  await expect.poll(height).toBeGreaterThan(initialHeight + 20);
  await grid.evaluate(async (element) => {
    const container = element.parentElement!;
    element.remove();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
    container.append(element);
  });
  await page.mouse.up();
  await expect(grid).toHaveAttribute('data-cancelled', 'destroy');
  await expect(grid).not.toHaveAttribute('data-commits');
  await expect.poll(height).toBe(initialHeight);
  await expect
    .poll(() => page.evaluate(() => document.body.style.cursor))
    .toBe('');

  await expect(handle).toBeVisible();
  await drag(24);
  await page.mouse.up();
  await expect(grid).toHaveAttribute('data-commits', '1');
  await expect.poll(height).toBeGreaterThan(initialHeight + 20);
});

test('applies one filter after repeated runtime toggles and preserves sorting', async ({
  page,
}) => {
  await mountGrid(page, {
    columns: [
      { prop: 'rank', name: 'Rank', sortable: true },
      { prop: 'state', name: 'State', filter: true },
    ],
    source: [
      { rank: 3, state: 'keep' },
      { rank: 2, state: 'hide' },
      { rank: 1, state: 'keep' },
    ],
  });
  const grid = page.locator(SELECTORS.grid);
  await page.getByText('Rank', { exact: true }).click();
  const ranks = page.locator(
    SELECTORS.mainViewport +
      ' revogr-data[type="rgRow"] .rgCell[data-rgcol="0"]',
  );
  await expect(ranks).toHaveText(['1', '2', '3']);

  for (let iteration = 0; iteration < 3; iteration++) {
    await grid.evaluate((element: HTMLRevoGridElement) => {
      element.filter = { collection: { state: { type: 'eq', value: 'keep' } } };
    });
    await expect(ranks).toHaveText(['1', '3']);
    await grid.evaluate((element: HTMLRevoGridElement) => {
      element.filter = false;
    });
    await expect(ranks).toHaveText(['1', '2', '3']);
  }
  await grid.evaluate((element: HTMLRevoGridElement) => {
    element.dataset.filterApplications = '0';
    element.addEventListener('afterfilterapply', () => {
      element.dataset.filterApplications = String(
        Number(element.dataset.filterApplications) + 1,
      );
    });
    element.filter = { collection: { state: { type: 'eq', value: 'keep' } } };
  });
  await expect(ranks).toHaveText(['1', '3']);
  await page.waitForChanges();
  await expect(grid).toHaveAttribute('data-filter-applications', '1');
});

test('exports the exact projection after a grouped sort, filter, collapse, and column reorder', async ({
  page,
}) => {
  const makeRow = (
    id: number,
    label: string,
    branch: string,
    state = 'keep',
  ) => ({
    id,
    label,
    branch,
    state,
    amount: id * 10,
  });
  await mountGrid(page, {
    columns: [
      {
        name: 'Identifiers',
        children: [{ prop: 'id', name: 'ID', pin: 'colPinStart' }],
      },
      {
        name: 'Details',
        children: [
          { prop: 'label', name: 'Label', sortable: true },
          { prop: 'amount', name: 'Amount' },
        ],
      },
      {
        name: 'Status',
        children: [
          { prop: 'state', name: 'State', pin: 'colPinEnd', filter: true },
        ],
      },
    ],
    source: [
      makeRow(1, 'Hide child via collapse', 'North'),
      makeRow(2, 'Zed', 'South'),
      makeRow(3, 'Filtered child', 'South', 'hide'),
      makeRow(4, 'Ada, Jr.', 'South'),
    ],
    pinnedTopSource: [makeRow(0, 'Top', '')],
    pinnedBottomSource: [makeRow(9, 'Bottom', '')],
    grouping: { props: ['branch'], expandedAll: true },
    filter: { collection: { state: { type: 'eq', value: 'keep' } } },
    exporting: true,
    canMoveColumns: true,
  });
  const headers = page.locator(
    SELECTORS.mainViewport + ' .header-rgRow.actual-rgRow .rgHeaderCell',
  );
  await expect(headers).toHaveText(['Label', 'Amount']);
  await headers.getByText('Label').click();
  const groupedRows = page.locator(
    SELECTORS.pinnedStartViewport + ' .groupingRow',
  );
  // The sort moves the group rows. Wait for their new positions before clicking.
  await expect(groupedRows).toHaveText(['South', 'North']);
  const north = groupedRows.filter({ hasText: 'North' });
  await north.locator(SELECTORS.groupExpandButton).click();
  await expect(
    page.getByText('Hide child via collapse', { exact: true }),
  ).toHaveCount(0);

  const first = (await headers.first().boundingBox())!;
  const second = (await headers.last().boundingBox())!;
  await page.mouse.move(
    second.x + second.width / 2,
    second.y + second.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(first.x + 4, first.y + first.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(headers).toHaveText(['Amount', 'Label']);

  expect(await getExportCsv(page)).toBe(
    [
      '\uFEFF"Identifiers","Details",,"Status"',
      '"ID","Amount","Label","State"',
      '0,0,Top,keep',
      'South',
      '4,40,"Ada, Jr.",keep',
      '2,20,Zed,keep',
      'North',
      '9,90,Bottom,keep',
    ].join('\r\n'),
  );
});

test.describe('touch input', () => {
  test.use({ hasTouch: true });

  test('moves focus from a pinned row to a regular row after a touch tap', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [{ prop: 'value', size: 130 }],
      pinnedTopSource: [{ value: 'Pinned' }],
      source: [{ value: 'First' }, { value: 'Second' }],
      range: true,
    });
    await page.getByText('Pinned', { exact: true }).tap();
    await expect
      .poll(() => getFocused(page))
      .toMatchObject({
        rowType: 'rowPinStart',
        cell: { x: 0, y: 0 },
      });
    const regularCell = dataCell(page, 1, 0);
    await regularCell.tap();
    await expect
      .poll(() => getFocused(page))
      .toMatchObject({
        rowType: 'rgRow',
        cell: { x: 0, y: 1 },
      });
    const regularClipboard = regularCell
      .locator('xpath=ancestor::revogr-overlay-selection')
      .locator('revogr-clipboard');
    await expect(regularClipboard).toHaveClass(/\bhydrated\b/);
    await expect(page.locator('revogr-clipboard')).toHaveCount(1);
    expect(await getCopiedText(page)).toBe('Second');
  });

  test('recovers from a canceled touch resize, scrolls, and focuses a new row by tap', async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== 'chromium',
      'Touch move and cancel require Chromium CDP',
    );
    await mountGrid(page, {
      columns: [{ prop: 'value', size: 220 }],
      source: Array.from({ length: 60 }, (_, index) => ({
        value: 'Row ' + index,
      })),
      rowHeaders: true,
      resizeRow: true,
      rowSize: 36,
      range: true,
      width: 440,
      height: 300,
    });
    const grid = page.locator(SELECTORS.grid);
    await grid.evaluate((element) => {
      element.addEventListener('rowresizecancel', (event) => {
        element.dataset.touchCancel = (event as CustomEvent).detail.reason;
      });
    });
    const handle = page.locator(
      SELECTORS.rowHeaderViewport +
        ' .rgRow[data-rgrow="0"] .row-resize-handle',
    );
    await expect(handle).toBeVisible();
    const handleBox = (await handle.boundingBox())!;
    const start = { x: handleBox.x + handleBox.width / 2, y: handleBox.y + 1 };
    const cdp = await page.context().newCDPSession(page);
    const first = dataCell(page, 0, 0);
    const getHeight = async () => (await first.boundingBox())?.height;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [start],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ ...start, y: start.y + 28 }],
    });
    await expect.poll(getHeight).toBeGreaterThan(55);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchCancel',
      touchPoints: [],
    });
    await expect(grid).toHaveAttribute('data-touch-cancel', 'pointercancel');
    await expect.poll(getHeight).toBe(36);

    const swipeCell = dataCell(page, 4, 0);
    await expect(swipeCell).toBeInViewport({ ratio: 0.9 });
    const dataBox = (await swipeCell.boundingBox())!;
    const swipe = {
      id: 1,
      x: dataBox.x + dataBox.width / 2,
      y: dataBox.y + 12,
    };
    const body = page.locator(SELECTORS.mainViewport + ' .vertical-inner');
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [swipe],
    });
    for (let distance = 20; distance <= 120; distance += 20) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ ...swipe, y: swipe.y - distance }],
      });
      // Give the browser a frame to process each move before issuing the next.
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    await expect
      .poll(() => body.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
    await page.evaluate(async () => {
      // Hold the final touch position for a few frames so release does not fling.
      for (let frame = 0; frame < 5; frame++) {
        await new Promise(requestAnimationFrame);
      }
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });

    const box = (await body.boundingBox())!;
    const tapped = { x: swipe.x, y: box.y + box.height / 2 };
    const rendered = await page.evaluate(({ x, y }) => {
      return document.elementFromPoint(x, y)?.closest('.rgCell')?.textContent;
    }, tapped);
    expect(rendered).toMatch(/^Row [1-9]\d*$/);
    const rowIndex = Number(rendered!.slice(4));
    await dataCell(page, rowIndex, 0).tap();
    await expect
      .poll(() => getFocused(page))
      .toMatchObject({
        cell: { x: 0, y: rowIndex },
      });
  });
});
