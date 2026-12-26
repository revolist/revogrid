import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import type { EditorBase } from '../src';
import {
  SELECTORS,
  buildColumns,
  cancelEditCellValue,
  callGridMethod,
  dataCell,
  editCellValue,
  getSelectedRange,
  mountGrid,
  pinnedCornerCell,
  pinnedTopCell,
  setCellsFocus,
  type SampleRow,
} from './helpers';

test.describe('editing', () => {
  test('commits edits and restores cell focus after Escape', async ({
    page,
  }) => {
    const source: SampleRow[] = [
      { id: 1, name: 'Alice', role: 'Engineer', city: 'Lisbon' },
      { id: 2, name: 'Ben', role: 'Designer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      { prop: 'role', name: 'Role' },
    ]);

    await mountGrid(page, { columns, source });
    // Escape must discard the draft even when other dismissal paths save it.
    await page.locator(SELECTORS.grid).evaluate((grid: HTMLRevoGridElement) => {
      grid.applyOnClose = true;
    });

    await editCellValue(page, 0, 'name', 'Alicia');
    await expect(page.locator(SELECTORS.editInput)).toHaveCount(0);
    await expect(dataCell(page, 0, 1)).toHaveText('Alicia');
    await expect(dataCell(page, 1, 1)).toBeFocused();

    await cancelEditCellValue(page, 1, 'name', 'Benny');
    await expect(page.locator(SELECTORS.editInput)).toHaveCount(0);
    await expect(dataCell(page, 1, 1)).toHaveText('Ben');
    await expect(dataCell(page, 1, 1)).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await expect(dataCell(page, 1, 2)).toBeFocused();
  });

  test('keeps a new editor open when Enter navigation is superseded', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [{ name: 'Alice' }, { name: 'Ben' }, { name: 'Cora' }],
    });

    const editor = page.locator(SELECTORS.editInput);
    await dataCell(page, 0, 0).dblclick();
    await editor.fill('Alicia');
    await dataCell(page, 2, 0).evaluate((target) => {
      const grid = target.closest('revo-grid')!;
      grid.addEventListener(
        'afteredit',
        () => {
          const { left, top } = target.getBoundingClientRect();
          const mouse = { bubbles: true, clientX: left + 5, clientY: top + 5 };
          target.dispatchEvent(new MouseEvent('mousedown', mouse));
          target.dispatchEvent(new MouseEvent('dblclick', mouse));
        },
        { once: true },
      );
    });

    await page.clock.install();
    await editor.press('Enter');
    // Finish the commit, the pending navigation and its repaint.
    await page.clock.runFor(150);

    await expect(dataCell(page, 0, 0)).toHaveText('Alicia');
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('Cora');
    await editor.fill('Corinne');
    await editor.press('Enter');
    await expect(dataCell(page, 2, 0)).toHaveText('Corinne');
    await expect(editor).toHaveCount(0);
  });

  test('restores Escape focus when accessibility is disabled', async ({
    page,
  }) => {
    await mountGrid(page, {
      accessible: false,
      columns: buildColumns([{ prop: 'name' }]),
      source: [{ name: 'Alice' }],
    });

    const cell = dataCell(page, 0, 0);
    await expect(cell).toHaveText('Alice');
    expect(await cell.getAttribute('tabindex')).toBeNull();

    await cancelEditCellValue(page, 0, 'name', 'Discarded');

    await expect(page.locator(SELECTORS.editInput)).toHaveCount(0);
    await expect(cell).toHaveText('Alice');
    await expect(cell).toBeFocused();
    await expect(cell).toHaveAttribute('tabindex', '-1');
  });

  test('restores Escape focus to the edited pinned pane without reselecting', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([
        { prop: 'account', pin: 'colPinStart' },
        { prop: 'note' },
      ]),
      source: [{ account: 'Main account', note: 'Main note' }],
      pinnedTopSource: [{ account: 'Pinned account', note: 'Pinned note' }],
      rowHeaders: true,
      range: true,
    });

    const corner = pinnedCornerCell(page, 'rowPinStart', 'colPinStart', 0);
    const main = dataCell(page, 0, 0);
    await expect(main).toHaveText('Main note');
    await corner.click();
    await page.keyboard.press('Enter');
    const editor = page.locator(SELECTORS.editInput);
    await expect(editor).toBeFocused();
    await editor.fill('Discarded');

    const grid = page.locator(SELECTORS.grid);
    await grid.evaluate((element) => {
      element.addEventListener('beforecellfocusinit', () => {
        element.setAttribute('data-reselected', '');
      });
    });

    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(corner).toHaveText('Pinned account');
    await expect(corner).toBeFocused();
    await expect(main).not.toBeFocused();
    expect(await grid.getAttribute('data-reselected')).toBeNull();
  });

  test('restores Escape focus after moving a column between panes', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([
        { prop: 'account', pin: 'colPinStart' },
        { prop: 'note' },
      ]),
      source: [{ account: 'Main account', note: 'Main note' }],
      pinnedTopSource: [{ account: 'Pinned account', note: 'Pinned note' }],
      rowHeaders: true,
    });

    const grid = page.locator(SELECTORS.grid);
    const corner = pinnedCornerCell(page, 'rowPinStart', 'colPinStart', 0);
    const top = pinnedTopCell(page, 0, 0);
    const editor = page.locator(SELECTORS.editInput);
    await expect(corner).toHaveText('Pinned account');

    for (const pin of [undefined, 'colPinStart'] as const) {
      await grid.evaluate((element: HTMLRevoGridElement, pin) => {
        element.columns = [{ prop: 'account', pin }, { prop: 'note' }];
      }, pin);
      const cell = pin ? corner : top;
      await expect(cell).toHaveText('Pinned account');
      await cell.click();
      await page.keyboard.press('Enter');
      await expect(editor).toBeFocused();
      await editor.fill('Discarded');

      await page.keyboard.press('Escape');
      await expect(editor).toHaveCount(0);
      await expect(cell).toHaveText('Pinned account');
      await expect(cell).toBeFocused();
    }
  });

  test('does not restore grid focus after an outside click closes the editor', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [{ name: 'Alice' }],
    });
    const outsideInput = page.getByLabel('Outside input');
    await page.evaluate(() => {
      const input = document.createElement('input');
      input.setAttribute('aria-label', 'Outside input');
      document.body.append(input);
    });

    await dataCell(page, 0, 0).dblclick();
    const editor = page.locator(SELECTORS.editInput);
    await expect(editor).toBeFocused();
    await editor.fill('Discarded');

    await outsideInput.click();
    await expect(editor).toHaveCount(0);
    await expect(dataCell(page, 0, 0)).toHaveText('Alice');
    await expect(outsideInput).toBeFocused();
  });

  test('cancels a custom editor that saves when focus moves to another control', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name', editor: 'saveOnBlur' }]),
      source: [{ name: 'Alice' }],
    });
    await page.locator(SELECTORS.grid).evaluate((grid: HTMLRevoGridElement) => {
      grid.editors = {
        saveOnBlur: (_column, save) => ({
          componentDidRender() {
            if (this.element instanceof HTMLInputElement) {
              this.element.focus();
            }
          },
          render(h) {
            return h('input', {
              onBlur: (event: FocusEvent) => {
                if (
                  event.relatedTarget &&
                  event.target instanceof HTMLInputElement
                ) {
                  save(event.target.value, true);
                }
              },
            });
          },
        }),
      };
    });

    const cell = dataCell(page, 0, 0);
    await cell.dblclick();
    const editor = page.locator(SELECTORS.editInput);
    await expect(editor).toBeFocused();
    await editor.fill('Discarded');

    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(cell).toHaveText('Alice');
    await expect(cell).toBeFocused();
  });

  test('preserves application focus outside a shadow-hosted grid on Escape', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [{ name: 'Alice' }],
    });
    await page.locator(SELECTORS.grid).evaluate((grid: HTMLRevoGridElement) => {
      const host = document.createElement('div');
      const outsideInput = document.createElement('input');
      outsideInput.setAttribute('aria-label', 'Outside input');
      host.style.height = '100%';
      grid.after(host);
      document.body.append(outsideInput);
      const shadow = host.attachShadow({ mode: 'open' });
      document
        .querySelectorAll('style')
        .forEach((style) => shadow.append(style.cloneNode(true)));
      shadow.append(grid);
      grid.applyOnClose = true;
      grid.addEventListener('canceledit', () => outsideInput.focus(), {
        once: true,
      });
    });
    await page.waitForChanges();

    await dataCell(page, 0, 0).dblclick();
    const editor = page.locator(SELECTORS.editInput);
    await expect(editor).toBeFocused();
    await editor.fill('Discarded');

    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(dataCell(page, 0, 0)).toHaveText('Alice');
    await expect(page.getByLabel('Outside input')).toBeFocused();
  });

  test('preserves a range change during Escape cancellation', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [{ name: 'Alice' }, { name: 'Ben' }],
      range: true,
    });

    const cell = dataCell(page, 0, 0);
    await cell.dblclick();
    const editor = page.locator(SELECTORS.editInput);
    await expect(editor).toBeFocused();
    await editor.fill('Discarded');

    const selectedRange = { x: 0, y: 0, x1: 0, y1: 1 };
    await page
      .locator(SELECTORS.grid)
      .evaluate(async (grid: HTMLRevoGridElement, range) => {
        const { selection } = (await grid.getProviders())!;
        grid.addEventListener(
          'canceledit',
          () => selection.focusedStore!.entity.setRangeArea(range),
          { once: true },
        );
      }, selectedRange);

    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(cell).toHaveText('Alice');
    await expect
      .poll(() => getSelectedRange(page))
      .toMatchObject(selectedRange);
    await expect(page.locator('body')).toBeFocused();
  });

  test('does not restore Escape focus to a replacement row at the same index', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [{ name: 'Original' }],
    });

    const cell = dataCell(page, 0, 0);
    const editor = page.locator(SELECTORS.editInput);
    await cell.dblclick();
    await expect(editor).toBeFocused();
    await editor.fill('Discarded');

    await page.locator(SELECTORS.grid).evaluate((grid: HTMLRevoGridElement) => {
      grid.addEventListener(
        'canceledit',
        () => {
          grid.source = [{ name: 'Replacement' }];
        },
        { once: true },
      );
    });

    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(cell).toHaveText('Replacement');
    await expect(cell).not.toBeFocused();
  });

  for (const key of ['Tab', 'Escape']) {
    test(`leaves ${key} to the input while composition is active`, async ({
      page,
    }) => {
      await mountGrid(page, {
        columns: buildColumns([{ prop: 'name' }, { prop: 'next' }]),
        source: [{ name: 'Alice', next: 'Next' }],
      });

      const cell = dataCell(page, 0, 0);
      const editor = page.locator(SELECTORS.editInput);
      await cell.dblclick();
      await expect(editor).toBeFocused();
      await editor.fill('Draft');
      await page.clock.install();
      await editor.dispatchEvent('keydown', {
        key,
        code: key,
        isComposing: true,
      });
      // Flush the keyboard navigation queue and any following render.
      await page.clock.runFor(150);
      await expect(editor).toBeFocused();
      await expect(editor).toHaveValue('Draft');

      await page.keyboard.press('Enter');
      await expect(editor).toHaveCount(0);
      await expect(cell).toHaveText('Draft');
    });
  }

  test('honors application prevention of the default editor commit', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [{ name: 'Alice' }],
    });

    const cell = dataCell(page, 0, 0);
    const editor = page.locator(SELECTORS.editInput);
    await cell.dblclick();
    await expect(editor).toBeFocused();
    await editor.fill('Draft');

    await page.locator(SELECTORS.grid).evaluate((grid) => {
      grid.addEventListener('keydown', (event) => event.preventDefault(), {
        capture: true,
        once: true,
      });
    });

    await page.keyboard.press('Enter');
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('Draft');
    await expect(cell).toHaveText('Alice');
    await page.keyboard.press('Enter');
    await expect(editor).toHaveCount(0);
    await expect(cell).toHaveText('Draft');
  });

  test('lets Escape dismiss an editor before its native dialog', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [{ name: 'Alice' }],
    });
    await page.locator(SELECTORS.grid).evaluate((grid) => {
      const wrapper = grid.parentElement!;
      const dialog = document.createElement('dialog');
      wrapper.after(dialog);
      dialog.append(wrapper);
      dialog.showModal();
    });
    await page.waitForChanges();

    const cell = dataCell(page, 0, 0);
    const editor = page.locator(SELECTORS.editInput);
    const dialog = page.locator('dialog');
    await cell.dblclick();
    await expect(editor).toBeFocused();
    await editor.fill('Discarded');

    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(cell).toHaveText('Alice');
    await expect(cell).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  for (const [key, result] of [
    ['Escape', 'Inner cell'],
    ['Enter', 'Edited child'],
  ]) {
    test(`handles ${key} in the child grid editor before the parent editor`, async ({
      page,
    }) => {
      await mountGrid(
        page,
        {
          columns: buildColumns([{ prop: 'name' }]),
          source: [{ name: 'Outer cell' }],
        },
        'revo-grid revo-grid { width: 360px; height: 150px; }',
      );
      await page
        .locator(SELECTORS.grid)
        .evaluate((grid: HTMLRevoGridElement) => {
          const childColumns = [{ prop: 'name', name: 'Name' }];
          const childSource = [{ name: 'Inner cell' }];
          class NestedEditor {
            render(h: Parameters<EditorBase['render']>[0]) {
              return h('div', null, [
                h('input', { 'aria-label': 'Outer draft' }),
                h('revo-grid', {
                  'aria-label': 'Child grid',
                  columns: childColumns,
                  source: childSource,
                }),
              ]);
            }
          }
          grid.editors = { nested: NestedEditor };
          grid.columns = [{ prop: 'name', name: 'Name', editor: 'nested' }];

          const wrapper = grid.parentElement!;
          const dialog = document.createElement('dialog');
          wrapper.after(dialog);
          dialog.append(wrapper);
          dialog.showModal();
        });

      await page
        .getByRole('gridcell', { name: 'Outer cell', exact: true })
        .dblclick();
      const outerInput = page.getByRole('textbox', { name: 'Outer draft' });
      await outerInput.fill('Keep this draft open');
      const child = page.locator('revo-grid[aria-label="Child grid"]');
      const innerCell = child.getByRole('gridcell', { name: 'Inner cell' });
      await expect(innerCell).toBeVisible();
      await child.evaluate((grid: HTMLRevoGridElement) =>
        grid.setCellsFocus({ x: 0, y: 0 }, { x: 0, y: 0 }),
      );
      await innerCell.focus();
      await page.keyboard.press('Enter');
      const innerInput = child.getByRole('textbox');
      await innerInput.fill('Edited child');
      const cancels = await page.spyOnEvent('canceledit');
      const commits = await page.spyOnEvent('afteredit');

      await page.keyboard.press(key);
      await expect(innerInput).toHaveCount(0);
      const childResult = child.getByRole('gridcell', { name: result });
      await expect(childResult).toBeVisible();
      if (key === 'Escape') {
        await expect(childResult).toBeFocused();
        expect(cancels.length).toBe(1);
      }
      await expect(outerInput).toHaveValue('Keep this draft open');
      await expect(page.getByRole('dialog')).toBeVisible();

      await outerInput.focus();
      await page.keyboard.press('Escape');
      await expect(outerInput).toHaveCount(0);
      await expect(
        page.getByRole('gridcell', { name: 'Outer cell' }),
      ).toBeVisible();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(commits.length).toBe(key === 'Enter' ? 1 : 0);
    });
  }

  test('leaves Escape in an unrelated native dialog', async ({ page }) => {
    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }]),
      source: [{ name: 'Alice' }],
    });
    const cell = dataCell(page, 0, 0);
    const editor = page.locator(SELECTORS.editInput);
    await cell.dblclick();
    await expect(editor).toBeFocused();
    await editor.fill('Draft');

    await page.evaluate(() => {
      const dialog = document.createElement('dialog');
      const button = document.createElement('button');
      button.textContent = 'Dialog action';
      dialog.append(button);
      document.body.append(dialog);
      dialog.showModal();
    });
    const dialog = page.locator('dialog');
    await expect(dialog.getByRole('button')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(editor).toHaveValue('Draft');
    await expect(cell).toHaveText('Alice');
  });

  test('cancels a pending edit when the application replaces its target during beforeedit', async ({
    page,
  }) => {
    const source = [
      { id: 1, name: 'Removed', role: 'Engineer' },
      { id: 2, name: 'Neighbor', role: 'Designer' },
    ];
    const replacement = [
      { id: 3, name: 'Replacement', role: 'Manager' },
      source[1],
    ];

    await mountGrid(page, {
      columns: buildColumns([{ prop: 'name' }, { prop: 'role' }]),
      source,
    });
    await page.evaluate((nextSource) => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      grid.addEventListener(
        'beforeedit',
        (event) => {
          event.preventDefault();
          grid.source = nextSource;
        },
        { once: true },
      );
    }, replacement);

    await editCellValue(page, 0, 'name', 'Discarded');
    await expect(dataCell(page, 0, 0)).toHaveText('Replacement');
    expect(await callGridMethod(page, 'getSource')).toEqual(replacement);

    await editCellValue(page, 0, 'name', 'Committed');
    await expect(dataCell(page, 0, 0)).toHaveText('Committed');
    expect(await callGridMethod(page, 'getSource')).toEqual([
      { ...replacement[0], name: 'Committed' },
      replacement[1],
    ]);
  });

  test('does not start editing from browser shortcut keys', async ({
    page,
  }) => {
    const source: SampleRow[] = [
      { id: 1, name: 'Alice', role: 'Engineer', city: 'Lisbon' },
      { id: 2, name: 'Ben', role: 'Designer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      { prop: 'role', name: 'Role' },
    ]);

    await mountGrid(page, {
      columns,
      source,
    });

    await setCellsFocus(page, { x: 1, y: 0 });

    const shortcutModifier = process.platform === 'darwin' ? 'Meta' : 'Control';

    await page.keyboard.press(`${shortcutModifier}+F`);
    await page.waitForChanges();
    await expect(page.locator(SELECTORS.editInput)).toHaveCount(0);

    await page.keyboard.press('Escape');
    await page.keyboard.press(`${shortcutModifier}+P`);
    await page.waitForChanges();
    await expect(page.locator(SELECTORS.editInput)).toHaveCount(0);
  });

  test('starts editing from Enter and printable keyboard input', async ({
    page,
  }) => {
    const source: SampleRow[] = [
      { id: 1, name: 'Alice', role: 'Engineer', city: 'Lisbon' },
      { id: 2, name: 'Ben', role: 'Designer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      { prop: 'role', name: 'Role' },
    ]);

    await mountGrid(page, {
      columns,
      source,
    });

    await setCellsFocus(page, { x: 1, y: 0 });
    await page.keyboard.press('Enter');
    await page.waitForChanges();
    await expect(page.locator(SELECTORS.editInput)).toBeVisible();
    await expect(page.locator(SELECTORS.editInput)).toHaveValue('Alice');

    await page.keyboard.press('Escape');
    await page.waitForChanges();

    await setCellsFocus(page, { x: 1, y: 1 });
    await page.keyboard.press('Z');
    await page.waitForChanges();
    await expect(page.locator(SELECTORS.editInput)).toBeVisible();
    await expect(page.locator(SELECTORS.editInput)).toHaveValue('Z');
  });

  test('does not scroll the grid when Space starts editing', async ({
    page,
  }) => {
    const source: SampleRow[] = Array.from({ length: 40 }, (_, index) => ({
      id: index + 1,
      name: `Person ${index + 1}`,
      role: 'Engineer',
      city: 'Lisbon',
    }));

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      { prop: 'role', name: 'Role' },
    ]);

    await mountGrid(page, {
      columns,
      source,
      height: 240,
    });

    await setCellsFocus(page, { x: 1, y: 0 });

    const verticalViewport = page.locator(
      `${SELECTORS.mainViewport} .vertical-inner`,
    );
    await expect(verticalViewport).toHaveJSProperty('scrollTop', 0);

    await page.keyboard.press('Space');
    await page.waitForChanges();

    await expect(page.locator(SELECTORS.editInput)).toBeVisible();
    await expect(page.locator(SELECTORS.editInput)).toHaveValue(' ');
    await expect(verticalViewport).toHaveJSProperty('scrollTop', 0);
  });

  test('preserves Space scrolling when editing is readonly', async ({
    page,
  }) => {
    const source: SampleRow[] = Array.from({ length: 40 }, (_, index) => ({
      id: index + 1,
      name: `Person ${index + 1}`,
      role: 'Engineer',
      city: 'Lisbon',
    }));

    for (const readonlyMode of ['grid', 'column'] as const) {
      const columns = buildColumns([
        { prop: 'id', name: 'ID' },
        {
          prop: 'name',
          name: 'Name',
          readonly: readonlyMode === 'column',
        },
        { prop: 'role', name: 'Role' },
      ]);

      await mountGrid(page, {
        columns,
        source,
        height: 240,
        readonly: readonlyMode === 'grid',
      });

      await setCellsFocus(page, { x: 1, y: 0 });

      const verticalViewport = page.locator(
        `${SELECTORS.mainViewport} .vertical-inner`,
      );
      await verticalViewport.evaluate((element: HTMLElement) => {
        element.scrollTop = 0;
        element.dispatchEvent(new Event('scroll', { bubbles: true }));
      });
      await page.waitForChanges();
      await expect(verticalViewport).toHaveJSProperty('scrollTop', 0);

      await page.keyboard.press('Space');
      await page.waitForChanges();

      await expect(page.locator(SELECTORS.editInput)).toHaveCount(0);
      await expect
        .poll(() =>
          verticalViewport.evaluate(
            (element: HTMLElement) => element.scrollTop,
          ),
        )
        .toBeGreaterThan(0);
    }
  });

  test('preserves Space scrolling when edit start is canceled', async ({
    page,
  }) => {
    const source: SampleRow[] = Array.from({ length: 40 }, (_, index) => ({
      id: index + 1,
      name: `Person ${index + 1}`,
      role: 'Engineer',
      city: 'Lisbon',
    }));

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      { prop: 'role', name: 'Role' },
    ]);

    await mountGrid(page, {
      columns,
      source,
      height: 240,
    });

    await page.locator(SELECTORS.grid).evaluate((grid: HTMLRevoGridElement) => {
      grid.addEventListener(
        'beforeeditstart',
        (event) => event.preventDefault(),
        { once: true },
      );
    });
    await setCellsFocus(page, { x: 1, y: 0 });

    const verticalViewport = page.locator(
      `${SELECTORS.mainViewport} .vertical-inner`,
    );
    await expect(verticalViewport).toHaveJSProperty('scrollTop', 0);

    await page.keyboard.press('Space');
    await page.waitForChanges();

    await expect(page.locator(SELECTORS.editInput)).toHaveCount(0);
    await expect
      .poll(() =>
        verticalViewport.evaluate((element: HTMLElement) => element.scrollTop),
      )
      .toBeGreaterThan(0);
  });

  test('keeps rapid printable input while editor is mounting', async ({
    page,
  }) => {
    const source: SampleRow[] = [
      { id: 1, name: '', role: 'Engineer', city: 'Lisbon' },
      { id: 2, name: '', role: 'Designer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      { prop: 'role', name: 'Role' },
    ]);

    await mountGrid(page, {
      columns,
      source,
    });

    await setCellsFocus(page, { x: 1, y: 0 });

    const barcode = 'CHNLB10022502988';
    await page.evaluate((value) => {
      for (const key of value) {
        if (key >= 'A' && key <= 'Z') {
          document.dispatchEvent(
            new KeyboardEvent('keydown', {
              bubbles: true,
              cancelable: true,
              key: 'Shift',
              code: 'ShiftLeft',
            }),
          );
        }

        document.dispatchEvent(
          new KeyboardEvent('keydown', {
            bubbles: true,
            cancelable: true,
            key,
            code: key >= 'A' && key <= 'Z' ? `Key${key}` : `Digit${key}`,
          }),
        );
      }
    }, barcode);
    await page.waitForChanges();

    await expect(page.locator(SELECTORS.editInput)).toBeVisible();
    await expect(page.locator(SELECTORS.editInput)).toHaveValue(barcode);

    await page.locator(SELECTORS.editInput).press('Enter');
    await page.waitForChanges();
    await expect(dataCell(page, 0, 1)).toHaveText(barcode);
  });

  test('keeps input typed natively right after a keystroke buffered while the editor was mounting', async ({
    page,
  }) => {
    const source: SampleRow[] = [
      { id: 1, name: '', role: 'Engineer', city: 'Lisbon' },
      { id: 2, name: '', role: 'Designer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      { prop: 'role', name: 'Role' },
    ]);

    await mountGrid(page, {
      columns,
      source,
    });

    await setCellsFocus(page, { x: 1, y: 0 });

    // First key opens the editor and its input takes focus.
    await page.keyboard.press('C');
    const input = page.locator(SELECTORS.editInput);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('C');

    // A scanner keeps emitting while the input mounts and gets focus: one key
    // still reaches the grid with a target outside the input, and the next
    // one is typed natively into the input before the grid re-rendered.
    await page.evaluate(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          key: 'H',
          code: 'KeyH',
        }),
      );
      const editInput = document.querySelector<HTMLInputElement>(
        'revo-grid revogr-edit input',
      );
      editInput.value += 'N';
    });
    await page.waitForChanges();

    await expect(input).toHaveValue('CHN');

    await input.press('Enter');
    await page.waitForChanges();
    await expect(dataCell(page, 0, 1)).toHaveText('CHN');
  });

  test('starts editing from AltGr printable characters', async ({ page }) => {
    const source: SampleRow[] = [
      { id: 1, name: 'Alice', role: 'Engineer', city: 'Lisbon' },
      { id: 2, name: 'Ben', role: 'Designer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      { prop: 'role', name: 'Role' },
    ]);

    await mountGrid(page, {
      columns,
      source,
    });

    await setCellsFocus(page, { x: 1, y: 0 });

    await page.evaluate(() => {
      const event = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: '@',
        code: 'KeyQ',
        ctrlKey: true,
        altKey: true,
      });
      Object.defineProperty(event, 'getModifierState', {
        value: (key: string) => key === 'AltGraph',
      });
      document.dispatchEvent(event);
    });
    await page.waitForChanges();

    await expect(page.locator(SELECTORS.editInput)).toBeVisible();
    await expect(page.locator(SELECTORS.editInput)).toHaveValue('@');
  });
});
