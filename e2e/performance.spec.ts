import { expect, type TestInfo } from '@playwright/test';
import { test } from '@stencil/playwright';
import {
  dataCell,
  getVisibleSource,
  mainDataRows,
  mountGrid,
  SELECTORS,
  setCellsFocus,
} from './helpers';

const benchmark = process.env.REVOGRID_PERF === '1';

async function report(
  testInfo: TestInfo,
  metric: string,
  samplesMs: number[],
  budgetMs: number,
) {
  expect(
    samplesMs.every((sample) => Number.isFinite(sample) && sample >= 0),
  ).toBe(true);
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const medianMs = sorted[Math.floor(sorted.length / 2)];
  const p95Ms = sorted[Math.ceil(sorted.length * 0.95) - 1];
  await testInfo.attach(metric, {
    contentType: 'application/json',
    body: JSON.stringify({ metric, samplesMs, medianMs, p95Ms, budgetMs }),
  });
  if (benchmark) {
    expect(p95Ms, metric).toBeLessThan(budgetMs);
  }
}

test.describe('performance regressions', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Chromium performance baseline',
  );
  test.describe.configure({ timeout: 60_000 });

  for (const [rowCount, columnCount] of benchmark
    ? [
        [100_000, 30],
        [1_000_000, 30],
        [2_000, 10_000],
      ]
    : [[100_000, 1000]]) {
    test(`bounds mount and scroll work for ${rowCount} rows and ${columnCount} columns`, async ({
      page,
    }, testInfo) => {
      await mountGrid(page, {
        columns: [{ prop: 'id' }],
        source: [],
        rowSize: 24,
      });
      const grid = page.locator(SELECTORS.grid);
      const session = benchmark
        ? await page.context().newCDPSession(page)
        : null;
      if (session) {
        await session.send('HeapProfiler.collectGarbage');
      }
      const heapBefore =
        session && (await session.send('Runtime.getHeapUsage')).usedSize;
      const mountMs = await grid.evaluate(
        async (grid: HTMLRevoGridElement, { rowCount, columnCount }) => {
          const source = Array.from({ length: rowCount }, (_, id) => ({ id }));
          const columns = Array.from({ length: columnCount }, (_, column) => ({
            prop: column === 0 ? 'id' : `value${column}`,
            size: 96,
          }));
          const start = performance.now();
          grid.columns = columns;
          grid.source = source;
          // Wait for the new grid and its data view to paint.
          while (!grid.querySelector('[data-rgrow="1"][data-rgcol="1"]')) {
            await new Promise(requestAnimationFrame);
          }
          await new Promise(requestAnimationFrame);
          return performance.now() - start;
        },
        { rowCount, columnCount },
      );
      await expect(dataCell(page, 0, 0)).toHaveText('0');
      await expect(mainDataRows(page).nth(24)).toHaveCount(0);
      await report(
        testInfo,
        'mount-ms',
        [mountMs],
        rowCount === 1_000_000 ? 1000 : 500,
      );
      if (session && heapBefore !== null) {
        await session.send('HeapProfiler.collectGarbage');
        const { usedSize } = await session.send('Runtime.getHeapUsage');
        await session.detach();
        const retainedBytes = Math.max(0, usedSize - heapBefore);
        const budgetBytes = 32 * 1024 ** 2 + 96 * rowCount + 1024 * columnCount;
        await testInfo.attach('loaded-js-heap-bytes', {
          contentType: 'application/json',
          body: JSON.stringify({
            heapBefore,
            usedSize,
            retainedBytes,
            budgetBytes,
          }),
        });
        expect(
          retainedBytes,
          'retained JS heap with the dataset loaded',
        ).toBeLessThan(budgetBytes);
      }
      await page.waitForChanges();
      const scroll = await grid.evaluate(
        async (grid: HTMLRevoGridElement, { rowCount, columnCount }) => {
          const columns = [0, Math.floor(columnCount / 3), columnCount - 1];
          const rows = [0, Math.floor(rowCount / 3), rowCount - 1];
          const scrollMs: number[] = [];
          let maxCells = grid.querySelectorAll('revogr-data .rgCell').length;
          // The mounted origin has already been checked. Sending a redundant
          // origin scroll can enqueue native events before the first sample.
          for (let step = 1; step <= 12; step++) {
            const index = step % rows.length;
            const row = rows[index];
            const column = columns[index];
            const selector = `[data-rgrow="${row}"][data-rgcol="${column}"]`;
            const start = performance.now();
            await grid.scrollToCoordinate({ x: column * 96, y: row * 24 });
            while (!grid.querySelector(selector)) {
              if (performance.now() - start > 2000) {
                throw new Error(
                  `Scroll did not render row ${row}, column ${column} at step ${step}`,
                );
              }
              await new Promise(requestAnimationFrame);
            }
            await new Promise(requestAnimationFrame);
            scrollMs.push(performance.now() - start);
            maxCells = Math.max(
              maxCells,
              grid.querySelectorAll('revogr-data .rgCell').length,
            );
          }
          return { scrollMs, maxCells };
        },
        { rowCount, columnCount },
      );
      expect(scroll.maxCells).toBeGreaterThan(0);
      expect(scroll.maxCells).toBeLessThanOrEqual(360);
      await report(testInfo, 'scroll-to-painted-cell-ms', scroll.scrollMs, 200);
    });
  }

  test('bounds frame time and DOM size during continuous native scrolling', async ({
    page,
  }, testInfo) => {
    await mountGrid(page, {
      columns: [{ prop: 'id' }],
      source: [],
      rowSize: 24,
    });
    const grid = page.locator(SELECTORS.grid);
    await grid.evaluate((grid: HTMLRevoGridElement) => {
      grid.source = Array.from({ length: 10_000 }, (_, id) => ({ id }));
    });
    await expect(dataCell(page, 0, 0)).toHaveText('0');
    const nativeScroll = page.locator(
      `${SELECTORS.mainViewport} .vertical-inner`,
    );
    const { frameMs, maxCells } = await nativeScroll.evaluate(
      async (viewport, frameCount) => {
        const frameMs: number[] = [];
        let maxCells = 0;
        let lastFrame = await new Promise<number>(requestAnimationFrame);
        for (let frame = 0; frame < frameCount; frame++) {
          viewport.scrollTop += 96;
          const now = await new Promise<number>(requestAnimationFrame);
          frameMs.push(now - lastFrame);
          lastFrame = now;
          maxCells = Math.max(
            maxCells,
            viewport.querySelectorAll('revogr-data .rgCell').length,
          );
        }
        return { frameMs, maxCells };
      },
      benchmark ? 120 : 24,
    );
    await expect(dataCell(page, 0, 0)).toHaveCount(0);
    expect(maxCells).toBeGreaterThan(0);
    expect(maxCells).toBeLessThanOrEqual(24);
    await report(testInfo, 'native-scroll-frame-ms', frameMs.slice(4), 85);
  });

  test('bounds bulk transformations and keeps the rendered window small', async ({
    page,
  }, testInfo) => {
    const rowCount = benchmark ? 100_000 : 10_000;
    await mountGrid(page, {
      columns: [
        { prop: 'id', sortable: true },
        { prop: 'team', filter: true },
      ],
      source: [],
      filter: true,
    });
    const grid = page.locator(SELECTORS.grid);
    await grid.evaluate((grid: HTMLRevoGridElement, count) => {
      grid.source = Array.from({ length: count }, (_, id) => ({
        id: count - id - 1,
        team: id % 2 === 0 ? 'North' : 'South',
      }));
    }, rowCount);
    await expect(dataCell(page, 0, 0)).toHaveText(String(rowCount - 1));

    const data = await grid.evaluate(
      async (grid: HTMLRevoGridElement, rowCount) => {
        const elapsed = async (
          target: string,
          operation: () => void | Promise<unknown>,
        ) => {
          const start = performance.now();
          await operation();
          while (
            grid
              .querySelector('[data-rgrow="0"][data-rgcol="0"]')
              ?.textContent?.trim() !== target
          ) {
            await new Promise(requestAnimationFrame);
          }
          return performance.now() - start;
        };
        const sorting: number[] = [];
        const filtering: number[] = [];
        for (let run = 0; run < 4; run++) {
          const order = run % 2 === 0 ? 'asc' : 'desc';
          const firstId = order === 'asc' ? 0 : rowCount - 1;
          const team = order === 'asc' ? 'North' : 'South';
          const sortMs = await elapsed(String(firstId), () =>
            grid.updateColumnSorting({ prop: 'id' }, order, false),
          );
          const filterMs = await elapsed(
            String(order === 'asc' ? 1 : rowCount - 2),
            () => {
              grid.filter = {
                collection: { team: { type: 'eq', value: team } },
              };
            },
          );
          if ((await grid.getVisibleSource()).length !== rowCount / 2) {
            throw new Error(
              'Filtering did not project exactly half the input rows',
            );
          }
          if (run > 0) {
            sorting.push(sortMs);
            filtering.push(filterMs);
          }
          await elapsed(String(firstId), () => {
            grid.filter = false;
          });
        }
        return { sorting, filtering };
      },
      rowCount,
    );
    await expect(mainDataRows(page).nth(24)).toHaveCount(0);
    await report(testInfo, 'sort-ms', data.sorting, 450);
    await report(testInfo, 'filter-ms', data.filtering, 350);
  });

  test('bounds expansion work for nested groups', async ({
    page,
  }, testInfo) => {
    const rowCount = benchmark ? 100_000 : 5000;
    await mountGrid(page, {
      columns: [{ prop: 'id' }],
      source: [],
      grouping: { props: ['department', 'team'], expandedAll: false },
    });
    const grid = page.locator(SELECTORS.grid);
    await grid.evaluate((grid: HTMLRevoGridElement, rowCount) => {
      grid.source = Array.from({ length: rowCount }, (_, id) => ({
        id,
        department: `Department ${id % 4}`,
        team: `Team ${id % 12}`,
      }));
    }, rowCount);
    await expect(mainDataRows(page)).toHaveCount(4);
    const samples = await grid.evaluate(
      async (grid: HTMLRevoGridElement, rowCount) => {
        const grouping = (await grid.getPlugins()).find(
          (
            plugin,
          ): plugin is typeof plugin & {
            setAllGroupsExpanded: (expanded: boolean) => void;
          } =>
            'setAllGroupsExpanded' in plugin &&
            typeof plugin.setAllGroupsExpanded === 'function',
        );
        if (!grouping) {
          throw new Error('Grouping plugin unavailable');
        }
        const expandedCell = '[data-rgrow="4"][data-rgcol="0"]';
        const timings = [];
        for (let run = 0; run < 4; run++) {
          const start = performance.now();
          grouping.setAllGroupsExpanded(true);
          while (!grid.querySelector(expandedCell)) {
            await new Promise(requestAnimationFrame);
          }
          await new Promise(requestAnimationFrame);
          if ((await grid.getVisibleSource()).length !== rowCount + 16) {
            throw new Error(
              'Bulk expansion did not expose every nested group and data row',
            );
          }
          if (run > 0) {
            timings.push(performance.now() - start);
          }
          grouping.setAllGroupsExpanded(false);
          while (
            grid.querySelectorAll('revogr-data[type="rgRow"] .rgRow').length !==
            4
          ) {
            await new Promise(requestAnimationFrame);
          }
        }
        return timings;
      },
      rowCount,
    );
    await expect(mainDataRows(page)).toHaveCount(4);
    await report(testInfo, 'expand-nested-groups-ms', samples, 400);
  });

  test('batches a 10,000-cell paste and limits rerenders on incremental edits', async ({
    page,
  }, testInfo) => {
    const width = 25;
    const height = 400;
    await mountGrid(page, {
      columns: Array.from({ length: width }, (_, index) => ({
        prop: `c${index}`,
      })),
      source: [],
      range: true,
    });
    const grid = page.locator(SELECTORS.grid);
    await grid.evaluate((grid: HTMLRevoGridElement, height) => {
      grid.source = Array.from({ length: height }, (_, id) => ({
        id,
        c0: 'initial',
      }));
    }, height);
    await expect(dataCell(page, 0, 0)).toHaveText('initial');
    await setCellsFocus(page, { x: 0, y: 0 });
    const paste = await grid.evaluate(
      async (grid: HTMLRevoGridElement, { width, height }) => {
        const text = Array.from({ length: height }, (_, row) =>
          Array.from({ length: width }, (_, column) => `${row},${column}`).join(
            '\t',
          ),
        ).join('\n');
        let batches = 0;
        const afterEdit = () => {
          batches++;
        };
        grid.addEventListener('afteredit', afterEdit);
        const data = new DataTransfer();
        data.setData('text/plain', text);
        const start = performance.now();
        document.dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
        while (
          grid
            .querySelector('[data-rgrow="0"][data-rgcol="0"]')
            ?.textContent?.trim() !== '0,0'
        ) {
          await new Promise(requestAnimationFrame);
        }
        grid.removeEventListener('afteredit', afterEdit);
        return { batches, elapsed: performance.now() - start };
      },
      { width, height },
    );
    expect(paste.batches).toBe(1);
    const rows = await getVisibleSource<Record<string, string>>(page);
    expect(
      rows.flatMap((row, y) =>
        Array.from({ length: width }, (_, x) => row[`c${x}`] === `${y},${x}`),
      ),
    ).not.toContain(false);
    await report(testInfo, 'paste-ms', [paste.elapsed], 400);

    const edits = benchmark ? 1000 : 100;
    const incremental = await grid.evaluate(
      async (grid: HTMLRevoGridElement, edits) => {
        let renders = 0;
        const afterRender = () => {
          renders++;
        };
        grid.addEventListener('aftergridrender', afterRender);
        const start = performance.now();
        for (let index = 0; index < edits; index++) {
          await grid.setDataAt({
            row: 0,
            col: 0,
            rowType: 'rgRow',
            colType: 'rgCol',
            val: String(index),
          });
        }
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        grid.removeEventListener('aftergridrender', afterRender);
        return { renders, elapsed: performance.now() - start };
      },
      edits,
    );
    await expect(dataCell(page, 0, 0)).toHaveText(String(edits - 1));
    expect(incremental.renders).toBeLessThanOrEqual(2);
    await report(testInfo, 'incremental-edits-ms', [incremental.elapsed], 700);
  });
});
