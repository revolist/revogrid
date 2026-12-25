import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import {
  SAMPLE_ROWS,
  basicColumns,
  callGridMethod,
  dataCell,
  expectFocusedCell,
  expectSelectedRange,
  getFocused,
  getSelectedRange,
  mountGrid,
  setCellsFocus,
} from './helpers';

test.describe('navigation', () => {
  test('moves focus with arrow keys and tab navigation', async ({ page }) => {
    await mountGrid(page, {
      columns: basicColumns(),
      source: SAMPLE_ROWS.trio,
      range: true,
    });

    await setCellsFocus(page, { x: 0, y: 0 });
    await expectFocusedCell(page, { x: 0, y: 0 });
    await expectSelectedRange(page, { x: 0, y: 0, x1: 0, y1: 0 });

    await page.keyboard.press('ArrowRight');
    await expectFocusedCell(page, { x: 1, y: 0 });
    await expectSelectedRange(page, { x: 1, y: 0, x1: 1, y1: 0 });

    await page.keyboard.press('ArrowDown');
    await expectFocusedCell(page, { x: 1, y: 1 });
    await expectSelectedRange(page, { x: 1, y: 1, x1: 1, y1: 1 });

    await page.keyboard.press('Shift+ArrowDown');
    await expectFocusedCell(page, { x: 1, y: 1 });
    await expectSelectedRange(page, { x: 1, y: 1, x1: 1, y1: 2 });

    await page.keyboard.press('ArrowRight');
    await expectFocusedCell(page, { x: 2, y: 1 });
    await expectSelectedRange(page, { x: 2, y: 1, x1: 2, y1: 1 });

    await page.keyboard.press('Tab');
    await expectFocusedCell(page, { x: 3, y: 1 });
    await expectSelectedRange(page, { x: 3, y: 1, x1: 3, y1: 1 });

    await page.keyboard.press('Shift+Tab');
    await expectFocusedCell(page, { x: 2, y: 1 });
    await expectSelectedRange(page, { x: 2, y: 1, x1: 2, y1: 1 });
  });

  test('moves focus to every virtualized logical edge with Ctrl or Cmd arrows', async ({
    page,
  }) => {
    const columns = Array.from({ length: 24 }, (_, index) => ({
      name: `Column ${index}`,
      prop: `column${index}`,
      size: 120,
    }));
    await mountGrid(page, {
      columns,
      source: Array.from({ length: 80 }, (_, row) =>
        Object.fromEntries(
          columns.map((column, columnIndex) => [
            column.prop,
            `${row}-${columnIndex}`,
          ]),
        ),
      ),
      range: true,
      width: 370,
      height: 180,
    });

    await setCellsFocus(page, { x: 5, y: 10 });
    await page.keyboard.press('Control+ArrowRight');
    await expectFocusedCell(page, { x: 23, y: 10 });
    await expect.poll(() => dataCell(page, 10, 23).isVisible()).toBe(true);

    await page.keyboard.press('Control+ArrowLeft');
    await expectFocusedCell(page, { x: 0, y: 10 });
    await expect.poll(() => dataCell(page, 10, 0).isVisible()).toBe(true);

    await page.keyboard.press('Meta+ArrowDown');
    await expectFocusedCell(page, { x: 0, y: 79 });
    await expect.poll(() => dataCell(page, 79, 0).isVisible()).toBe(true);

    await page.keyboard.press('Meta+ArrowUp');
    await expectFocusedCell(page, { x: 0, y: 0 });
    await expect.poll(() => dataCell(page, 0, 0).isVisible()).toBe(true);

    await page.keyboard.press('Control+ArrowUp');
    await expectFocusedCell(page, { x: 0, y: 0 });
  });

  for (const axis of ['row', 'column'] as const) {
    test(`focuses the rendered destination of a virtual ${axis} jump`, async ({
      page,
    }) => {
      const row = axis === 'row' ? 59 : 0;
      const column = axis === 'column' ? 29 : 0;
      const columns = Array.from({ length: column + 1 }, (_, index) => ({
        name: `Column ${index}`,
        prop: `col${index}`,
        size: 120,
      }));
      await mountGrid(page, {
        columns,
        source: Array.from({ length: row + 1 }, (_, index) =>
          Object.fromEntries(
            columns.map(({ prop }) => [prop, `Cell ${index} ${prop}`]),
          ),
        ),
        width: 440,
        height: 240,
        rowSize: 28,
      });

      const first = dataCell(page, 0, 0);
      const last = dataCell(page, row, column);
      await first.click();
      await expect(first).toBeFocused();
      await expect(last).toHaveCount(0);
      await page.keyboard.press(
        axis === 'row' ? 'Control+ArrowDown' : 'Control+ArrowRight',
      );
      await expectFocusedCell(page, { x: column, y: row });
      await expect(last).toBeVisible();
      await expect(last).toBeFocused();
    });
  }

  for (const target of [1, 59]) {
    const mode = target === 1 ? 'mounted' : 'virtual';
    test(`does not restore a ${mode} destination after focus leaves the grid`, async ({
      page,
    }) => {
      await mountGrid(page, {
        columns: [{ prop: 'name', name: 'Person', size: 160 }],
        source: Array.from({ length: 60 }, (_, index) => ({
          name: `Person ${index + 1}`,
        })),
        height: 240,
        rowSize: 28,
      });

      const first = dataCell(page, 0, 0);
      await first.click();
      await expect(first).toBeFocused();
      const destination = dataCell(page, target, 0);
      if (target === 1) {
        await expect(destination).toBeVisible();
      } else {
        await expect(destination).toHaveCount(0);
      }
      await page.evaluate(() => {
        const grid = document.querySelector('revo-grid')!;
        const button = document.createElement('button');
        button.textContent = 'Outside the grid';
        grid.after(button);
        grid.addEventListener('keydown', function leaveOnArrow(event) {
          if (event.key === 'ArrowDown') {
            grid.removeEventListener('keydown', leaveOnArrow);
            queueMicrotask(() => button.focus());
          }
        });
      });

      await page.keyboard.press(
        target === 1 ? 'ArrowDown' : 'Control+ArrowDown',
      );
      await expectFocusedCell(page, { x: 0, y: target });
      await expect(destination).toBeVisible();
      await page.waitForChanges();
      await expect(
        page.getByRole('button', { name: 'Outside the grid' }),
      ).toBeFocused();
    });
  }

  for (const destination of ['pinned pane', 'same pane'] as const) {
    test(`preserves application focus handoff during keyboard navigation in a ${destination}`, async ({
      page,
    }) => {
      const crossesPane = destination === 'pinned pane';
      await page.setContent(`
        <revo-grid style="display:block;width:440px;height:240px">
          ${crossesPane ? '' : '<input slot="header" aria-label="Application input">'}
        </revo-grid>
        ${crossesPane ? '<input aria-label="Application input">' : ''}
      `);
      await page.evaluate(async (outside) => {
        await customElements.whenDefined('revo-grid');
        const grid = document.querySelector('revo-grid')!;
        const input = document.querySelector<HTMLInputElement>(
          '[aria-label="Application input"]',
        )!;
        grid.columns = [{ prop: 'name', name: 'Person' }];
        grid.source = outside
          ? [{ name: 'First' }]
          : [{ name: 'First' }, { name: 'Next' }];
        grid.pinnedBottomSource = outside ? [{ name: 'Next' }] : [];
        grid.addEventListener('keydown', function handoffOnArrow(event) {
          if (event.key === 'ArrowDown') {
            grid.removeEventListener('keydown', handoffOnArrow);
            queueMicrotask(() => input.focus());
          }
        });
      }, crossesPane);

      const input = page.getByRole('textbox', { name: 'Application input' });
      const first = dataCell(page, 0, 0);
      const next = page.getByRole('gridcell', { name: 'Next', exact: true });
      await expect(next).toBeVisible();
      await input.focus();
      await expect(input).toBeFocused();
      await first.click();
      await expect(first).toBeFocused();

      await page.keyboard.press('ArrowDown');
      await expect
        .poll(() => getFocused(page))
        .toMatchObject({
          cell: { x: 0, y: crossesPane ? 0 : 1 },
          rowType: crossesPane ? 'rowPinEnd' : 'rgRow',
        });
      await page.waitForChanges();
      await expect(input).toBeFocused();

      await first.click();
      await expect(first).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(next).toBeFocused();
    });
  }

  for (const placement of [
    'outside',
    'header',
    'shadow',
    'second grid',
    'nested grid',
  ] as const) {
    test(`preserves application typing during the preceding cell render (${placement})`, async ({
      page,
    }) => {
      const controls = `<div slot="header"><input aria-label="Application input"><button>Application action</button></div>`;
      const secondaryGrid = `<revo-grid id="other-grid" slot="header" style="display:block;width:300px;height:120px">${controls}</revo-grid>`;
      await page.setContent(`
        <div style="width:900px;height:360px">
          <revo-grid id="workflow-grid" style="display:block;width:100%;height:100%">
            ${placement === 'header' ? controls : ''}
          </revo-grid>
          ${placement === 'second grid' ? secondaryGrid : placement === 'outside' || placement === 'shadow' ? controls : ''}
        </div>
      `);
      await page.evaluate(async (placement) => {
        await customElements.whenDefined('revo-grid');
        const grid =
          document.querySelector<HTMLRevoGridElement>('#workflow-grid')!;
        const input = document.querySelector<HTMLInputElement>(
          '[aria-label="Application input"]',
        );
        const other =
          document.querySelector<HTMLRevoGridElement>('#other-grid');
        if (placement === 'shadow') {
          const host = document.createElement('div');
          host.style.height = '100%';
          grid.after(host);
          const shadow = host.attachShadow({ mode: 'open' });
          document
            .querySelectorAll('style')
            .forEach((style) => shadow.append(style.cloneNode(true)));
          shadow.append(grid, input!.parentElement!);
        }
        if (other) {
          other.columns = [{ prop: 'name', name: 'Other' }];
          other.source = [{ name: 'Untouched' }];
        }
        grid.columns = [{ prop: 'name', name: 'Person' }];
        grid.source = [{ name: 'First' }, { name: 'Next' }];
      }, placement);
      await page.waitForChanges();
      if (placement === 'nested grid') {
        await page.evaluate((markup) => {
          const grid = document.querySelector('#workflow-grid')!;
          const host = document.createElement('div');
          host.innerHTML = markup;
          const other = host.firstElementChild as HTMLRevoGridElement;
          other.columns = [{ prop: 'name', name: 'Other' }];
          other.source = [{ name: 'Untouched' }];
          grid.append(other);
        }, secondaryGrid);
        await page.waitForChanges();
      }
      await page.locator('#workflow-grid').evaluate((grid) => {
        const input = (
          grid.getRootNode() as Document | ShadowRoot
        ).querySelector<HTMLInputElement>('[aria-label="Application input"]')!;
        // The application opens a control while the clicked cell's overlay is
        // rendering. The earlier pointer focus must not take ownership again.
        grid.addEventListener('beforefocusrender', () => input.focus(), {
          once: true,
        });
      });
      const grid = page.locator('#workflow-grid');
      const input = page.getByRole('textbox', { name: 'Application input' });
      const first = grid.getByRole('gridcell', { name: 'First', exact: true });
      const next = grid.getByRole('gridcell', { name: 'Next', exact: true });
      await expect(input).toBeVisible();
      await first.click();
      await expect
        .poll(() =>
          grid.evaluate((grid: HTMLRevoGridElement) => grid.getFocused()),
        )
        .toMatchObject({ cell: { x: 0, y: 0 } });
      await page.waitForChanges();
      await expect(input).toBeFocused();
      await page.keyboard.type('note');
      await expect(input).toHaveValue('note');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Backspace');
      await page.keyboard.press('Delete');
      await expect(input).toHaveValue('no');
      await page.keyboard.press('Tab');
      await expect(
        page.getByRole('button', { name: 'Application action' }),
      ).toBeFocused();
      await expect(grid.locator('revogr-edit')).toHaveCount(0);
      await expect
        .poll(() => grid.evaluate((grid: HTMLRevoGridElement) => grid.source))
        .toEqual([{ name: 'First' }, { name: 'Next' }]);
      if (placement === 'second grid' || placement === 'nested grid') {
        await expect
          .poll(() =>
            page
              .locator('#other-grid')
              .evaluate((grid: HTMLRevoGridElement) => grid.source),
          )
          .toEqual([{ name: 'Untouched' }]);
      }

      // An intentional new cell focus and editor still take ownership normally.
      await grid.evaluate((grid: HTMLRevoGridElement) =>
        grid.setCellsFocus({ x: 0, y: 1 }, { x: 0, y: 1 }),
      );
      await expect(next).toBeFocused();
      await page.keyboard.press('Enter');
      const editor = grid.locator('revogr-edit input');
      await expect(editor).toBeFocused();
      await editor.fill('Updated');
      await page.keyboard.press('Enter');
      await expect(
        grid.getByRole('gridcell', { name: 'Updated', exact: true }),
      ).toBeVisible();
      await expect
        .poll(() => grid.evaluate((grid: HTMLRevoGridElement) => grid.source))
        .toEqual([{ name: 'First' }, { name: 'Updated' }]);
    });
  }

  test('only applies the newest virtualized cell focus request', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [{ prop: 'name', name: 'Person', size: 160 }],
      source: Array.from({ length: 60 }, (_, index) => ({
        name: `Person ${index + 1}`,
      })),
      height: 240,
      rowSize: 28,
    });

    await dataCell(page, 0, 0).click();
    await expect(dataCell(page, 59, 0)).toHaveCount(0);
    await page.keyboard.down('Control');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.up('Control');

    await expectFocusedCell(page, { x: 0, y: 0 });
    await expect(dataCell(page, 0, 0)).toBeFocused();
    await page.waitForChanges();
    await expect(dataCell(page, 0, 0)).toBeFocused();
  });

  test('extends ranges to every logical edge while preserving the other axis', async ({
    page,
  }) => {
    const columns = Array.from({ length: 8 }, (_, index) => ({
      name: `Column ${index}`,
      prop: `column${index}`,
    }));
    await mountGrid(page, {
      columns,
      source: Array.from({ length: 20 }, (_, row) =>
        Object.fromEntries(
          columns.map((column, columnIndex) => [
            column.prop,
            `${row}-${columnIndex}`,
          ]),
        ),
      ),
      range: true,
    });

    await setCellsFocus(page, { x: 3, y: 7 });
    await page.keyboard.press('Control+Shift+ArrowDown');
    await expectFocusedCell(page, { x: 3, y: 7 });
    await expectSelectedRange(page, { x: 3, y: 7, x1: 3, y1: 19 });

    await page.keyboard.press('Control+Shift+ArrowRight');
    await expectSelectedRange(page, { x: 3, y: 7, x1: 7, y1: 19 });

    await setCellsFocus(page, { x: 3, y: 7 });
    await page.keyboard.press('Meta+Shift+ArrowUp');
    await expectSelectedRange(page, { x: 3, y: 0, x1: 3, y1: 7 });

    await page.keyboard.press('Meta+Shift+ArrowLeft');
    await expectSelectedRange(page, { x: 0, y: 0, x1: 3, y1: 7 });
  });

  test('moves focus without creating a range when range selection is disabled', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: basicColumns(),
      source: Array.from({ length: 10 }, (_, index) => ({
        id: index,
        name: `Name ${index}`,
        role: `Role ${index}`,
        city: `City ${index}`,
      })),
      trimmedRows: { 1: true, 7: true },
      range: false,
    });

    await setCellsFocus(page, { x: 1, y: 1 });
    await page.keyboard.press('Control+Shift+ArrowDown');
    await expectFocusedCell(page, { x: 1, y: 7 });
    await expect
      .poll(() => getSelectedRange(page))
      .toMatchObject({
        x: 1,
        y: 7,
        x1: 1,
        y1: 7,
      });
  });

  test('keeps the focused cell visible during held ArrowRight navigation', async ({
    page,
  }) => {
    const columns = Array.from({ length: 30 }, (_, index) => ({
      name: `Column ${index}`,
      prop: `column${index}`,
      size: 120,
    }));
    const source = [
      Object.fromEntries(
        columns.map((column, index) => [column.prop, `Value ${index}`]),
      ),
    ];

    await mountGrid(page, {
      columns,
      source,
      width: 370,
      height: 180,
    });
    await setCellsFocus(page, { x: 0, y: 0 });

    const expectFocusedColumnVisible = async (expectedColumn: number) => {
      await expect
        .poll(async () => {
          const focused = await callGridMethod<{
            cell?: { x?: number };
          } | null>(page, 'getFocused');
          return focused?.cell?.x;
        })
        .toBe(expectedColumn);

      const focusedCell = dataCell(page, 0, expectedColumn);
      await expect
        .poll(
          async () => {
            if (!(await focusedCell.isVisible())) {
              return false;
            }
            return focusedCell.evaluate((cell) => {
              const viewport = cell.closest<HTMLElement>(
                'revogr-viewport-scroll',
              );
              if (!viewport) {
                return false;
              }
              const viewportRect = viewport.getBoundingClientRect();
              const cellRect = cell.getBoundingClientRect();
              return (
                cellRect.right > viewportRect.left &&
                cellRect.left < viewportRect.right
              );
            });
          },
          {
            message: `focused column ${expectedColumn} did not enter the viewport`,
          },
        )
        .toBe(true);
    };

    await expectFocusedColumnVisible(0);
    let expectedColumn = 0;
    for (const burstSize of [8, 8, 8, 5]) {
      await page.evaluate((repeatCount) => {
        for (let keyIndex = 0; keyIndex < repeatCount; keyIndex += 1) {
          document.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'ArrowRight',
              code: 'ArrowRight',
              bubbles: true,
              cancelable: true,
              repeat: keyIndex > 0,
            }),
          );
        }
      }, burstSize);
      expectedColumn += burstSize;
      await expectFocusedColumnVisible(expectedColumn);
    }
  });
});
