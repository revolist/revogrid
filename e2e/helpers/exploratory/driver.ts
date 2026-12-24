import { expect } from '@playwright/test';
import type { E2ELocator, E2EPage } from '@stencil/playwright';
import { GROUP_EXPAND_EVENT } from '../../../src/plugins/groupingRow/grouping.const';
import {
  SELECTORS,
  callGridMethod,
  cancelEditCellValue,
  dataCell,
  dispatchClipboardEvent,
  editCellValue,
  getExportCsv,
  getSelectedRange,
  getVisibleSource,
  mountGrid,
  mainDataRows,
  pinnedEndCell,
  pinnedStartCell,
  setCellsFocus,
} from '../../helpers';
import {
  defaultSize,
  GridModel,
  largeRowCount,
  makeRows,
  pinnedRow,
  rowSize,
  type ProjectedRow,
  type Row,
} from './model';
import type { Action } from './sequence';

const columns = [
  { prop: 'id', name: 'ID', size: 100, readonly: true, sortable: true },
  { prop: 'name', name: 'Name', size: 160 },
  { prop: 'team', name: 'Team', size: 160 },
  { prop: 'status', name: 'Status', size: 160, filter: true },
] as const;

export type Fault = 'wrong-record' | 'stale-projection';

async function targetIsInViewport(target: E2ELocator) {
  return target.evaluateAll(([element]) => {
    if (!element) {
      return false;
    }
    const cell = element.getBoundingClientRect();
    const horizontal = element
      .closest('revogr-viewport-scroll')!
      .getBoundingClientRect();
    const vertical = element
      .closest('.vertical-inner')!
      .getBoundingClientRect();
    return (
      cell.top >= vertical.top &&
      cell.bottom <= vertical.bottom &&
      cell.left >= horizontal.left &&
      cell.right <= horizontal.right
    );
  });
}

async function revealFixtureRow(
  page: E2EPage,
  row: number,
  target: E2ELocator,
  revealName = false,
) {
  const scroller = page.locator(
    `${SELECTORS.mainViewport} > .inner-content-table > .vertical-inner`,
  );
  // Wait for pending scroll and render work after moving from the previous
  // cell. Public indexed scrolling is also covered by virtualization.spec.ts.
  await expect
    .poll(
      async () => {
        if (await targetIsInViewport(target)) {
          return true;
        }
        if (revealName) {
          await callGridMethod(page, 'scrollToColumnProp', 'name');
        }
        await callGridMethod(page, 'scrollToRow', row);
        await scroller.evaluate((element, top) => {
          element.scrollTop = top;
        }, row * rowSize);
        return false;
      },
      { message: `Render the offscreen target at row ${row}` },
    )
    .toBe(true);
}

async function showNameCell(page: E2EPage, model: GridModel, row: number) {
  const locator =
    model.pin === 'colPinStart'
      ? pinnedStartCell
      : model.pin === 'colPinEnd'
        ? pinnedEndCell
        : dataCell;
  const target = locator(page, row, model.pin ? 0 : 1);
  if (await targetIsInViewport(target)) {
    return;
  }
  await callGridMethod(page, 'clearFocus');
  await revealFixtureRow(page, Math.max(0, row - 1), target, !model.pin);
  await expect(target).toHaveText(model.recordAt(row).name);
}

export async function mountExploratoryGrid(page: E2EPage) {
  // Stencil serves setContent via a URL fragment. Force a fresh document between scenarios.
  await page.mainFrame().goto('about:blank');
  await mountGrid(page, {
    ...defaultSize,
    columns: [...columns],
    source: makeRows(),
    pinnedTopSource: [pinnedRow],
    range: true,
    rowSize,
    resizeRow: { fullRow: true },
    exporting: true,
  });
}

export async function execute(
  page: E2EPage,
  model: GridModel,
  action: Exclude<Action, { kind: 'mount' }>,
) {
  const grid = page.locator(SELECTORS.grid);
  switch (action.kind) {
    case 'sort':
      await callGridMethod(
        page,
        'updateColumnSorting',
        { prop: 'id' },
        action.order,
        false,
      );
      break;
    case 'clearSort':
      await callGridMethod(page, 'clearSorting');
      break;
    case 'filter':
      await grid.evaluate((element: HTMLRevoGridElement, status) => {
        element.filter =
          status === null
            ? false
            : {
                multiFilterItems: {
                  status: [
                    { id: 0, type: 'eq', value: status, relation: 'and' },
                  ],
                },
              };
      }, action.status);
      break;
    case 'trim':
      await callGridMethod(
        page,
        'addTrimmed',
        action.index === null ? {} : { [model.trimIndex(action.index)]: true },
      );
      break;
    case 'edit':
      await showNameCell(page, model, action.row);
      await (action.cancel ? cancelEditCellValue : editCellValue)(
        page,
        action.row,
        'name',
        action.value,
      );
      break;
    case 'replaceDuringEdit':
      await grid.evaluate((element: HTMLRevoGridElement, source) => {
        element.addEventListener(
          'beforeedit',
          (event) => {
            event.preventDefault();
            element.source = source;
          },
          { once: true },
        );
      }, makeRows(action.generation));
      await showNameCell(page, model, 0);
      await editCellValue(page, 0, 'name', 'discarded');
      break;
    case 'replaceSource':
      await grid.evaluate((element: HTMLRevoGridElement, source) => {
        element.source = source;
      }, makeRows(action.generation));
      break;
    case 'select': {
      const x = model.pin ? 0 : 1;
      await setCellsFocus(
        page,
        { x, y: action.start ?? 0 },
        { x, y: action.end },
        model.pin ?? 'rgCol',
      );
      break;
    }
    case 'paste':
      model.pasteStart(action.row);
      await dispatchClipboardEvent(page, 'paste', action.values.join('\n'));
      break;
    case 'churn': {
      const exposed = await grid.evaluate(
        async (element: HTMLRevoGridElement, { previous, latest, order }) => {
          const filter = (value: string) => ({
            multiFilterItems: {
              status: [
                { id: 0, type: 'eq' as const, value, relation: 'and' as const },
              ],
            },
          });
          // Keep the changes in one browser task while filtering and sorting are pending.
          element.filter = filter('Keep');
          element.source = previous;
          element.filter = false;
          element.filter = filter('Keep');
          const sampled = new Promise<number[]>((resolve) => {
            element.addEventListener(
              'aftersourceset',
              async () => {
                const visible = (await element.getVisibleSource()) as Row[];
                resolve(
                  visible
                    .filter((row) => row.status !== 'Keep')
                    .slice(0, 5)
                    .map((row) => row.id),
                );
              },
              { once: true },
            );
          });
          element.source = latest;
          await element.updateColumnSorting({ prop: 'id' }, order, false);
          return sampled;
        },
        {
          previous: makeRows(action.generation - 1, largeRowCount),
          latest: makeRows(action.generation, largeRowCount),
          order: action.order,
        },
      );
      expect(
        exposed,
        'Pending filter exposed unfiltered rows after source replacement',
      ).toEqual([]);
      break;
    }
    case 'beginResize': {
      const handle = grid
        .locator(
          'revogr-data[type="rgRow"][col-type="rgCol"] .rgRow[data-rgrow="0"] > .row-resize-handle',
        )
        .first();
      await handle.hover({ position: { x: 10, y: 1 } });
      const box = await handle.boundingBox();
      if (!box) throw new Error('Row resize handle has no bounds');
      await page.mouse.down();
      await page.mouse.move(box.x + 10, box.y + 1 + action.delta, { steps: 4 });
      await expect
        .poll(async () => (await dataCell(page, 0, 0).boundingBox())?.height)
        .toBeGreaterThan(rowSize);
      break;
    }
    case 'group':
      await grid.evaluate((element: HTMLRevoGridElement) => {
        element.grouping = { props: ['team'], expandedAll: true };
      });
      if (model.resizing) {
        await page.mouse.up();
        await expect
          .poll(async () => (await dataCell(page, 1, 0).boundingBox())?.height)
          .toBeCloseTo(rowSize, 0);
      }
      break;
    case 'ungroup':
      await grid.evaluate((element: HTMLRevoGridElement) => {
        element.grouping = { props: [] };
      });
      break;
    case 'toggleNorth': {
      const row = model.projected().indexOf('North');
      if (action.activateBy === 'event') {
        await grid.evaluate(
          async (element: HTMLRevoGridElement, { virtualIndex, eventName }) => {
            const group = (await element.getVisibleSource())[virtualIndex];
            // Use the same event as the renderer for a group outside the window.
            element.dispatchEvent(
              new CustomEvent(eventName, {
                detail: { virtualIndex, model: group },
                bubbles: true,
                cancelable: true,
              }),
            );
          },
          { virtualIndex: row, eventName: GROUP_EXPAND_EVENT },
        );
        break;
      }
      const expander = page
        .locator(SELECTORS.groupRows)
        .filter({ hasText: 'North' })
        .locator(SELECTORS.groupExpandButton);
      if (!(await expander.count())) {
        // Moving to an offscreen group transfers focus away from the previous
        // data cell. Clear it before scrolling so native focus restoration
        // from the preceding column change cannot scroll that cell back in.
        await callGridMethod(page, 'clearFocus');
        await page.waitForChanges(0);
        await revealFixtureRow(page, row, expander);
      }
      await expander.press('Enter', { timeout: 5000 });
      break;
    }
    case 'resize':
      await grid.evaluate((element, { width, height }) => {
        element.parentElement!.style.width = `${width}px`;
        element.parentElement!.style.height = `${height}px`;
      }, action);
      await expect
        .poll(() =>
          grid.evaluate((element) => [
            element.clientWidth,
            element.clientHeight,
          ]),
        )
        .toEqual([action.width, action.height]);
      break;
    case 'scroll': {
      // This action leaves the previous cell. Release both logical and native
      // focus so a pending re-pin cannot pull the viewport back mid-scroll.
      await grid.evaluate(async (element: HTMLRevoGridElement) => {
        await element.clearFocus();
        const active = element.ownerDocument.activeElement;
        if (active instanceof HTMLElement && element.contains(active)) {
          active.blur();
        }
      });
      await page.waitForChanges(0);
      const body = page.locator(
        `${SELECTORS.mainViewport} > .inner-content-table > .vertical-inner`,
      );
      // Settle the column scroll first, then move the native vertical pane.
      await callGridMethod(page, 'scrollToColumnIndex', action.column);
      await page.waitForChanges();
      const requestedTop = action.row * rowSize;
      const scroll = await body.evaluate((element, top) => {
        const previousTop = element.scrollTop;
        element.scrollTop = top;
        return {
          previousTop,
          scrollTop: element.scrollTop,
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
        };
      }, requestedTop);
      const cell = dataCell(page, action.row, action.column);
      try {
        await expect(cell).toBeInViewport();
      } catch (error) {
        const settledScroll = await body.evaluate(
          (element) => element.scrollTop,
        );
        const box = await cell.evaluateAll(
          ([element]) => element?.getBoundingClientRect().toJSON() ?? null,
        );
        throw new Error(
          `Could not reveal row ${action.row}, column ${action.column}: ${JSON.stringify({ requestedTop, scroll, settledScroll, box })}`,
          { cause: error },
        );
      }
      await expect(cell).toHaveText(model.recordAt(action.row).status);
      break;
    }
    case 'focus': {
      const cell = { x: model.pin ? 0 : 1, y: action.row };
      await setCellsFocus(page, cell, cell, model.pin ?? 'rgCol');
      break;
    }
    case 'pin':
      await grid.evaluate(
        async (element: HTMLRevoGridElement, { columns, side }) => {
          const rendered = new Promise<void>((resolve) => {
            element.addEventListener('aftergridrender', () => resolve(), {
              once: true,
            });
          });
          element.columns = columns.map((column) =>
            column.prop === 'name' && side ? { ...column, pin: side } : column,
          );
          await rendered;
        },
        { columns, side: action.side },
      );
      break;
    case 'key':
      await page.keyboard.press(action.key);
      break;
    case 'export':
      await verifyExport(page, model);
      break;
  }
  // The runner polls the projection and rendered cells after the next frame.
  await page.waitForChanges(0);
}

export async function injectFault(
  page: E2EPage,
  model: GridModel,
  action: Action,
  fault?: Fault,
) {
  if (fault === 'wrong-record' && action.kind === 'edit' && !action.cancel) {
    await callGridMethod(page, 'setDataAt', {
      row: action.row + 1,
      col: model.pin ? 0 : 1,
      colType: model.pin ?? 'rgCol',
      val: 'wrong record probe',
    });
  }
  if (fault === 'stale-projection' && action.kind === 'churn') {
    await callGridMethod(page, 'clearSorting');
    await callGridMethod(
      page,
      'updateColumnSorting',
      { prop: 'id' },
      action.order === 'asc' ? 'desc' : 'asc',
      false,
    );
    // Wait for a discriminating observation so the intended fault precedes the oracle.
    const visible = model.visible();
    await expect
      .poll(async () => dataRows(await getVisibleSource<Row>(page))[0]?.id)
      .toBe(visible[visible.length - 1]?.id);
  }
}

function dataRows(rows: Row[]) {
  return rows.filter((row) => typeof row.id === 'number');
}

function firstMismatch<T>(
  expected: T[],
  actual: T[],
  key: (value: T) => string | number,
) {
  const index = expected.findIndex(
    (value, index) =>
      actual[index] === undefined || key(value) !== key(actual[index]),
  );
  if (index !== -1) {
    return { index, expected: expected[index], actual: actual[index] };
  }
  return expected.length === actual.length
    ? null
    : { expectedCount: expected.length, actualCount: actual.length };
}

function rowKey({ id, name, team, status }: Row) {
  return JSON.stringify([id, name, team, status]);
}

export async function verifyGrid(page: E2EPage, model: GridModel) {
  const expected = model.projected();
  await expect
    .poll(
      async () => {
        const observed = await getVisibleSource<Row & Record<string, unknown>>(
          page,
        );
        return firstMismatch(
          expected,
          observed.map(toProjectedRow),
          projectionKey,
        );
      },
      { message: 'Visible record order differs from the model' },
    )
    .toBeNull();

  const source = dataRows(await callGridMethod<Row[]>(page, 'getSource')).sort(
    (a, b) => a.id - b.id,
  );
  expect(
    firstMismatch(model.rows, source, rowKey),
    'Source record values differ from the model',
  ).toBeNull();
  expect(await callGridMethod(page, 'getSource', 'rowPinStart')).toEqual([
    pinnedRow,
  ]);
  await verifyRenderedRecords(page, expected, model.pin);
  if (expected.length > 24) {
    expect(
      await mainDataRows(page).count(),
      'Rendered row window',
    ).toBeLessThan(expected.length);
  }

  if (model.focus !== undefined) {
    const x = model.pin ? 0 : 1;
    const focusedRow = model.recordAt(model.focus);
    await expect
      .poll(() => callGridMethod(page, 'getFocused'))
      .toMatchObject({
        cell: { x, y: model.focus },
        model: { id: focusedRow.id },
        column: { prop: 'name' },
        colType: model.pin ?? 'rgCol',
        rowType: 'rgRow',
      });
    await expect
      .poll(() => getSelectedRange(page))
      .toMatchObject({
        x,
        y: model.focus,
        x1: x,
        y1: model.focus,
        colType: model.pin ?? 'rgCol',
        rowType: 'rgRow',
      });
  }
}

async function verifyRenderedRecords(
  page: E2EPage,
  expected: ProjectedRow[],
  pin: GridModel['pin'],
) {
  const regular = `${SELECTORS.mainViewport} revogr-data[type="rgRow"]`;
  const pinnedViewport =
    pin === 'colPinStart'
      ? SELECTORS.pinnedStartViewport
      : SELECTORS.pinnedEndViewport;
  const pinned = pin && `${pinnedViewport} revogr-data[type="rgRow"]`;
  await expect
    .poll(
      async () => {
        const observed = await page.evaluate(
          ({ regular, pinned }) => {
            function cells(selector: string) {
              return Array.from(
                document.querySelectorAll<HTMLElement>(
                  `${selector} [data-rgcol="0"][data-rgrow]`,
                ),
                (cell) => {
                  const { top, height } = cell.getBoundingClientRect();
                  return {
                    index: Number(cell.getAttribute('data-rgrow')),
                    text: cell.textContent?.trim(),
                    top,
                    height,
                  };
                },
              );
            }
            return {
              regular: cells(regular),
              pinned: pinned ? cells(pinned) : [],
            };
          },
          { regular, pinned },
        );
        const indexes = new Set<number>();
        const pinnedByIndex = new Map(
          observed.pinned.map((cell) => [cell.index, cell]),
        );
        for (const cell of observed.regular) {
          const row = expected[cell.index];
          if (!row) {
            return { unexpectedRow: cell };
          }
          // Group headers have their own renderer.
          if (typeof row === 'string') {
            continue;
          }
          if (cell.text !== String(row.id) || indexes.has(cell.index)) {
            return { row: cell.index, actual: cell.text, expected: row.id };
          }
          indexes.add(cell.index);
          if (pin) {
            const pinnedCell = pinnedByIndex.get(cell.index);
            if (
              !pinnedCell ||
              pinnedCell.text !== row.name ||
              Math.abs(cell.top - pinnedCell.top) > 1 ||
              Math.abs(cell.height - pinnedCell.height) > 1
            ) {
              return {
                row: cell.index,
                regular: cell,
                pinned: pinnedCell,
                expectedName: row.name,
              };
            }
          }
        }
        if (indexes.size === 0) {
          return 'No rendered records';
        }
        const first = Math.min(...indexes);
        const last = Math.max(...indexes);
        for (let index = first + 1; index < last; index++) {
          const row = expected[index];
          if (typeof row !== 'string' && !indexes.has(index)) {
            return { missingRow: index, expected: row.id };
          }
        }
        return null;
      },
      {
        message:
          'Rendered records or pinned row geometry differs from the model',
      },
    )
    .toBeNull();
}

function toProjectedRow(row: Row & Record<string, unknown>): ProjectedRow {
  // The grouping row payload is public via getVisibleSource. Read only its label.
  return typeof row.id === 'number'
    ? row
    : (row['__rvgr-name'] as ProjectedRow);
}

function projectionKey(row: ProjectedRow) {
  return typeof row === 'string' ? row : rowKey(row);
}

function encodeCsvField(value: string | number, quote = false) {
  const text = String(value);
  return quote || /[",\r\n]/.test(text)
    ? `"${text.replaceAll('"', '""')}"`
    : text;
}

async function verifyExport(page: E2EPage, model: GridModel) {
  const regular = columns.filter(({ prop }) => prop !== 'name');
  const name = columns[1];
  const ordered =
    model.pin === 'colPinStart'
      ? [name, ...regular]
      : model.pin === 'colPinEnd'
        ? [...regular, name]
        : [...columns];
  const header = ordered
    .map(({ name }) => encodeCsvField(name, true))
    .join(',');
  const rows = [pinnedRow, ...model.projected()].map((row) =>
    typeof row === 'string'
      ? encodeCsvField(row)
      : ordered.map(({ prop }) => encodeCsvField(row[prop])).join(','),
  );
  expect(await getExportCsv(page)).toBe(
    `\uFEFF${[header, ...rows].join('\r\n')}`,
  );
}
