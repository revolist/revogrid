import { expect, type Locator } from '@playwright/test';
import { test, type E2EPage } from '@stencil/playwright';
import {
  SELECTORS,
  callGridMethod,
  dataCell,
  mountGrid,
  pinnedEndCell,
  pinnedStartCell,
} from './helpers';

async function expectVisibleCell(cell: Locator, text: string) {
  await expect(cell).toHaveText(text);
  await expect
    .poll(() =>
      cell.evaluate((element) => {
        const viewport = element.closest('revogr-viewport-scroll');
        const body = element.closest('.vertical-inner');
        if (!viewport || !body) return false;
        const cell = element.getBoundingClientRect();
        const pane = viewport.getBoundingClientRect();
        const rows = body.getBoundingClientRect();
        const left = Math.max(cell.left, pane.left + viewport.clientLeft, 0);
        const right = Math.min(
          cell.right,
          pane.left + viewport.clientLeft + viewport.clientWidth,
          window.innerWidth,
        );
        const top = Math.max(cell.top, rows.top + body.clientTop, 0);
        const bottom = Math.min(
          cell.bottom,
          rows.top + body.clientTop + body.clientHeight,
          window.innerHeight,
        );
        if (left >= right || top >= bottom) return false;
        const hit = document.elementFromPoint(
          (left + right) / 2,
          (top + bottom) / 2,
        );
        return !!hit && (hit === element || element.contains(hit));
      }),
    )
    .toBe(true);
}

async function expectRenderedValues(page: E2EPage) {
  expect(
    await page
      .locator(`${SELECTORS.grid} revogr-data[type="rgRow"] .rgCell`)
      .evaluateAll((cells) => {
        return cells.flatMap((cell) => {
          const row = Number(cell.getAttribute('data-rgRow'));
          const localColumn = Number(cell.getAttribute('data-rgCol'));
          const pane = cell.closest('revogr-viewport-scroll');
          const pinned = !!cell
            .closest('revo-grid')
            ?.querySelector('revogr-viewport-scroll.colPinStart');
          const column = pane?.classList.contains('colPinEnd')
            ? 499
            : pane?.classList.contains('colPinStart')
              ? 0
              : localColumn + (pinned ? 1 : 0);
          const expected = String(row * 500 + column);
          return cell.textContent === expected
            ? []
            : [{ row, column, expected, actual: cell.textContent }];
        });
      }),
  ).toEqual([]);
}

test('completes navigation through repeated pin and unpin changes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1880, height: 660 });
  await mountGrid(
    page,
    {
      columns: [{ prop: 'c0', size: 120 }],
      source: [{ c0: 0 }],
      width: 1880,
      height: 660,
      rowSize: 28,
      colSize: 120,
    },
    'body { margin: 0; }',
  );
  await page.evaluate(() => {
    const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
    grid.columns = Array.from({ length: 500 }, (_, col) => ({
      prop: `c${col}`,
      size: 120,
    }));
    grid.source = Array.from({ length: 1000 }, (_, row) =>
      Object.fromEntries(
        Array.from({ length: 500 }, (_, col) => [`c${col}`, row * 500 + col]),
      ),
    );
  });
  await page.waitForChanges();
  await callGridMethod(page, 'scrollToCoordinate', {
    x: 499 * 120,
    y: 999 * 28,
  });
  await expectVisibleCell(dataCell(page, 999, 499), '499999');

  for (let cycle = 0; cycle < 3; cycle++) {
    const origin = await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      await grid.clearFocus();
      const resized = new Promise<void>((resolve) => {
        const onResize = (event: Event) => {
          const target = event.target as HTMLRevogrViewportScrollElement;
          const { dimension, size } = (event as CustomEvent).detail;
          if (
            target.colType === 'rgCol' &&
            dimension === 'rgCol' &&
            Math.abs(size - target.clientWidth) <= 1 &&
            grid.querySelectorAll(
              'revogr-viewport-scroll.colPinStart, revogr-viewport-scroll.colPinEnd',
            ).length === 2
          ) {
            grid.removeEventListener('resizeviewport', onResize);
            resolve();
          }
        };
        grid.addEventListener('resizeviewport', onResize);
      });
      grid.columns = grid.columns.map((column, index) => ({
        ...column,
        pin:
          index === 0 ? 'colPinStart' : index === 499 ? 'colPinEnd' : undefined,
      }));
      // No resize wait before either navigation. The public promise must cover
      // the physical writes, and later pane feedback must retain their result.
      await grid.scrollToCoordinate({ x: 0, y: 0 });
      const middle = grid.querySelector<HTMLElement>(
        'revogr-viewport-scroll.rgCol',
      )!;
      const origin = {
        x: middle.scrollLeft,
        y: middle.querySelector('.vertical-inner')!.scrollTop,
        scrollbar: grid.querySelector('revogr-scroll-virtual.horizontal')!
          .scrollLeft,
      };
      await grid.scrollToCoordinate({ x: 249 * 120, y: 500 * 28 });
      await resized;
      return origin;
    });
    expect(origin).toEqual({ x: 0, y: 0, scrollbar: 0 });
    await page.waitForChanges();
    await expectVisibleCell(dataCell(page, 500, 249), '250250');
    await expectVisibleCell(pinnedStartCell(page, 500, 0), '250000');
    await expectVisibleCell(pinnedEndCell(page, 500, 0), '250499');
    await expectRenderedValues(page);

    await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      await grid.clearFocus();
      const resized = new Promise<void>((resolve) => {
        const onResize = (event: Event) => {
          const target = event.target as HTMLRevogrViewportScrollElement;
          const { dimension, size } = (event as CustomEvent).detail;
          if (
            target.colType === 'rgCol' &&
            dimension === 'rgCol' &&
            Math.abs(size - target.clientWidth) <= 1 &&
            !grid.querySelector(
              'revogr-viewport-scroll.colPinStart, revogr-viewport-scroll.colPinEnd',
            )
          ) {
            grid.removeEventListener('resizeviewport', onResize);
            resolve();
          }
        };
        grid.addEventListener('resizeviewport', onResize);
      });
      grid.columns = grid.columns.map((column) => ({
        ...column,
        pin: undefined,
      }));
      await grid.scrollToCoordinate({ x: 499 * 120, y: 999 * 28 });
      await resized;
    });
    await page.waitForChanges();
    await expectVisibleCell(dataCell(page, 999, 499), '499999');
    await expectRenderedValues(page);
  }
});
