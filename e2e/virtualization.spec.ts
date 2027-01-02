import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import {
  buildRows,
  callGridMethod,
  dataCell,
  dispatchClipboardEvent,
  editCellValue,
  getCopiedText,
  getFocused,
  getSelectedRange,
  mainDataRows,
  mountGrid,
  pinnedBottomCell,
  pinnedTopCell,
  SELECTORS,
  scrollToCell,
  setCellsFocus,
  visibleColumnValues,
} from './helpers';

test.describe('virtualization', () => {
  test('contains horizontal trackpad gestures after focus leaves the grid', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [
        { prop: 'id', size: 100, pin: 'colPinStart' },
        { prop: 'name', size: 300 },
        { prop: 'role', size: 300 },
        { prop: 'city', size: 100, pin: 'colPinEnd' },
      ],
      source: buildRows(40, ['id', 'name', 'role', 'city']),
      width: 520,
      height: 240,
    });
    await dataCell(page, 0, 0).click();
    await page.evaluate(() => {
      const input = document.createElement('input');
      input.id = 'outside-focus';
      document.body.prepend(input);
    });
    await page.locator('#outside-focus').click();

    const viewport = page.locator(SELECTORS.mainViewport);
    const body = viewport.locator('.vertical-inner');
    await expect.soft(body).toHaveCSS('overscroll-behavior-x', 'contain');

    // The first event in a macOS gesture must be claimed even at a boundary.
    const wheelIsCancelled = (selector: string, deltaX: number) =>
      page.locator(selector).evaluate((el, deltaX) => {
        const event = new WheelEvent('wheel', {
          deltaX,
          bubbles: true,
          cancelable: true,
        });
        el.dispatchEvent(event);
        return event.defaultPrevented;
      }, deltaX);
    expect
      .soft(
        await wheelIsCancelled(
          `${SELECTORS.mainViewport} .header-wrapper`,
          -80,
        ),
      )
      .toBe(true);

    await body.hover();
    await page.mouse.wheel(120, 0);
    await expect
      .poll(() => viewport.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
    await expect(page.locator('#outside-focus')).toBeFocused();

    // Pinned panes have no local x range, but forward their gesture to the main pane.
    const beforePinned = await viewport.evaluate((el) => el.scrollLeft);
    expect
      .soft(
        await wheelIsCancelled(
          `${SELECTORS.pinnedStartViewport} .header-wrapper`,
          80,
        ),
      )
      .toBe(true);
    await expect
      .poll(() => viewport.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(beforePinned);

    await viewport.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    await expect
      .poll(() =>
        viewport.evaluate(
          (el) => el.scrollLeft + el.clientWidth >= el.scrollWidth,
        ),
      )
      .toBe(true);
    expect(
      await wheelIsCancelled(`${SELECTORS.mainViewport} .header-wrapper`, 80),
    ).toBe(true);

    // Vertical gestures at the top still belong to the surrounding page.
    const verticalCancelled = await body.evaluate((el) => {
      const event = new WheelEvent('wheel', {
        deltaY: -80,
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(verticalCancelled).toBe(false);
  });

  test('uses Shift + wheel to scroll horizontally without scrolling rows', async ({
    page,
  }) => {
    const source = buildRows(40, ['id', 'name', 'role', 'city']);

    await mountGrid(page, {
      columns: [
        { prop: 'id', name: 'ID', size: 180 },
        { prop: 'name', name: 'Name', size: 180 },
        { prop: 'role', name: 'Role', size: 180 },
        { prop: 'city', name: 'City', size: 180 },
      ],
      source,
      width: 320,
      height: 180,
      rowSize: 30,
    });

    const viewport = page.locator(SELECTORS.mainViewport);
    const verticalScroll = page.locator(
      `${SELECTORS.mainViewport} .vertical-inner`,
    );

    await verticalScroll.dispatchEvent('wheel', {
      deltaY: 120,
      shiftKey: true,
    });

    await expect
      .poll(() => viewport.evaluate((el: HTMLElement) => el.scrollLeft))
      .toBeGreaterThan(0);
    await expect(verticalScroll).toHaveJSProperty('scrollTop', 0);
  });

  test('renders only the visible window and reveals later rows on scroll', async ({
    page,
  }) => {
    const rowSize = 30;
    const source = buildRows(200, ['id', 'name', 'role', 'city']);
    const columns = [
      { prop: 'id', name: 'ID', size: 100 },
      { prop: 'name', name: 'Name', size: 140 },
      { prop: 'role', name: 'Role', size: 140 },
      { prop: 'city', name: 'City', size: 140 },
    ];

    await mountGrid(page, {
      columns,
      source,
      height: 260,
      rowSize,
    });

    await expect.poll(() => mainDataRows(page).count()).toBeGreaterThan(0);
    const initialRowCount = await mainDataRows(page).count();
    expect(initialRowCount).toBeGreaterThan(0);
    expect(initialRowCount).toBeLessThan(source.length);

    await scrollToCell(page, 0, rowSize * 150);
    await expect(dataCell(page, 150, 1)).toHaveText('Name 151');

    const visibleNames = await visibleColumnValues(page, 1);
    expect(new Set(visibleNames).size).toBe(visibleNames.length);
    expect(visibleNames.includes('Name 151')).toBe(true);
  });

  test('keeps the last row visible with horizontal overflow after resize', async ({
    page,
  }) => {
    const rowSize = 46;
    const rowCount = 100;
    const lastRow = rowCount - 1;
    const columnProps = Array.from({ length: 12 }, (_, index) => `c${index}`);
    const source = Array.from({ length: rowCount }, (_, rowIndex) =>
      Object.fromEntries(
        columnProps.map((prop, columnIndex) => [
          prop,
          `${rowIndex}:${columnIndex}`,
        ]),
      ),
    );

    await mountGrid(page, {
      width: 760,
      height: 360,
      rowHeaders: true,
      rowSize,
      columns: columnProps.map((prop, index) => ({
        prop,
        name: String.fromCharCode(65 + index),
        size: 170,
      })),
      source,
    });

    const assertLastRowInsideViewport = async () => {
      await expect(dataCell(page, lastRow, 0)).toHaveText(`${lastRow}:0`);
      const boxes = await page.evaluate(
        ({ viewportSelector, cellSelector }) => {
          const viewport =
            document.querySelector<HTMLElement>(viewportSelector);
          const cell = document.querySelector<HTMLElement>(cellSelector);
          if (!viewport || !cell) {
            throw new Error(
              'Expected viewport and last-row cell to be rendered',
            );
          }
          const viewportBox = viewport.getBoundingClientRect();
          const cellBox = cell.getBoundingClientRect();
          return {
            viewportBottom: viewportBox.bottom,
            cellBottom: cellBox.bottom,
          };
        },
        {
          viewportSelector: `${SELECTORS.mainViewport} .vertical-inner`,
          cellSelector: `${SELECTORS.mainViewport} revogr-data[type="rgRow"] [data-rgrow="${lastRow}"] [data-rgcol="0"]`,
        },
      );
      expect(boxes.cellBottom).toBeLessThanOrEqual(boxes.viewportBottom + 1);
    };

    await scrollToCell(page, 0, lastRow * rowSize);
    await assertLastRowInsideViewport();

    await page.evaluate(() => {
      const holder =
        document.querySelector<HTMLElement>('revo-grid')?.parentElement;
      if (!holder) {
        throw new Error('Grid holder was not found');
      }
      holder.style.width = '980px';
      holder.style.height = '620px';
    });
    await page.waitForChanges();

    await scrollToCell(page, 0, lastRow * rowSize);
    await assertLastRowInsideViewport();
  });

  test('scrolls to rows beyond browser-native scroll height limits', async ({
    page,
  }) => {
    const rowSize = 30;
    const rowCount = 1_200_000;
    const targetRow = 1_100_000;

    await page.setContent(`
      <div style="width:520px; height:260px;">
        <revo-grid style="display:block; width:100%; height:100%;"></revo-grid>
      </div>
    `);
    await page.waitForSelector(SELECTORS.grid);
    await page.evaluate(
      ({ rowCount, rowSize }) => {
        const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
        if (!grid) {
          throw new Error('Grid element was not created');
        }
        grid.columns = [{ prop: 'id', name: 'ID', size: 120 }];
        grid.source = Array.from({ length: rowCount }, (_, index) => ({
          id: index + 1,
        }));
        grid.rowSize = rowSize;
      },
      { rowCount, rowSize },
    );
    await page.waitForChanges();
    await expect.poll(() => mainDataRows(page).count()).toBeGreaterThan(0);

    const logicalContentSize = await callGridMethod<{ y: number }>(
      page,
      'getContentSize',
    );
    const physicalScrollHeight = await page
      .locator(`${SELECTORS.mainViewport} .vertical-inner`)
      .evaluate((el: HTMLElement) => el.scrollHeight);
    expect(physicalScrollHeight).toBeLessThan(logicalContentSize.y);

    await callGridMethod(page, 'scrollToRow', targetRow);
    await page.waitForChanges();

    const cell = dataCell(page, targetRow, 0);
    await expect(cell).toHaveText(String(targetRow + 1));

    await setCellsFocus(page, { x: 0, y: targetRow });
    const focus = page.locator(SELECTORS.focusedCell);
    await expect(focus).toBeVisible();
    const cellBox = await cell.boundingBox();
    const focusBox = await focus.boundingBox();
    expect(cellBox).not.toBeNull();
    expect(focusBox).not.toBeNull();
    expect(Math.abs(cellBox!.x - focusBox!.x)).toBeLessThan(2);
    expect(Math.abs(cellBox!.y - focusBox!.y)).toBeLessThan(2);
  });

  test('keeps the final compressed-scroll row inside the viewport', async ({
    page,
  }) => {
    const rowSize = 46;
    const lastRowSize = 80;
    const rowCount = 1_000_000;
    const lastRow = rowCount - 1;

    await page.setContent(`
      <div style="width:760px; height:360px;">
        <revo-grid style="display:block; width:100%; height:100%;"></revo-grid>
      </div>
    `);
    await page.waitForSelector(SELECTORS.grid);
    await page.evaluate(
      ({ lastRowSize, rowCount, rowSize }) => {
        const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
        if (!grid) {
          throw new Error('Grid element was not created');
        }
        grid.columns = [
          { prop: 'c0', name: 'A', size: 170 },
          { prop: 'c1', name: 'B', size: 170 },
        ];
        grid.source = Array.from({ length: rowCount }, (_, rowIndex) => ({
          c0: `${rowIndex}:0`,
          c1: `${rowIndex}:1`,
        }));
        grid.rowHeaders = true;
        grid.rowDefinitions = [
          {
            type: 'rgRow',
            index: rowCount - 1,
            size: lastRowSize,
          },
        ];
        grid.rowSize = rowSize;
      },
      { lastRowSize, rowCount, rowSize },
    );
    await page.waitForChanges();
    await expect.poll(() => mainDataRows(page).count()).toBeGreaterThan(0);

    const logicalContentSize = await callGridMethod<{ y: number }>(
      page,
      'getContentSize',
    );
    const physicalScrollHeight = await page
      .locator(`${SELECTORS.mainViewport} .vertical-inner`)
      .evaluate((el: HTMLElement) => el.scrollHeight);
    expect(physicalScrollHeight).toBeLessThan(logicalContentSize.y);

    await callGridMethod(page, 'scrollToRow', lastRow);
    await page.waitForChanges();
    await expect(dataCell(page, lastRow, 0)).toHaveText(`${lastRow}:0`);

    const boxes = await page.evaluate(
      ({ viewportSelector, cellSelector }) => {
        const viewport = document.querySelector<HTMLElement>(viewportSelector);
        const cell = document.querySelector<HTMLElement>(cellSelector);
        if (!viewport || !cell) {
          throw new Error(
            'Expected viewport and final-row cell to be rendered',
          );
        }
        const viewportBox = viewport.getBoundingClientRect();
        const cellBox = cell.getBoundingClientRect();
        return {
          viewportBottom: viewportBox.bottom,
          cellBottom: cellBox.bottom,
        };
      },
      {
        viewportSelector: `${SELECTORS.mainViewport} .vertical-inner`,
        cellSelector: `${SELECTORS.mainViewport} revogr-data[type="rgRow"] [data-rgrow="${lastRow}"] [data-rgcol="0"]`,
      },
    );
    expect(boxes.cellBottom).toBeLessThanOrEqual(boxes.viewportBottom + 1);
    const lastRowBox = await page
      .locator(
        `${SELECTORS.mainViewport} revogr-data[type="rgRow"] .rgRow[data-rgrow="${lastRow}"]`,
      )
      .boundingBox();
    expect(lastRowBox).not.toBeNull();
    expect(lastRowBox!.height).toBe(lastRowSize);

    await setCellsFocus(page, { x: 0, y: lastRow });
    await expect
      .poll(() => getFocused(page))
      .toMatchObject({
        cell: { x: 0, y: lastRow },
      });
    const cellBox = await dataCell(page, lastRow, 0).boundingBox();
    const focusBox = await page.locator(SELECTORS.focusedCell).boundingBox();
    expect(cellBox).not.toBeNull();
    expect(focusBox).not.toBeNull();
    expect(Math.abs(cellBox!.x - focusBox!.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(cellBox!.y - focusBox!.y)).toBeLessThanOrEqual(2);
    expect(focusBox!.y + focusBox!.height).toBeLessThanOrEqual(
      boxes.viewportBottom + 1,
    );
  });

  test('keeps the final compressed-scroll column inside the viewport', async ({
    page,
  }) => {
    const colSize = 300;
    const colCount = 120_000;
    const lastColumn = colCount - 1;

    await page.setContent(`
      <div style="width:780px; height:260px;">
        <revo-grid style="display:block; width:100%; height:100%;"></revo-grid>
      </div>
    `);
    await page.waitForSelector(SELECTORS.grid);
    await page.evaluate(
      ({ colCount, colSize }) => {
        const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
        if (!grid) {
          throw new Error('Grid element was not created');
        }
        const cellParser = (
          model: Record<string, string | number>,
          column: { prop: string },
        ) => model[column.prop] ?? `Row ${model.row} ${column.prop}`;
        grid.columns = Array.from({ length: colCount }, (_, index) => ({
          prop: `c${index}`,
          name: `C ${index}`,
          size: colSize,
          cellParser,
        }));
        grid.source = [
          { row: 1, [`c${colCount - 1}`]: `Row 1 c${colCount - 1}` },
        ];
        grid.colSize = colSize;
      },
      { colCount, colSize },
    );
    await page.waitForChanges();
    await expect.poll(() => mainDataRows(page).count()).toBeGreaterThan(0);

    const logicalContentSize = await callGridMethod<{ x: number }>(
      page,
      'getContentSize',
    );
    const physicalScrollWidth = await page
      .locator(SELECTORS.mainViewport)
      .evaluate((el: HTMLElement) => el.scrollWidth);
    expect(physicalScrollWidth).toBeLessThan(logicalContentSize.x);

    await callGridMethod(page, 'scrollToColumnIndex', lastColumn);
    await page.waitForChanges();
    await expect(dataCell(page, 0, lastColumn)).toHaveText(
      `Row 1 c${lastColumn}`,
    );

    const boxes = await page.evaluate(
      ({ viewportSelector, cellSelector }) => {
        const viewport = document.querySelector<HTMLElement>(viewportSelector);
        const cell = document.querySelector<HTMLElement>(cellSelector);
        if (!viewport || !cell) {
          throw new Error(
            'Expected viewport and final-column cell to be rendered',
          );
        }
        const viewportBox = viewport.getBoundingClientRect();
        const cellBox = cell.getBoundingClientRect();
        return {
          viewportRight: viewportBox.right,
          cellRight: cellBox.right,
        };
      },
      {
        viewportSelector: SELECTORS.mainViewport,
        cellSelector: `${SELECTORS.mainViewport} revogr-data[type="rgRow"] [data-rgrow="0"] [data-rgcol="${lastColumn}"]`,
      },
    );
    expect(boxes.cellRight).toBeLessThanOrEqual(boxes.viewportRight + 1);

    const cell = dataCell(page, 0, lastColumn);
    const cellBox = await cell.boundingBox();
    expect(cellBox).not.toBeNull();
    await page.mouse.click(
      cellBox!.x + cellBox!.width / 2,
      cellBox!.y + cellBox!.height / 2,
    );
    await page.waitForChanges();
    await expect
      .poll(() => getFocused(page))
      .toMatchObject({
        cell: { x: lastColumn, y: 0 },
      });
    const focusBox = await page.locator(SELECTORS.focusedCell).boundingBox();
    expect(focusBox).not.toBeNull();
    expect(Math.abs(cellBox!.x - focusBox!.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(cellBox!.y - focusBox!.y)).toBeLessThanOrEqual(2);
    expect(focusBox!.x + focusBox!.width).toBeLessThanOrEqual(
      boxes.viewportRight + 1,
    );
  });

  test('maps native physical scroll and wheel deltas to logical vertical coordinates', async ({
    page,
  }) => {
    const rowSize = 30;
    const rowCount = 1_200_000;

    await page.setContent(`
      <div style="width:520px; height:260px;">
        <revo-grid style="display:block; width:100%; height:100%;"></revo-grid>
      </div>
    `);
    await page.waitForSelector(SELECTORS.grid);
    await page.evaluate(
      ({ rowCount, rowSize }) => {
        const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
        if (!grid) {
          throw new Error('Grid element was not created');
        }
        (window as any).__viewportScrolls = [];
        grid.addEventListener('viewportscroll', ((event: CustomEvent) => {
          (window as any).__viewportScrolls.push({
            coordinate: event.detail.coordinate,
            dimension: event.detail.dimension,
          });
        }) as EventListener);
        grid.columns = [{ prop: 'id', name: 'ID', size: 120 }];
        grid.source = Array.from({ length: rowCount }, (_, index) => ({
          id: index + 1,
        }));
        grid.rowSize = rowSize;
      },
      { rowCount, rowSize },
    );
    await page.waitForChanges();
    await expect.poll(() => mainDataRows(page).count()).toBeGreaterThan(0);

    const logicalContentSize = await callGridMethod<{ y: number }>(
      page,
      'getContentSize',
    );
    const nativeScroll = await page
      .locator(`${SELECTORS.mainViewport} .vertical-inner`)
      .evaluate((el: HTMLElement) => {
        const physicalScrollSize = el.scrollHeight - el.clientHeight;
        const coordinate = Math.floor(physicalScrollSize / 2);
        el.scrollTop = coordinate;
        el.dispatchEvent(new Event('scroll', { bubbles: true }));
        return {
          clientSize: el.clientHeight,
          coordinate,
          physicalScrollSize,
        };
      });
    expect(nativeScroll.physicalScrollSize).toBeGreaterThan(0);
    expect(nativeScroll.physicalScrollSize).toBeLessThan(logicalContentSize.y);

    await expect
      .poll(() =>
        page.evaluate(() => {
          const scrolls = ((window as any).__viewportScrolls || []).filter(
            (event: { dimension: string }) => event.dimension === 'rgRow',
          );
          return scrolls.at(-1)?.coordinate ?? -1;
        }),
      )
      .toBeGreaterThan(nativeScroll.coordinate);

    const lastLogicalCoordinate = await page.evaluate(() => {
      const scrolls = ((window as any).__viewportScrolls || []).filter(
        (event: { dimension: string }) => event.dimension === 'rgRow',
      );
      return scrolls.at(-1)?.coordinate ?? 0;
    });
    const expectedLogicalCoordinate =
      (nativeScroll.coordinate / nativeScroll.physicalScrollSize) *
      (logicalContentSize.y - nativeScroll.clientSize);
    expect(
      Math.abs(lastLogicalCoordinate - expectedLogicalCoordinate),
    ).toBeLessThan(rowSize * 2);

    const expectedRow = Math.floor(lastLogicalCoordinate / rowSize);
    await expect(dataCell(page, expectedRow, 0)).toHaveText(
      String(expectedRow + 1),
    );

    const scrollCount = await page.evaluate(
      () =>
        ((window as any).__viewportScrolls || []).filter(
          (event: { dimension: string }) => event.dimension === 'rgRow',
        ).length,
    );
    await page
      .locator(`${SELECTORS.mainViewport} .vertical-inner`)
      .dispatchEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: 120,
      });

    await expect
      .poll(() =>
        page.evaluate(
          () =>
            ((window as any).__viewportScrolls || []).filter(
              (event: { dimension: string }) => event.dimension === 'rgRow',
            ).length,
        ),
      )
      .toBeGreaterThan(scrollCount);
    const afterWheelCoordinate = await page.evaluate(() => {
      const scrolls = ((window as any).__viewportScrolls || []).filter(
        (event: { dimension: string }) => event.dimension === 'rgRow',
      );
      return scrolls.at(-1)?.coordinate ?? 0;
    });
    const actualWheelLogicalDelta =
      afterWheelCoordinate - lastLogicalCoordinate;
    expect(Math.abs(actualWheelLogicalDelta - 120)).toBeLessThan(rowSize * 2);
  });

  test('keeps deep-scroll row interactions aligned after scroll-space compression', async ({
    page,
  }) => {
    const rowSize = 30;
    const rowCount = 1_200_000;
    const targetRow = 1_100_000;

    await page.setContent(`
      <div style="width:640px; height:320px;">
        <revo-grid style="display:block; width:100%; height:100%;"></revo-grid>
      </div>
    `);
    await page.waitForSelector(SELECTORS.grid);
    await page.evaluate(
      ({ rowCount, rowSize }) => {
        const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
        if (!grid) {
          throw new Error('Grid element was not created');
        }
        grid.columns = [
          { prop: 'name', name: 'Name', size: 150, rowDrag: true },
          { prop: 'role', name: 'Role', size: 150 },
          { prop: 'city', name: 'City', size: 150 },
        ];
        grid.source = Array.from({ length: rowCount }, (_, index) => ({
          name: `Name ${index + 1}`,
          role: `Role ${index + 1}`,
          city: `City ${index + 1}`,
        }));
        grid.rowSize = rowSize;
        grid.range = true;
      },
      { rowCount, rowSize },
    );
    await page.waitForChanges();
    await expect.poll(() => mainDataRows(page).count()).toBeGreaterThan(0);

    await callGridMethod(page, 'scrollToRow', targetRow);
    await page.waitForChanges();
    await expect(dataCell(page, targetRow, 0)).toHaveText(
      `Name ${targetRow + 1}`,
    );

    const focusTarget = dataCell(page, targetRow, 1);
    const focusBoxTarget = await focusTarget.boundingBox();
    expect(focusBoxTarget).not.toBeNull();
    await page.mouse.click(
      focusBoxTarget!.x + focusBoxTarget!.width / 2,
      focusBoxTarget!.y + focusBoxTarget!.height / 2,
    );
    await page.waitForChanges();
    await expect
      .poll(() => getFocused(page))
      .toMatchObject({
        cell: { x: 1, y: targetRow },
      });

    const focus = page.locator(SELECTORS.focusedCell);
    const focusedBox = await focus.boundingBox();
    expect(focusedBox).not.toBeNull();
    expect(Math.abs(focusBoxTarget!.x - focusedBox!.x)).toBeLessThan(2);
    expect(Math.abs(focusBoxTarget!.y - focusedBox!.y)).toBeLessThan(2);

    const rangeEnd = dataCell(page, targetRow + 1, 2);
    const rangeEndBox = await rangeEnd.boundingBox();
    expect(rangeEndBox).not.toBeNull();
    await page.mouse.move(
      focusBoxTarget!.x + focusBoxTarget!.width / 2,
      focusBoxTarget!.y + focusBoxTarget!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      rangeEndBox!.x + rangeEndBox!.width / 2,
      rangeEndBox!.y + rangeEndBox!.height / 2,
      { steps: 8 },
    );
    await page.mouse.up();
    await page.waitForChanges();
    await expect
      .poll(() => getSelectedRange(page))
      .toMatchObject({
        x: 1,
        y: targetRow,
        x1: 2,
        y1: targetRow + 1,
      });

    const copiedText = await getCopiedText(page);
    expect(copiedText).toBe(
      `Role ${targetRow + 1}\tCity ${targetRow + 1}\nRole ${targetRow + 2}\tCity ${targetRow + 2}`,
    );

    await setCellsFocus(page, { x: 1, y: targetRow + 2 });
    await dispatchClipboardEvent(page, 'paste', 'QA\tLisbon');
    await expect(dataCell(page, targetRow + 2, 1)).toHaveText('QA');
    await expect(dataCell(page, targetRow + 2, 2)).toHaveText('Lisbon');

    await editCellValue(page, targetRow + 3, 'name', 'Edited deep row');
    await expect(dataCell(page, targetRow + 3, 0)).toHaveText(
      'Edited deep row',
    );

    const beforeReorder = await visibleColumnValues(page, 0);
    const dragHandle = dataCell(page, targetRow + 4, 0).locator(
      '.revo-draggable',
    );
    const dropTarget = dataCell(page, targetRow + 6, 0);
    const dragBox = await dragHandle.boundingBox();
    const dropBox = await dropTarget.boundingBox();
    expect(dragBox).not.toBeNull();
    expect(dropBox).not.toBeNull();
    await page.mouse.move(
      dragBox!.x + dragBox!.width / 2,
      dragBox!.y + dragBox!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      dropBox!.x + dropBox!.width / 2,
      dropBox!.y + dropBox!.height + 12,
      { steps: 12 },
    );
    await page.mouse.up();
    await page.waitForChanges();
    await expect
      .poll(() => visibleColumnValues(page, 0))
      .not.toEqual(beforeReorder);
  });

  test('keeps deep horizontal scroll interactions aligned after scroll-space compression', async ({
    page,
  }) => {
    const colSize = 300;
    const colCount = 120_000;
    const targetColumn = 110_000;
    const interactionColumn = targetColumn + 2;

    await page.setContent(`
      <div style="width:780px; height:260px;">
        <revo-grid can-move-columns style="display:block; width:100%; height:100%;"></revo-grid>
      </div>
    `);
    await page.waitForSelector(SELECTORS.grid);
    await page.evaluate(
      ({ colCount, colSize, interactionColumn, targetColumn }) => {
        const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
        if (!grid) {
          throw new Error('Grid element was not created');
        }
        const cellParser = (
          model: Record<string, string | number>,
          column: { prop: string },
        ) => model[column.prop] ?? `Row ${model.row} ${column.prop}`;
        grid.addEventListener('columndragend', ((event: CustomEvent) => {
          const columns = event.detail.columns as Array<{ prop: string }>;
          (window as any).__columnDragEnd = {
            type: event.detail.type,
            changedNearTarget:
              columns[interactionColumn]?.prop !== `c${interactionColumn}`,
            nextProp: columns[interactionColumn + 1]?.prop,
          };
        }) as EventListener);
        grid.columns = Array.from({ length: colCount }, (_, index) => ({
          prop: `c${index}`,
          name: `C ${index}`,
          size: colSize,
          cellParser,
        }));
        grid.source = Array.from({ length: 3 }, (_, index) => {
          const row: Record<string, string | number> = { row: index + 1 };
          for (
            let column = interactionColumn;
            column <= interactionColumn + 2;
            column++
          ) {
            row[`c${column}`] = `Row ${index + 1} c${column}`;
          }
          return row;
        });
        grid.range = true;
        grid.canMoveColumns = true;
        grid.colSize = colSize;
      },
      { colCount, colSize, interactionColumn, targetColumn },
    );
    await page.waitForChanges();
    await expect.poll(() => mainDataRows(page).count()).toBeGreaterThan(0);

    const logicalContentSize = await callGridMethod<{ x: number }>(
      page,
      'getContentSize',
    );
    const physicalScrollWidth = await page
      .locator(SELECTORS.mainViewport)
      .evaluate((el: HTMLElement) => el.scrollWidth);
    expect(physicalScrollWidth).toBeLessThan(logicalContentSize.x);

    await callGridMethod(page, 'scrollToColumnIndex', targetColumn);
    await page.waitForChanges();
    await expect(dataCell(page, 0, targetColumn)).toHaveText(
      `Row 1 c${targetColumn}`,
    );

    await callGridMethod(page, 'scrollToCoordinate', {
      x: interactionColumn * colSize,
    });
    await page.waitForChanges();

    const header = page.locator(
      `${SELECTORS.mainViewport} revogr-header .header-rgRow.actual-rgRow [data-rgcol="${interactionColumn}"]`,
    );
    const cell = dataCell(page, 0, interactionColumn);
    await expect(header).toHaveText(`C ${interactionColumn}`);
    await expect(cell).toHaveText(`Row 1 c${interactionColumn}`);

    const cellBox = await cell.boundingBox();
    expect(cellBox).not.toBeNull();
    await page.mouse.click(
      cellBox!.x + cellBox!.width / 2,
      cellBox!.y + cellBox!.height / 2,
    );
    await page.waitForChanges();
    await expect
      .poll(() => getFocused(page))
      .toMatchObject({
        cell: { x: interactionColumn, y: 0 },
      });

    const focus = page.locator(SELECTORS.focusedCell);
    const focusBox = await focus.boundingBox();
    expect(focusBox).not.toBeNull();
    expect(Math.abs(cellBox!.x - focusBox!.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(cellBox!.y - focusBox!.y)).toBeLessThanOrEqual(2);

    const rangeEnd = dataCell(page, 1, interactionColumn + 1);
    const rangeEndBox = await rangeEnd.boundingBox();
    expect(rangeEndBox).not.toBeNull();
    await page.mouse.move(
      cellBox!.x + cellBox!.width / 2,
      cellBox!.y + cellBox!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      rangeEndBox!.x + rangeEndBox!.width / 2,
      rangeEndBox!.y + rangeEndBox!.height / 2,
      { steps: 8 },
    );
    await page.mouse.up();
    await page.waitForChanges();
    await expect
      .poll(() => getSelectedRange(page))
      .toMatchObject({
        x: interactionColumn,
        y: 0,
        x1: interactionColumn + 1,
        y1: 1,
      });

    const copiedText = await getCopiedText(page);
    expect(copiedText).toBe(
      [
        `Row 1 c${interactionColumn}\tRow 1 c${interactionColumn + 1}`,
        `Row 2 c${interactionColumn}\tRow 2 c${interactionColumn + 1}`,
      ].join('\n'),
    );

    await setCellsFocus(page, { x: interactionColumn + 2, y: 2 });
    await dispatchClipboardEvent(page, 'paste', 'Horizontal Paste');
    await expect(dataCell(page, 2, interactionColumn + 2)).toHaveText(
      'Horizontal Paste',
    );

    await editCellValue(
      page,
      0,
      `c${interactionColumn + 2}`,
      'Edited horizontal cell',
    );
    await expect(dataCell(page, 0, interactionColumn + 2)).toHaveText(
      'Edited horizontal cell',
    );

    const fromHeader = page.locator(
      `${SELECTORS.mainViewport} revogr-header .header-rgRow.actual-rgRow [data-rgcol="${interactionColumn + 1}"]`,
    );
    const toHeader = page.locator(
      `${SELECTORS.mainViewport} revogr-header .header-rgRow.actual-rgRow [data-rgcol="${interactionColumn}"]`,
    );
    const fromBox = await fromHeader.boundingBox();
    const toBox = await toHeader.boundingBox();
    expect(fromBox).not.toBeNull();
    expect(toBox).not.toBeNull();
    await page.mouse.move(
      fromBox!.x + fromBox!.width / 2,
      fromBox!.y + fromBox!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(toBox!.x + 4, toBox!.y + toBox!.height / 2, {
      steps: 12,
    });
    await page.mouse.up();

    await expect
      .poll(() => page.evaluate(() => (window as any).__columnDragEnd))
      .toEqual({
        type: 'rgCol',
        changedNearTarget: true,
        nextProp: `c${interactionColumn}`,
      });
  });

  const props = Array.from({ length: 80 }, (_, i) => `c${i}`);
  const columns = props.map((prop) => ({ prop, size: 100 }));

  test('applies the initial frame-size attribute to both axes', async ({
    page,
  }) => {
    await page.setContent(
      '<revo-grid frame-size="20" style="display:block;width:400px;height:240px"></revo-grid>',
    );
    await page.locator(SELECTORS.grid).evaluate(
      (grid, data) => {
        Object.assign(grid, data);
      },
      { rowSize: 30, columns, source: buildRows(100, props) },
    );
    await page.waitForChanges();

    await expect(dataCell(page, 18, 12)).toHaveText('R19C13');
    await expect(dataCell(page, 99, 0)).toHaveCount(0);
    await expect(dataCell(page, 0, 79)).toHaveCount(0);
  });

  test('updates frameSize at the current scroll position and restores it after toggling virtualization', async ({
    page,
  }) => {
    await mountGrid(page, {
      width: 400,
      height: 240,
      rowSize: 30,
      columns,
      source: buildRows(200, props),
      pinnedTopSource: [{ c30: 'Top' }],
      pinnedBottomSource: [{ c30: 'Bottom' }],
    });
    const update = async (values: {
      frameSize?: number;
      disableVirtualY?: boolean;
      disableVirtualX?: boolean;
    }) => {
      await page.locator(SELECTORS.grid).evaluate((grid, data) => {
        Object.assign(grid, data);
      }, values);
      await page.waitForChanges();
    };

    await scrollToCell(page, 3000, 3000);
    await expect(dataCell(page, 100, 30)).toHaveText('R101C31');
    await setCellsFocus(page, { x: 31, y: 101 });
    const rows = mainDataRows(page);
    const initial = await rows.count();
    await expect(dataCell(page, 90, 20)).toHaveCount(0);
    await expect(dataCell(page, 99, 29)).toHaveCount(1);

    await update({ frameSize: 20 });
    await expect(dataCell(page, 90, 20)).toHaveText('R91C21');
    await expect.poll(() => rows.count()).toBeGreaterThan(initial);
    await expect(dataCell(page, 0, 30)).toHaveCount(0);
    await expect(dataCell(page, 100, 0)).toHaveCount(0);

    await update({ frameSize: 0 });
    await expect.poll(() => rows.count()).toBeLessThan(initial);
    await expect(dataCell(page, 100, 29)).toHaveCount(0);
    await expect(dataCell(page, 99, 30)).toHaveCount(0);

    await update({ disableVirtualY: true });
    await expect(rows).toHaveCount(200);
    await update({ disableVirtualY: false });
    await expect.poll(() => rows.count()).toBeLessThan(initial);
    await update({ disableVirtualX: true });
    await expect(dataCell(page, 100, 0)).toHaveCount(1);
    await update({ disableVirtualX: false });
    await expect(dataCell(page, 100, 0)).toHaveCount(0);

    await expect(dataCell(page, 100, 30)).toHaveText('R101C31');
    await expect(pinnedTopCell(page, 0, 30)).toHaveText('Top');
    await expect(pinnedBottomCell(page, 0, 30)).toHaveText('Bottom');
    await expect
      .poll(() => getFocused(page))
      .toMatchObject({ cell: { x: 31, y: 101 } });
    const viewport = page.locator(SELECTORS.mainViewport);
    await expect(viewport).toHaveJSProperty('scrollLeft', 3000);
    await expect(viewport.locator('.vertical-inner')).toHaveJSProperty(
      'scrollTop',
      3000,
    );
  });
});
