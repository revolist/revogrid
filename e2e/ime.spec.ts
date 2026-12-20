import { expect } from '@playwright/test';
import { test, type E2EPage } from '@stencil/playwright';
import {
  dataCell,
  dispatchClipboardEvent,
  getCopiedText,
  getFocused,
  mountGrid,
  setCellsFocus,
} from './helpers';

async function installImeEditor(page: E2EPage, useColumnType = false) {
  await page.evaluate(async (useColumnType) => {
    const loadModule = Function(
      'return import("/build/index.esm.js")',
    ) as () => Promise<Pick<typeof import('../src'), 'ImeTextEditor'>>;
    const { ImeTextEditor } = await loadModule();
    const grid = document.querySelector('revo-grid')!;
    if (useColumnType) {
      grid.columnTypes = { ime: { editor: ImeTextEditor } };
    }
    grid.columns = grid.columns.map((column) =>
      'prop' in column && (column.prop === 'name' || column.prop === 'locked')
        ? useColumnType
          ? { ...column, columnType: 'ime' }
          : { ...column, editor: ImeTextEditor }
        : column,
    );
  }, useColumnType);
  await page.waitForChanges();
}

test('IME column type keeps the first Korean syllable in the same focused input', async ({
  page,
}) => {
  await mountGrid(page, {
    columns: [{ prop: 'name', name: 'Name' }],
    source: [{ name: 'Original' }, { name: 'Next' }],
  });
  await installImeEditor(page, true);
  await setCellsFocus(page, { x: 0, y: 0 });
  const input = page.locator('revogr-edit input');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');

  // CDP drives Chromium's native composition/input events rather than merely
  // assigning a value, and requires an editable target before the first key.
  const session = await page.context().newCDPSession(page);
  await session.send('Input.imeSetComposition', {
    text: 'ㅇ',
    selectionStart: 1,
    selectionEnd: 1,
  });
  await page.evaluate(() => {
    (window as any).__imeInput = document.activeElement;
  });
  await page.waitForChanges();
  await expect(input).toBeFocused();
  await session.send('Input.imeSetComposition', {
    text: '안',
    selectionStart: 1,
    selectionEnd: 1,
  });
  await session.send('Input.insertText', { text: '안' });
  await session.send('Input.imeSetComposition', {
    text: '녕',
    selectionStart: 1,
    selectionEnd: 1,
  });
  await expect(input).toHaveValue('안녕');
  await page.evaluate(() => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        isComposing: true,
        bubbles: true,
      }),
    );
  });
  await expect(input).toHaveValue('안녕');
  await expect(dataCell(page, 0, 0)).toHaveText('Original');
  expect(
    await page.evaluate(
      () => document.activeElement === (window as any).__imeInput,
    ),
  ).toBe(true);
  await session.send('Input.insertText', { text: '녕' });
  await input.press('Enter');
  await page.waitForChanges();
  await expect(dataCell(page, 0, 0)).toHaveText('안녕');
});

async function readyGrid(page: Parameters<typeof mountGrid>[0]) {
  await mountGrid(page, {
    columns: [
      { prop: 'name', name: 'Name' },
      { prop: 'locked', readonly: true },
      { prop: 'plain' },
    ],
    source: [
      { name: 'Original', locked: 'Locked', plain: 'Plain' },
      { name: 'Next', locked: 'Locked' },
    ],
  });
  await installImeEditor(page);
  await setCellsFocus(page, { x: 0, y: 0 });
  await expect(page.locator('revogr-edit input')).toBeFocused();
}

test('IME fast edit preserves ordinary typing, Escape, Enter and navigation', async ({
  page,
}) => {
  await readyGrid(page);
  const input = page.locator('revogr-edit input');
  await page.keyboard.type('New');
  await expect(input).toHaveValue('New');
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue('');
  await expect(dataCell(page, 0, 0)).toHaveText('Original');
  await page.keyboard.press('Enter');
  await expect(input).toHaveValue('Original');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowDown');
  await expect
    .poll(
      async () =>
        await page.evaluate(
          async () =>
            (await document.querySelector('revo-grid')!.getFocused())?.cell.y,
        ),
    )
    .toBe(1);
  await expect(input).toBeFocused();
  await page.keyboard.type('Saved');
  await page.keyboard.press('Tab');
  await expect(dataCell(page, 1, 0)).toHaveText('Saved');
  await expect(input).toHaveCount(0); // next column is readonly
});

test('IME fast edit respects edit vetoes and readonly grids', async ({
  page,
}) => {
  await readyGrid(page);
  await page.evaluate(() => {
    document
      .querySelector('revo-grid')!
      .addEventListener('beforeeditstart', (e) => e.preventDefault());
  });
  await page.keyboard.type('Rejected');
  await expect(dataCell(page, 0, 0)).toHaveText('Original');
  await expect(page.locator('revogr-edit')).toHaveClass(/editor-prepared/);
  await page.evaluate(() => {
    document.querySelector('revo-grid')!.readonly = true;
  });
  await expect(page.locator('revogr-edit input')).toHaveCount(0);
});

test('IME editor retries composition after a one-time edit veto', async ({
  page,
}) => {
  await readyGrid(page);
  await page.evaluate(() => {
    document
      .querySelector('revo-grid')!
      .addEventListener('beforeeditstart', (event) => event.preventDefault(), {
        once: true,
      });
  });
  const input = page.locator('revogr-edit input');
  const session = await page.context().newCDPSession(page);
  await session.send('Input.imeSetComposition', {
    text: 'ㅇ',
    selectionStart: 1,
    selectionEnd: 1,
  });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await expect(dataCell(page, 0, 0)).toHaveText('Original');

  await session.send('Input.imeSetComposition', {
    text: '안',
    selectionStart: 1,
    selectionEnd: 1,
  });
  await session.send('Input.insertText', { text: '안' });
  await input.press('Enter');
  await expect(dataCell(page, 0, 0)).toHaveText('안');
  await session.detach();
});

test('IME editor uses beforeeditrender positioning while prepared', async ({
  page,
}) => {
  await readyGrid(page);
  await page.evaluate(() => {
    document
      .querySelector('revo-grid')!
      .addEventListener('beforeeditrender', (event) => {
        event.detail.range.x = 1;
        event.detail.range.x1 = 1;
      });
  });
  await setCellsFocus(page, { x: 0, y: 1 });
  const editor = page.locator('revogr-edit');
  await expect(editor).toHaveCSS('left', '100px');
  await page.keyboard.type('New');
  await expect(editor).toHaveCSS('left', '100px');
  await expect(editor.locator('input')).toHaveValue('New');
});

test('IME editor accepts input after beforeeditrender redirects focus', async ({
  page,
}) => {
  await readyGrid(page);
  await page.evaluate(async () => {
    const grid = document.querySelector('revo-grid')!;
    const selection = (await grid.getProviders())!.selection;
    const destination = { x: 0, y: 0 };
    grid.addEventListener(
      'beforeeditrender',
      () => {
        selection.focusByCell(
          selection.focusedStore!.position,
          destination,
          destination,
        );
      },
      { once: true },
    );
  });

  await setCellsFocus(page, { x: 0, y: 1 });
  await expect
    .poll(() => getFocused(page))
    .toMatchObject({
      cell: { x: 0, y: 0 },
    });

  // Render the editor at the redirected position after the hook completes.
  await page.locator('revo-grid').evaluate((grid: HTMLRevoGridElement) => {
    grid.additionalData = {};
  });
  await page.waitForChanges();
  const editor = page.locator('revogr-edit');
  await expect
    .poll(() =>
      editor.evaluate((element: HTMLRevogrEditElement) => element.editCell?.y),
    )
    .toBe(0);
  const input = editor.locator('input');
  await input.focus();
  await page.keyboard.type('New');
  await expect(input).toHaveValue('New');
  await input.press('Enter');
  await expect(dataCell(page, 0, 0)).toHaveText('New');
  await expect(dataCell(page, 1, 0)).toHaveText('Next');
});

test('IME fast edit keeps clipboard and clear actions on the selected cell', async ({
  page,
}) => {
  await readyGrid(page);
  expect(await getCopiedText(page)).toBe('Original');
  await dispatchClipboardEvent(page, 'paste', 'Pasted');
  await expect(dataCell(page, 0, 0)).toHaveText('Pasted');
  await expect(page.locator('revogr-edit')).toHaveClass(/editor-prepared/);
  await page.keyboard.press('Delete');
  await expect(dataCell(page, 0, 0)).toHaveText('');
  await expect(page.locator('revogr-edit')).toHaveClass(/editor-prepared/);
});

test('IME editor opts in per column and refocuses a clicked cell', async ({
  page,
}) => {
  await readyGrid(page);
  const plain = dataCell(page, 0, 2);
  await plain.click();
  await expect(page.locator('revogr-edit input')).toHaveCount(0);
  await expect(plain).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('revogr-edit input')).toHaveValue('Plain');
  await page.keyboard.press('Escape');
  await expect(page.locator('revogr-edit input')).toHaveCount(0);

  const ime = dataCell(page, 0, 0);
  await ime.click();
  await expect(page.locator('revogr-edit input')).toBeFocused();
  await ime.focus();
  await expect(page.locator('revogr-edit input')).toBeFocused();
  await ime.click();
  await expect(page.locator('revogr-edit input')).toBeFocused();
  await page.evaluate(() => {
    document.querySelector('revo-grid')!.columns = [
      {
        prop: 'name',
        editor: class {
          render(h: any) {
            return h('input', { 'data-custom-editor': true });
          }
        },
      },
    ];
  });
  await expect(page.locator('revogr-edit input')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-custom-editor]')).toHaveCount(1);
});

test('IME fast edit autosaves active edits but never empty ready inputs', async ({
  page,
}) => {
  await readyGrid(page);
  await page.evaluate(() => {
    document.querySelector('revo-grid')!.applyOnClose = true;
  });
  await setCellsFocus(page, { x: 0, y: 1 });
  await expect(dataCell(page, 0, 0)).toHaveText('Original');
  await page.keyboard.type('Autosaved');
  await setCellsFocus(page, { x: 0, y: 0 });
  await expect(dataCell(page, 1, 0)).toHaveText('Autosaved');
});

// Representative preedit/conversion sequences. CDP exercises the browser's
// composition lifecycle; it does not run an OS IME's conversion dictionary.
const compositionCases = [
  {
    language: 'Japanese',
    segments: [
      { preedit: ['n', 'に', 'にほん', '日本'], committed: '日本' },
      { preedit: ['g', 'ご', '語'], committed: '語' },
    ],
  },
  {
    language: 'Simplified Chinese',
    segments: [
      { preedit: ['n', 'ni', '你'], committed: '你' },
      { preedit: ['h', 'hao', '好'], committed: '好' },
    ],
  },
  {
    language: 'Traditional Chinese',
    segments: [
      { preedit: ['ㄓ', 'ㄓㄨㄥ', '中'], committed: '中' },
      { preedit: ['ㄨ', 'ㄨㄣ', '文'], committed: '文' },
    ],
  },
  {
    language: 'Hindi',
    segments: [
      { preedit: ['k', 'क', 'कि'], committed: 'कि' },
      { preedit: ['t', 'त', 'ताब'], committed: 'ताब' },
    ],
  },
  {
    language: 'Vietnamese',
    segments: [
      { preedit: ['t', 'tie', 'tiê', 'tiếng'], committed: 'tiếng' },
      { preedit: [' ', ' V', ' Việt'], committed: ' Việt' },
    ],
  },
  {
    language: 'French dead-key accents',
    segments: [
      { preedit: ['´', 'é'], committed: 'é' },
      { preedit: ['^', 'ê'], committed: 'ê' },
    ],
  },
];

for (const { language, segments } of compositionCases) {
  test(`IME fast edit preserves ${language} conversion, confirmation and cancellation`, async ({
    page,
  }) => {
    await readyGrid(page);
    const input = page.locator('revogr-edit input');
    const originalInput = await input.elementHandle();
    const session = await page.context().newCDPSession(page);
    let committed = '';

    for (const { preedit, committed: segment } of segments) {
      for (const text of preedit) {
        await session.send('Input.imeSetComposition', {
          text,
          selectionStart: text.length,
          selectionEnd: text.length,
        });
        await page.waitForChanges();
        await expect(input).toHaveValue(committed + text);
        await expect(input).toBeFocused();
        expect(
          await originalInput!.evaluate((el) => el === document.activeElement),
        ).toBe(true);
      }

      // Candidate-confirmation/navigation keys belong to the IME, including
      // keyboard events that omit isComposing during native composition.
      await input.evaluate((el) => {
        for (const key of ['Enter', 'Tab', 'Escape', 'ArrowLeft']) {
          el.dispatchEvent(
            new KeyboardEvent('keydown', {
              key,
              code: key,
              isComposing: true,
              bubbles: true,
              cancelable: true,
            }),
          );
        }
        el.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      await expect(input).toHaveValue(committed + preedit[preedit.length - 1]);
      await expect(input).toBeFocused();
      await expect(dataCell(page, 0, 0)).toHaveText('Original');
      await session.send('Input.insertText', { text: segment });
      committed += segment;
      await expect(input).toHaveValue(committed);
    }

    await input.press('Enter');
    await expect(dataCell(page, 0, 0)).toHaveText(committed);

    // A second edit must start clean, and cancelling a composition must not
    // replace the cell's existing value or leave preedit text in the next edit.
    await setCellsFocus(page, { x: 0, y: 1 });
    await expect(input).toBeFocused();
    await session.send('Input.imeSetComposition', {
      text: segments[0].preedit[0],
      selectionStart: 1,
      selectionEnd: 1,
    });
    await page.waitForChanges();
    await session.send('Input.imeSetComposition', {
      text: '',
      selectionStart: 0,
      selectionEnd: 0,
    });
    await input.press('Escape');
    await expect(dataCell(page, 1, 0)).toHaveText('Next');
    await expect(input).toHaveValue('');
    await expect(page.locator('revogr-edit')).toHaveClass(/editor-prepared/);
    await session.detach();
  });
}

async function cancelInitialImeInput(page: E2EPage) {
  // Cancel in the same browser task as the first input, before an active
  // editor render can update the virtual DOM's empty value.
  await page
    .locator('revogr-edit input')
    .evaluate((element: HTMLInputElement) => {
      element.value = 'Discarded';
      element.dispatchEvent(new InputEvent('input', { bubbles: true }));
      element.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
}

test('IME fast edit keeps the first character after Escape through a prepared render', async ({
  page,
}) => {
  await readyGrid(page);
  await cancelInitialImeInput(page);
  const input = page.locator('revogr-edit input');
  await expect(input).toHaveValue('');

  await input.evaluate((element: HTMLInputElement) => {
    // Queue a render of the prepared editor before the new active edit renders.
    element.closest('revogr-edit')!.additionalData = {};
    element.value = 'S';
    element.dispatchEvent(
      new InputEvent('input', { bubbles: true, data: 'S' }),
    );
  });

  await expect(page.locator('revogr-edit')).not.toHaveClass(/editor-prepared/);
  await expect(input).toHaveValue('S');
  await page.keyboard.type('aved');
  await input.press('Enter');
  await expect(dataCell(page, 0, 0)).toHaveText('Saved');
});

test('IME fast edit autosaves a new session after cancelling the previous one', async ({
  page,
}) => {
  await readyGrid(page);
  await page.evaluate(() => {
    document.querySelector('revo-grid')!.applyOnClose = true;
  });
  const input = page.locator('revogr-edit input');
  await cancelInitialImeInput(page);
  await expect(input).toHaveValue('');
  await expect(dataCell(page, 0, 0)).toHaveText('Original');
  await page.keyboard.type('Saved after cancellation');
  await setCellsFocus(page, { x: 0, y: 1 });
  await expect(dataCell(page, 0, 0)).toHaveText('Saved after cancellation');
});
