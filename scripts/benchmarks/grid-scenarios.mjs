const main = 'revogr-viewport-scroll.rgCol:not([row-header])';
const cells = `${main} revogr-data[type="rgRow"] .rgCell`;
const cellSelector = (row, column) =>
  `${cells}[data-rgrow="${row}"][data-rgcol="${column}"]`;

async function cellReady(page, row, column, expected) {
  const selector = cellSelector(row, column);
  await page.waitForFunction(
    ({ selector, expected }) => {
      const cell = document.querySelector(selector);
      if (!cell) return false;
      if (expected.focus && document.activeElement !== cell) return false;
      if (
        expected.text !== undefined &&
        cell.textContent.trim() !== expected.text
      ) {
        return false;
      }
      if (!expected.visible && !expected.width && !expected.height) return true;
      const cellRect = cell.getBoundingClientRect();
      if (expected.width && cellRect.width !== expected.width) return false;
      if (expected.height && cellRect.height !== expected.height) return false;
      if (!expected.visible) return true;
      const viewport = cell.closest('.vertical-inner').getBoundingClientRect();
      return (
        cellRect.bottom > viewport.top &&
        cellRect.top < viewport.bottom &&
        cellRect.right > viewport.left &&
        cellRect.left < viewport.right
      );
    },
    { selector, expected },
  );
}

async function rangeReady(page, bounds) {
  await page.waitForFunction(async (bounds) => {
    const range = await document.querySelector('revo-grid').getSelectedRange();
    return (
      range &&
      Object.entries(bounds).every(([key, value]) => range[key] === value)
    );
  }, bounds);
}

function installMeasurements() {
  globalThis.makeRows = (start, rows) =>
    Array.from({ length: rows }, (_, index) => {
      const id = start + index;
      return { id, amount: id % 120, region: id % 2 ? 'West' : 'East' };
    });
  // Mark native event delivery, before the grid handles it.
  globalThis.stamp = (eventType) => {
    performance.clearMarks('interaction');
    window.addEventListener(eventType, () => performance.mark('interaction'), {
      capture: true,
      once: true,
    });
  };
  globalThis.elapsed = async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const mark = performance.getEntriesByName('interaction', 'mark').at(-1);
    if (!mark) throw new Error('Interaction did not reach the document');
    return performance.now() - mark.startTime;
  };
  globalThis.longTasks = [];
  if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) {
        globalThis.longTasks.push(entry.duration);
      }
    }).observe({ type: 'longtask' });
  }
}

function installFixture({ rows, columns }) {
  const grid = document.createElement('revo-grid');
  grid.columns = Array.from({ length: columns }, (_, index) => ({
    prop: ['id', 'amount', 'region'][index] ?? `field${index}`,
    size: 96,
  }));
  grid.source = globalThis.makeRows(0, rows);
  grid.rowSize = 36;
  grid.range = true;
  grid.resize = true;
  performance.mark('interaction');
  document.querySelector('#host').append(grid);
}

async function scrolling(page, grid) {
  const axes = [
    { name: 'verticalScrollMs', dx: 0, dy: 1100 },
    { name: 'horizontalScrollMs', dx: 1200, dy: 0 },
    { name: 'diagonalScrollMs', dx: 1200, dy: 1100 },
  ];
  const metrics = {};
  for (const { name, dx, dy } of axes) {
    await grid.evaluate((element) =>
      element.scrollToCoordinate({ x: 0, y: 0 }),
    );
    await cellReady(page, 0, 0, { visible: true });
    await page.locator(cellSelector(2, 2)).hover();
    await page.evaluate(() => globalThis.stamp('wheel'));
    await page.mouse.wheel(dx, dy);
    await cellReady(page, dy ? 33 : 0, dx ? 14 : 0, { visible: true });
    metrics[name] = await page.evaluate(() => globalThis.elapsed());
  }
  return metrics;
}

async function keyboard(page, profile) {
  const editorSelector = 'revo-grid revogr-edit input';
  const editor = page.locator(editorSelector);
  const metrics = {};

  await page.evaluate(() => globalThis.stamp('pointerdown'));
  await page.locator(cellSelector(0, 0)).click();
  await cellReady(page, 0, 0, { focus: true });
  metrics.firstFocusMs = await page.evaluate(() => globalThis.elapsed());

  await page.evaluate(() => globalThis.stamp('keydown'));
  await page.keyboard.press('ArrowRight');
  await cellReady(page, 0, 1, { focus: true });
  metrics.arrowNavigationMs = await page.evaluate(() => globalThis.elapsed());

  await page.evaluate(() => globalThis.stamp('keydown'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    (selector) => document.activeElement?.matches(selector),
    editorSelector,
  );
  metrics.openEditorMs = await page.evaluate(() => globalThis.elapsed());
  await editor.fill('discarded draft');
  await page.evaluate(() => globalThis.stamp('keydown'));
  await page.keyboard.press('Escape');
  await cellReady(page, 0, 1, { focus: true, text: '0' });
  if (await editor.count()) throw new Error('Escape left an editor mounted');
  metrics.cancelEditorMs = await page.evaluate(() => globalThis.elapsed());

  await page.evaluate(() => globalThis.stamp('keydown'));
  await page.keyboard.press('Shift+ArrowDown');
  await rangeReady(page, { y: 0, y1: 1 });
  metrics.extendRangeMs = await page.evaluate(() => globalThis.elapsed());

  await page.evaluate(() => globalThis.stamp('keydown'));
  await page.keyboard.press('ControlOrMeta+a');
  await rangeReady(page, {
    x: 0,
    y: 0,
    x1: profile.columns - 1,
    y1: profile.rows - 1,
  });
  metrics.selectAllMs = await page.evaluate(() => globalThis.elapsed());
  return metrics;
}

async function mutations(page, grid, profile) {
  const metrics = {};
  const elapsed = () => page.evaluate(() => globalThis.elapsed());

  await grid.evaluate((element) => {
    performance.mark('interaction');
    return element.setDataAt({ row: 0, col: 0, val: 'changed' });
  });
  await cellReady(page, 0, 0, { text: 'changed' });
  metrics.cellUpdateMs = await elapsed();

  await grid.evaluate((element) => {
    performance.mark('interaction');
    element.rowDefinitions = [{ type: 'rgRow', index: 0, size: 64 }];
  });
  await cellReady(page, 0, 0, { height: 64 });
  metrics.rowResizeMs = await elapsed();

  const handle = grid.locator(
    `${main} .rgHeaderCell[data-rgcol="0"] .resizable-r`,
  );
  const bounds = await handle.boundingBox();
  if (!bounds) throw new Error('First column resize handle is not visible');
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.evaluate(() => globalThis.stamp('mousedown'));
  await page.mouse.down();
  await page.mouse.move(x + 44, y);
  await page.mouse.up();
  await cellReady(page, 0, 0, { width: 140 });
  metrics.columnResizeMs = await elapsed();

  await grid.evaluate((element) => {
    performance.mark('interaction');
    element.parentElement.style.height = '340px';
  });
  await page.waitForFunction(async () => {
    const { viewport } = await document
      .querySelector('revo-grid')
      .getProviders();
    return viewport.stores.rgRow.store.get('clientSize') === 310;
  });
  metrics.viewportResizeMs = await elapsed();

  await grid.evaluate((element, rows) => {
    const source = globalThis.makeRows(rows, rows);
    performance.mark('interaction');
    element.source = source;
  }, profile.rows);
  await cellReady(page, 0, 0, { text: String(profile.rows) });
  metrics.replaceSourceMs = await elapsed();
  return metrics;
}

async function retainedHeap(session) {
  await session.send('HeapProfiler.collectGarbage');
  return (await session.send('Runtime.getHeapUsage')).usedSize;
}

export async function runScenarios(page, profile) {
  const grid = page.locator('revo-grid');
  const session = await page.context().newCDPSession(page);
  await page.evaluate(installMeasurements);
  const heapBeforeBytes = await retainedHeap(session);
  await page.evaluate(installFixture, profile);
  await cellReady(page, 0, 0, { text: '0' });
  const metrics = {
    mountMs: await page.evaluate(() => globalThis.elapsed()),
    mountedCells: await page.locator(cells).count(),
    ...(await keyboard(page, profile)),
    ...(await scrolling(page, grid)),
  };
  await grid.evaluate((element) => element.scrollToCoordinate({ x: 0, y: 0 }));
  await cellReady(page, 0, 0, { visible: true });
  Object.assign(metrics, await mutations(page, grid, profile));
  metrics.heapBeforeBytes = heapBeforeBytes;
  metrics.heapMountedBytes = await retainedHeap(session);
  await grid.evaluate((element) => {
    performance.mark('interaction');
    element.remove();
  });
  metrics.teardownMs = await page.evaluate(() => globalThis.elapsed());
  metrics.heapAfterTeardownBytes = await retainedHeap(session);
  metrics.longTasks = await page.evaluate(() => globalThis.longTasks.length);
  await session.detach();
  return metrics;
}

export async function runJumpScenario(page, profile) {
  await page.evaluate(installMeasurements);
  await page.evaluate(installFixture, profile);
  await cellReady(page, 0, 0, { visible: true });
  await page.evaluate(() => globalThis.elapsed());

  const row = Math.floor(profile.rows * 0.9);
  await page.locator('revo-grid').evaluate((element, row) => {
    performance.mark('interaction');
    return element.scrollToRow(row);
  }, row);
  await cellReady(page, row, 0, { visible: true });
  return page.evaluate(() => globalThis.elapsed());
}
