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

for (const rowCount of [1_000, 10_000]) {
  test(`completes navigation through repeated pin and unpin changes (${rowCount} rows)`, async ({
    page,
  }) => {
    const lastRow = rowCount - 1;
    const middleRow = rowCount / 2;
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
    await page.evaluate((rows) => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      grid.columns = Array.from({ length: 500 }, (_, col) => ({
        prop: `c${col}`,
        size: 120,
      }));
      grid.source = Array.from({ length: rows }, (_, row) =>
        Object.fromEntries(
          Array.from({ length: 500 }, (_, col) => [`c${col}`, row * 500 + col]),
        ),
      );
    }, rowCount);
    await page.waitForChanges();
    await callGridMethod(page, 'scrollToCoordinate', {
      x: 499 * 120,
      y: lastRow * 28,
    });
    await expectVisibleCell(
      dataCell(page, lastRow, 499),
      String(rowCount * 500 - 1),
    );

    for (let cycle = 0; cycle < 3; cycle++) {
      const origin = await page.evaluate(async (row) => {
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
            index === 0
              ? 'colPinStart'
              : index === 499
                ? 'colPinEnd'
                : undefined,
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
        // Separate awaited calls reproduce delayed resize reconciliation between
        // row completion and the pending horizontal write.
        await grid.scrollToRow(row);
        await grid.scrollToColumnIndex(249);
        await resized;
        return origin;
      }, middleRow);
      expect(origin).toEqual({ x: 0, y: 0, scrollbar: 0 });
      await page.waitForChanges();
      await expectVisibleCell(
        dataCell(page, middleRow, 249),
        String(middleRow * 500 + 250),
      );
      await expectVisibleCell(
        pinnedStartCell(page, middleRow, 0),
        String(middleRow * 500),
      );
      await expectVisibleCell(
        pinnedEndCell(page, middleRow, 0),
        String(middleRow * 500 + 499),
      );
      await expectRenderedValues(page);

      await page.evaluate(async (row) => {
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
        await grid.scrollToCoordinate({ x: 499 * 120, y: row * 28 });
        await resized;
      }, lastRow);
      await page.waitForChanges();
      await expectVisibleCell(
        dataCell(page, lastRow, 499),
        String(rowCount * 500 - 1),
      );
      await expectRenderedValues(page);
    }
  });
}

test.describe('horizontal navigation and native feedback', () => {
  const columns = Array.from({ length: 30 }, (_, index) => ({
    prop: `c${index}`,
    size: 100,
  }));
  const mainSelector = 'revogr-viewport-scroll.rgCol';
  const barSelector = 'revogr-scroll-virtual.horizontal';

  async function scrollPositions(page: E2EPage) {
    return await page.evaluate(
      ([main, bar]) => [
        document.querySelector(main)?.scrollLeft,
        document.querySelector(bar)?.scrollLeft,
      ],
      [mainSelector, barSelector],
    );
  }

  test.beforeEach(async ({ page }) => {
    await mountGrid(page, { columns, source: [{}], width: 350, height: 300 });
  });

  for (const selector of [mainSelector, barSelector]) {
    test(`keeps navigation newer than queued feedback from ${selector}`, async ({
      page,
    }) => {
      await page.evaluate(async (selector) => {
        const grid = document.querySelector('revo-grid')!;
        await grid.scrollToCoordinate({ x: 0 });
        grid.querySelector(selector)!.scrollLeft = 100;
        await grid.scrollToCoordinate({ x: 300 });
      }, selector);
      expect(await scrollPositions(page)).toEqual([300, 300]);
    });
  }

  test('applies navigation when widening the grid at the scroll limit', async ({
    page,
  }) => {
    await page.evaluate(async (mainSelector) => {
      const grid = document.querySelector('revo-grid')!;
      const main = grid.querySelector(mainSelector)!;
      await grid.scrollToCoordinate({ x: main.scrollWidth });
      grid.style.width = '650px';
      await grid.scrollToCoordinate({ x: 300 });
    }, mainSelector);
    expect(await scrollPositions(page)).toEqual([300, 300]);
  });

  test('applies navigation to the newly mounted pane after unpinning every column', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const grid = document.querySelector('revo-grid')!;
      grid.columns = grid.columns.map((column) => ({
        ...column,
        pin: 'colPinStart',
      }));
    });
    await expect(page.locator(mainSelector)).toHaveCount(0);
    await page.evaluate(async () => {
      const grid = document.querySelector('revo-grid')!;
      grid.columns = grid.columns.map((column) => ({
        ...column,
        pin: undefined,
      }));
      await grid.scrollToCoordinate({ x: 1800 });
    });
    expect(await scrollPositions(page)).toEqual([1800, 1800]);
  });

  test('replays navigation when a pre-render job depends on the navigation promise', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const grid = document.querySelector('revo-grid')!;
      grid.columns = grid.columns.map((column) => ({
        ...column,
        pin: 'colPinStart',
      }));
      grid.source = Array.from({ length: 100 }, () => ({}));
    });
    await expect(page.locator(mainSelector)).toHaveCount(0);
    await page.evaluate(async () => {
      const grid = document.querySelector('revo-grid')!;
      grid.columns = grid.columns.map((column) => ({
        ...column,
        pin: undefined,
      }));
      const horizontal = grid.scrollToCoordinate({ x: 1800 });
      const vertical = grid.scrollToCoordinate({ x: undefined, y: 1200 });
      grid.addEventListener(
        'beforegridrender',
        () => grid.jobsBeforeRender.push(horizontal, vertical),
        { once: true },
      );
      await Promise.all([horizontal, vertical]);
    });
    await expect.poll(() => scrollPositions(page)).toEqual([1800, 1800]);
    await expect
      .poll(() =>
        page
          .locator('revogr-scroll-virtual.vertical')
          .evaluate((bar) => bar.scrollTop),
      )
      .toBe(1200);
  });

  test('keeps navigation and newer native input responsive while a pin render waits on another job', async ({
    page,
  }) => {
    const position = await page.evaluate(async () => {
      const grid = document.querySelector('revo-grid')!;
      const main = grid.querySelector('revogr-viewport-scroll.rgCol')!;
      const bar = grid.querySelector('revogr-scroll-virtual.horizontal')!;
      let release!: () => void;
      const job = new Promise<void>((resolve) => {
        release = resolve;
      });
      grid.addEventListener(
        'beforegridrender',
        () => grid.jobsBeforeRender.push(job),
        { once: true },
      );
      grid.columns = grid.columns.map((column, index) => ({
        ...column,
        pin: index === 29 ? 'colPinEnd' : undefined,
      }));
      await grid.scrollToCoordinate({ x: 400 });
      const applied = main.scrollLeft;
      const userScroll = new Promise<void>((resolve) => {
        const onScroll = (event: Event) => {
          const { dimension, coordinate } = (event as CustomEvent).detail;
          if (dimension !== 'rgCol' || coordinate !== 150) return;
          grid.removeEventListener('viewportscroll', onScroll);
          resolve();
        };
        grid.addEventListener('viewportscroll', onScroll);
      });
      bar.scrollLeft = 150;
      await userScroll;
      release();
      return applied;
    });
    expect(position).toBe(400);
    await expect(page.locator('revogr-viewport-scroll.colPinEnd')).toHaveCount(
      1,
    );
    expect(await scrollPositions(page)).toEqual([150, 150]);
  });

  for (const nativeInput of [false, true]) {
    test(`restores vertical scroll on a newly mounted pane with ${nativeInput ? 'newer native input' : 'resize feedback'}`, async ({
      page,
    }) => {
      await page.evaluate(() => {
        const grid = document.querySelector('revo-grid')!;
        grid.source = Array.from({ length: 100 }, () => ({}));
        grid.columns = grid.columns.map((column) => ({
          ...column,
          pin: 'colPinStart',
        }));
      });
      await expect(page.locator(mainSelector)).toHaveCount(0);
      const release = await page.evaluateHandle(async (nativeInput) => {
        const grid = document.querySelector('revo-grid')!;
        await grid.scrollToCoordinate({ y: 100 });
        let release!: () => void;
        grid.jobsBeforeRender = [
          new Promise<void>((resolve) => {
            release = resolve;
          }),
        ];
        grid.columns = grid.columns.map((column) => ({
          ...column,
          pin: undefined,
        }));
        await grid.scrollToCoordinate({ x: 1800, y: 300 });
        if (nativeInput) {
          grid.querySelector('revogr-scroll-virtual.vertical')!.scrollTop = 150;
          return release;
        }
        await new Promise<void>((resolve) => {
          const onResize = (event: Event) => {
            const { dimension, size } = (event as CustomEvent).detail;
            if (dimension !== 'rgRow' || size <= 300) return;
            grid.removeEventListener('resizeviewport', onResize);
            resolve();
          };
          grid.addEventListener('resizeviewport', onResize);
          grid.style.height = '400px';
        });
        return release;
      }, nativeInput);
      if (nativeInput) {
        await expect
          .poll(() =>
            page
              .locator('revogr-viewport-scroll.colPinStart .vertical-inner')
              .evaluate((pane) => pane.scrollTop),
          )
          .toBe(150);
      }
      await release.evaluate((finish) => finish());
      await release.dispose();
      await expect.poll(() => scrollPositions(page)).toEqual([1800, 1800]);
      await expect
        .poll(() =>
          page.evaluate(
            (mainSelector) => [
              document
                .querySelector(mainSelector)
                ?.querySelector('.vertical-inner')?.scrollTop,
              document.querySelector('revogr-scroll-virtual.vertical')
                ?.scrollTop,
            ],
            mainSelector,
          ),
        )
        .toEqual(nativeInput ? [150, 150] : [300, 300]);
    });
  }

  test('accepts newer native input after growing the scroll range without a clamp', async ({
    page,
  }) => {
    await page.evaluate(async (barSelector) => {
      const grid = document.querySelector('revo-grid')!;
      const bar = grid.querySelector(barSelector)!;
      await grid.scrollToCoordinate({ x: 100 });
      const initialWidth = bar.scrollWidth;
      await new Promise<void>((resolve) => {
        const observer = new ResizeObserver(async () => {
          if (bar.scrollWidth <= initialWidth) return;
          observer.disconnect();
          const navigation = grid.scrollToCoordinate({ x: 300 });
          // Let navigation enqueue its frame before the native offset changes.
          await Promise.resolve();
          await Promise.resolve();
          bar.scrollLeft = 150;
          await navigation;
          resolve();
        });
        observer.observe(bar.firstElementChild!);
        grid.columns = [
          ...grid.columns,
          ...grid.columns.map((column) => ({
            ...column,
            prop: `extra-${column.prop}`,
          })),
        ];
      });
    }, barSelector);
    await expect.poll(() => scrollPositions(page)).toEqual([150, 150]);
  });
});
