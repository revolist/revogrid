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

  test('applies right-edge navigation before returning when unpinning side columns', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const grid = document.querySelector('revo-grid')!;
      grid.columns = grid.columns.map((column, index, columns) => ({
        ...column,
        pin:
          index === 0
            ? 'colPinStart'
            : index === columns.length - 1
              ? 'colPinEnd'
              : undefined,
      }));
    });
    await expect(page.locator('revogr-viewport-scroll.colPinEnd')).toHaveCount(
      1,
    );
    await page.waitForChanges();
    const positions = await page.evaluate(
      async ([mainSelector, barSelector]) => {
        const grid = document.querySelector('revo-grid')!;
        const main = grid.querySelector(mainSelector)!;
        const bar = grid.querySelector(barSelector)!;
        grid.columns = grid.columns.map((column) => ({
          ...column,
          pin: undefined,
        }));
        await grid.scrollToCoordinate({ x: 2900 });
        return [main.scrollLeft, bar.scrollLeft];
      },
      [mainSelector, barSelector],
    );
    expect(positions).toEqual([2650, 2650]);
    await page.waitForChanges();
    expect(await scrollPositions(page)).toEqual([2650, 2650]);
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

  test('awaits both axes when a pre-render job depends on navigation', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const grid = document.querySelector('revo-grid')!;
      grid.columns = grid.columns.map((column) => ({
        ...column,
        pin: 'colPinStart',
      }));
      grid.source = Array.from({ length: 100 }, () => ({}));
      grid.rowHeaders = true;
      grid.pinnedTopSource = [{}];
      grid.pinnedBottomSource = [{}];
    });
    await expect(page.locator(mainSelector)).toHaveCount(0);
    const positions = await page.evaluate(
      async ([mainSelector, barSelector]) => {
        const grid = document.querySelector('revo-grid')!;
        grid.columns = grid.columns.map((column) => ({
          ...column,
          pin: undefined,
        }));
        const horizontal = grid.scrollToCoordinate({ x: 1800 });
        const vertical = grid.scrollToCoordinate({ x: undefined, y: 1200 });
        const positions = Promise.all([horizontal, vertical]).then(() => {
          const main = grid.querySelector(mainSelector);
          return [
            main?.scrollLeft,
            grid.querySelector(barSelector)?.scrollLeft,
            main?.querySelector('.vertical-inner')?.scrollTop,
            grid.querySelector('revogr-scroll-virtual.vertical')?.scrollTop,
          ];
        });
        grid.addEventListener(
          'beforegridrender',
          () => grid.jobsBeforeRender.push(positions),
          { once: true },
        );
        return positions;
      },
      [mainSelector, barSelector],
    );
    expect(positions).toEqual([1800, 1800, 1200, 1200]);
  });

  test('mounts the scroll surfaces for navigation started by a waiting job', async ({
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
    await page.evaluate(() =>
      document
        .querySelector('revo-grid')!
        .setCellsFocus({ x: 0, y: 0 }, { x: 0, y: 0 }, 'colPinStart'),
    );
    await page.waitForChanges();
    const position = await page.evaluate(async (mainSelector) => {
      const grid = document.querySelector('revo-grid')!;
      let completedRenders = 0;
      grid.addEventListener('aftergridrender', () => completedRenders++);
      let finish!: () => void;
      const unrelatedJob = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const beforeRender = new Promise<void>((resolve) => {
        grid.addEventListener(
          'beforegridrender',
          () => {
            grid.jobsBeforeRender.push(unrelatedJob);
            resolve();
          },
          { once: true },
        );
      });
      grid.readonly = true;
      await beforeRender;
      grid.columns = grid.columns.map((column) => ({
        ...column,
        pin: undefined,
      }));
      await grid.scrollToCoordinate({ x: 1800 });
      const main = grid.querySelector(mainSelector);
      const result = {
        x: main?.scrollLeft,
        cells: main?.querySelectorAll('.rgCell, .rgHeaderCell').length,
        completedRenders,
      };
      finish();
      return result;
    }, mainSelector);
    expect(position).toEqual({ x: 1800, cells: 0, completedRenders: 0 });
    await expect(page.locator(`${mainSelector} .rgCell`).first()).toBeVisible();
    await page.waitForChanges();
    expect(await scrollPositions(page)).toEqual([1800, 1800]);
  });

  for (const clearFocus of [false, true]) {
    test(`keeps ${clearFocus ? 'focus cleared' : 'newer focus'} after a held render job finishes`, async ({
      page,
    }) => {
      await page.evaluate(() => {
        const grid = document.querySelector('revo-grid')!;
        grid.source = Array.from({ length: 30 }, () => ({}));
        grid.columns = grid.columns.map((column) => ({
          ...column,
          pin: 'colPinStart',
        }));
      });
      await expect(page.locator(mainSelector)).toHaveCount(0);
      await page.waitForChanges();

      const focus = await page.evaluate(async (clearFocus) => {
        const grid = document.querySelector('revo-grid')!;
        const pinned = { x: 0, y: 0 };
        await grid.setCellsFocus(pinned, pinned, 'colPinStart');
        const before = await grid.getFocused();

        let release!: () => void;
        const job = new Promise<void>((resolve) => {
          release = resolve;
        });
        grid.addEventListener(
          'beforegridrender',
          () => grid.jobsBeforeRender.push(job),
          {
            once: true,
          },
        );
        grid.columns = grid.columns.map((column) => ({
          ...column,
          pin: undefined,
        }));
        await grid.scrollToCoordinate({ x: 1800, y: 300 });
        if (clearFocus) {
          await grid.clearFocus();
        } else {
          const main = { x: 20, y: 10 };
          await grid.setCellsFocus(main, main);
        }
        const during = await grid.getFocused();
        const rendered = new Promise<void>((resolve) => {
          grid.addEventListener('aftergridrender', () => resolve(), {
            once: true,
          });
        });
        release();
        await rendered;
        return { before, during, after: await grid.getFocused() };
      }, clearFocus);
      const newerFocus = clearFocus
        ? null
        : {
            colType: 'rgCol',
            column: { prop: 'c20' },
            cell: { x: 20, y: 10 },
          };
      expect(focus).toMatchObject({
        before: {
          colType: 'colPinStart',
          column: { prop: 'c0' },
          cell: { x: 0, y: 0 },
        },
        during: newerFocus,
        after: newerFocus,
      });
    });
  }

  test('completes navigation added by a data hook during the first pane render', async ({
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
    const x = await page.evaluate(async (mainSelector) => {
      const grid = document.querySelector('revo-grid')!;
      const position = new Promise<number | undefined>((resolve) => {
        const onDataRender = (event: Event) => {
          const { colType, rowType } = (event as CustomEvent).detail;
          if (colType !== 'rgCol' || rowType !== 'rgRow') return;
          grid.removeEventListener('beforedatarender', onDataRender);
          const navigation = grid.scrollToCoordinate({ x: 1800 });
          grid.jobsBeforeRender.push(navigation);
          void navigation.then(() =>
            resolve(grid.querySelector(mainSelector)?.scrollLeft),
          );
        };
        grid.addEventListener('beforedatarender', onDataRender);
      });
      grid.columns = grid.columns.map((column) => ({
        ...column,
        pin: undefined,
      }));
      return position;
    }, mainSelector);
    expect(x).toBe(1800);
  });

  test('renders pane data when a data hook job finishes before measurement', async ({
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

    const position = await page.evaluate(async (mainSelector) => {
      const grid = document.querySelector('revo-grid')!;
      let paneMeasured = false;
      grid.addEventListener('resizeviewport', (event) => {
        if (
          (event.target as Element).matches(mainSelector) &&
          (event as CustomEvent).detail.dimension === 'rgRow'
        ) {
          paneMeasured = true;
        }
      });
      const navigation = new Promise<{
        jobFinishedBeforeMeasurement: boolean;
        scrollLeft?: number;
      }>((resolve) => {
        const onDataRender = (event: Event) => {
          const { colType, rowType } = (event as CustomEvent).detail;
          if (colType !== 'rgCol' || rowType !== 'rgRow') return;
          grid.removeEventListener('beforedatarender', onDataRender);
          const scroll = grid.scrollToCoordinate({ x: 1800 });
          const job = new Promise<boolean>((finish) => {
            setTimeout(() => finish(!paneMeasured), 0);
          });
          grid.jobsBeforeRender.push(job);
          void Promise.all([scroll, job]).then(
            ([, jobFinishedBeforeMeasurement]) => {
              resolve({
                jobFinishedBeforeMeasurement,
                scrollLeft: grid.querySelector(mainSelector)?.scrollLeft,
              });
            },
          );
        };
        grid.addEventListener('beforedatarender', onDataRender);
      });
      grid.columns = grid.columns.map((column) => ({
        ...column,
        pin: undefined,
      }));
      return navigation;
    }, mainSelector);

    expect(position).toEqual({
      jobFinishedBeforeMeasurement: true,
      scrollLeft: 1800,
    });
    await expect(page.locator(`${mainSelector} .rgCell`).first()).toBeVisible();
  });

  test('keeps waiting for a job added by the pane data hook without navigation', async ({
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
    const cells = await page.evaluate(async (mainSelector) => {
      const grid = document.querySelector('revo-grid')!;
      let release!: () => void;
      const job = new Promise<void>((resolve) => {
        release = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        const onDataRender = (event: Event) => {
          const { colType, rowType } = (event as CustomEvent).detail;
          if (colType !== 'rgCol' || rowType !== 'rgRow') return;
          grid.removeEventListener('beforedatarender', onDataRender);
          grid.jobsBeforeRender.push(job);
          resolve();
        };
        grid.addEventListener('beforedatarender', onDataRender);
      });
      grid.columns = grid.columns.map((column) => ({
        ...column,
        pin: undefined,
      }));
      await gate;
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      const cells = grid.querySelectorAll(`${mainSelector} .rgCell`).length;
      release();
      return cells;
    }, mainSelector);
    expect(cells).toBe(0);
    await expect(page.locator(`${mainSelector} .rgCell`).first()).toBeVisible();
  });

  test('reaches the new vertical scroll limit while a render job is held', async ({
    page,
  }) => {
    await page.evaluate((columns) => {
      const grid = document.querySelector('revo-grid')!;
      grid.style.width = '700px';
      grid.style.height = '340px';
      grid.rowHeaders = { size: 60 };
      grid.rowSize = 36;
      grid.source = Array.from({ length: 100 }, () => ({}));
      grid.pinnedTopSource = [{}, {}];
      grid.pinnedBottomSource = [{}];
      grid.rowDefinitions = [
        { type: 'rowPinStart', index: 0, size: 57 },
        { type: 'rowPinEnd', index: 0, size: 71 },
      ];
      grid.columns = [
        {
          name: 'Outer',
          children: [
            {
              name: 'Inner',
              children: columns.map((column) => ({
                ...column,
                pin: 'colPinStart',
              })),
            },
          ],
        },
      ];
    }, columns);
    await expect(page.locator(mainSelector)).toHaveCount(0);
    await page.waitForChanges();
    const panes = await page.evaluate(
      async ({ columns, mainSelector }) => {
        const grid = document.querySelector('revo-grid')!;
        let release!: () => void;
        const job = new Promise<void>((resolve) => {
          release = resolve;
        });
        grid.addEventListener(
          'beforegridrender',
          () => grid.jobsBeforeRender.push(job),
          {
            once: true,
          },
        );
        grid.columns = [
          { name: 'Outer', children: [{ name: 'Inner', children: columns }] },
        ];
        await grid.scrollToCoordinate({ x: 1800, y: 99_999 });
        const panes = [mainSelector, 'revogr-row-headers'].map((selector) => {
          const inner = grid.querySelector(`${selector} .vertical-inner`)!;
          return {
            y: inner.scrollTop,
            max: inner.scrollHeight - inner.clientHeight,
          };
        });
        release();
        return panes;
      },
      { columns, mainSelector },
    );
    expect(panes[0].max).toBeGreaterThan(0);
    expect(panes).toEqual(
      Array(2).fill({ y: panes[0].max, max: panes[0].max }),
    );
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

  for (const y of [undefined, 300]) {
    test(`keeps unpublished vertical input when mounting a pane with ${y === undefined ? 'horizontal' : 'two-axis'} navigation`, async ({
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
      const result = await page.evaluate(
        async ({ mainSelector, barSelector, y }) => {
          const grid = document.querySelector('revo-grid')!;
          await grid.scrollToCoordinate({ y: 100 });
          const vertical = grid.querySelector(
            'revogr-scroll-virtual.vertical',
          )!;
          let accepted = false;
          let published = false;
          let publishedAtMeasurement: boolean | undefined;
          vertical.addEventListener('scrollvirtual', (event) => {
            if (event.detail.coordinate === 150) accepted = true;
          });
          grid.addEventListener('viewportscroll', (event) => {
            if (
              event.detail.dimension === 'rgRow' &&
              event.detail.coordinate === 150
            ) {
              published = true;
            }
          });
          const onResize = (event: Event) => {
            if (
              !(event.target as Element).matches(mainSelector) ||
              (event as CustomEvent).detail.dimension !== 'rgRow'
            )
              return;
            grid.removeEventListener('resizeviewport', onResize, true);
            vertical.scrollTop = 150;
            // Let the browser deliver the offset after measurement.
            publishedAtMeasurement = published;
          };
          grid.addEventListener('resizeviewport', onResize, true);
          grid.columns = grid.columns.map((column) => ({
            ...column,
            pin: undefined,
          }));
          await grid.scrollToCoordinate({ x: 1800, y });
          const main = grid.querySelector(mainSelector);
          return {
            accepted,
            publishedAtMeasurement,
            positions: [
              main?.scrollLeft,
              grid.querySelector(barSelector)?.scrollLeft,
              main?.querySelector('.vertical-inner')?.scrollTop,
              vertical.scrollTop,
            ],
          };
        },
        { mainSelector, barSelector, y },
      );
      expect(result).toEqual({
        accepted: true,
        publishedAtMeasurement: false,
        positions: [1800, 1800, 150, 150],
      });
    });
  }

  test('keeps pane navigation newer than queued vertical feedback', async ({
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
    const positions = await page.evaluate(async (mainSelector) => {
      const grid = document.querySelector('revo-grid')!;
      const vertical = grid.querySelector('revogr-scroll-virtual.vertical')!;
      await grid.scrollToCoordinate({ y: 100 });
      vertical.scrollTop = 150;
      grid.columns = grid.columns.map((column) => ({
        ...column,
        pin: undefined,
      }));
      await grid.scrollToCoordinate({ x: 1800, y: 300 });
      return [
        grid.querySelector(mainSelector)?.querySelector('.vertical-inner')
          ?.scrollTop,
        vertical.scrollTop,
      ];
    }, mainSelector);
    expect(positions).toEqual([300, 300]);
  });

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
