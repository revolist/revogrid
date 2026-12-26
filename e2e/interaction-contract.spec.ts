import { expect } from '@playwright/test';
import { test, type E2EPage } from '@stencil/playwright';
import { mountGrid } from './helpers';
import {
  checkEditorCancellation,
  checkGridNavigation,
} from './helpers/interaction-contract';

function keyboardDriver(page: E2EPage) {
  return {
    async press(key: string) {
      await page.keyboard.press(key);
      await page.waitForChanges();
    },
    async readFocus() {
      const activeCell = page.getByRole('gridcell').and(page.locator(':focus'));
      return {
        logicalCell: await page.evaluate(async () => {
          const grid = document.querySelector('revo-grid')!;
          const focus = await grid.getFocused();
          const prop = focus?.column?.prop;
          return prop === undefined ? null : String(prop);
        }),
        browserCell: (await activeCell.count())
          ? await activeCell.getAttribute('data-field', { timeout: 500 })
          : null,
      };
    },
  };
}

async function example(page: E2EPage) {
  await mountGrid(page, {
    columns: [
      { prop: 'name', name: 'Name' },
      { prop: 'city', name: 'City' },
    ],
    source: [{ name: 'Ada', city: 'Lisbon' }],
  });
  await page.evaluate(() => {
    const grid = document.querySelector('revo-grid')!;
    grid.columns = grid.columns.map((column) =>
      'prop' in column
        ? {
            ...column,
            cellProperties: () => ({ 'data-field': String(column.prop) }),
          }
        : column,
    );
  });
  await page.getByRole('gridcell', { name: 'Ada', exact: true }).click();
}

async function editDriver(page: E2EPage, draft: string) {
  await example(page);
  await page.keyboard.press('Enter');
  const editor = page.getByRole('textbox');
  await editor.fill(draft);
  const commits = await page.spyOnEvent('afteredit');
  return {
    editor,
    ...keyboardDriver(page),
    async readEdit() {
      const value = await page.evaluate(async () => {
        const grid = document.querySelector('revo-grid')!;
        const rows = await grid.getSourceStore();
        return rows.get('source')[0].name as string;
      });
      return {
        editorOpen: await editor.isVisible(),
        value,
        commits: commits.length,
      };
    },
  };
}

test('checks restored focus and subsequent navigation after cancelling a draft', async ({
  page,
}) => {
  const driver = await editDriver(page, 'Discard me');
  await checkEditorCancellation(driver, 'name');
  await checkGridNavigation(driver, [{ key: 'ArrowRight', cell: 'city' }]);
});

for (const [pane, key] of [
  ['main', 'ArrowRight'],
  ['colPinStart', 'ArrowRight'],
  ['colPinEnd', 'ArrowLeft'],
] as const) {
  test(`cancels, navigates and immediately types from the ${pane} pane`, async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [
        { prop: 'name', name: 'Name', pin: pane === 'main' ? undefined : pane },
        { prop: 'city', name: 'City' },
      ],
      source: [
        { name: 'Ada', city: 'Lisbon' },
        { name: 'Eve', city: 'Porto' },
      ],
    });
    const trace = await page.evaluateHandle(() => {
      const events: string[] = [];
      const grid = document.querySelector('revo-grid')!;
      for (const name of ['canceledit', 'beforeedit', 'afteredit']) {
        grid.addEventListener(name, () => events.push(name));
      }
      return events;
    });

    const origin = page.getByRole('gridcell', { name: 'Ada', exact: true });
    const editor = page.getByRole('textbox');
    await origin.dblclick();
    await editor.fill('Discard this');
    await page.keyboard.press('Escape');
    await page.keyboard.press(key);
    await page.keyboard.press('x');
    await expect(editor).toHaveValue('x');
    await page.keyboard.press('Enter');

    await expect(origin).toHaveText('Ada');
    await expect(
      page.getByRole('gridcell', { name: 'x', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('gridcell', { name: 'Porto', exact: true }),
    ).toBeFocused();
    expect(await trace.jsonValue()).toEqual([
      'canceledit',
      'beforeedit',
      'afteredit',
    ]);
    await trace.dispose();
  });
}

test('detects an editor that consumes Escape without closing', async ({
  page,
}) => {
  const driver = await editDriver(page, 'Draft');
  await driver.editor.evaluate((input) =>
    input.addEventListener(
      'keydown',
      (event) => {
        if ((event as KeyboardEvent).key === 'Escape') {
          event.stopImmediatePropagation();
        }
      },
      { capture: true },
    ),
  );

  await expect(checkEditorCancellation(driver, 'name')).rejects.toThrow(
    'Escape did not close the editor',
  );
});

test('detects logical movement when a renderer strips the new DOM focus stop', async ({
  page,
}) => {
  await example(page);
  const city = page.getByRole('gridcell', { name: 'Lisbon', exact: true });
  await city.evaluate((cell) => cell.removeAttribute('tabindex'));

  await expect(
    checkGridNavigation(keyboardDriver(page), [
      { key: 'ArrowRight', cell: 'city' },
    ]),
  ).rejects.toThrow('Received logical city, DOM name');
});

test('detects a keyboard handler that prevents grid movement', async ({
  page,
}) => {
  await example(page);
  await page.evaluate(() => {
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'ArrowRight') {
          event.stopPropagation();
        }
      },
      { capture: true, once: true },
    );
  });

  await expect(
    checkGridNavigation(keyboardDriver(page), [
      { key: 'ArrowRight', cell: 'city' },
    ]),
  ).rejects.toThrow('Received logical name, DOM name');
});
