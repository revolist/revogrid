import { expect } from '@playwright/test';
import { test, type E2EPage } from '@stencil/playwright';
import type { BasePlugin } from '../src/plugins/base.plugin';
import {
  SELECTORS,
  buildColumns,
  clickFilterButton,
  dataCell,
  expectVisibleColumnValues,
  mainDataRows,
  mountGrid,
  withHeaderTestId,
  type SampleRow,
} from './helpers';
import { ASYNC_FILTER_ROW_THRESHOLD } from '../src/plugins/filter/filter.constants';

async function nextAnimationFrames(page: E2EPage, count = 2) {
  await page.evaluate(async (frameCount) => {
    for (let frame = 0; frame < frameCount; frame += 1) {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    }
  }, count);
}

test.describe('Turkish text filtering', () => {
  test.use({ locale: 'tr-TR' });

  for (const [operator, expected] of [
    ['contains', 'İZMİR'],
    ['notContains', 'ANKARA'],
  ]) {
    test(`applies ${operator} from the panel with Turkish casing`, async ({
      page,
    }) => {
      await mountGrid(page, {
        columns: [
          {
            prop: 'city',
            name: 'City',
            filter: true,
            ...withHeaderTestId('city-filter'),
          },
        ],
        source: [{ city: 'İZMİR' }, { city: 'ANKARA' }],
        filter: true,
      });
      await clickFilterButton(page, 'city-filter');
      const panel = page.locator(SELECTORS.filterPanel);
      await panel.locator('#add-filter').selectOption(operator);
      await panel.getByPlaceholder('Enter value...').fill('İZMİR');
      await expectVisibleColumnValues(page, 0, [expected]);
    });
  }
});

test.describe('filtering', () => {
  test('preserves custom popup input styles without changing Core filter inputs', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [
        {
          prop: 'name',
          name: 'Name',
          filter: true,
          ...withHeaderTestId('filter-input-ownership'),
        },
      ],
      source: [{ name: 'Alice' }, { name: 'Bob' }],
      filter: true,
    });
    await clickFilterButton(page, 'filter-input-ownership');
    const panel = page.locator(SELECTORS.filterPanel);
    await panel.locator('#add-filter').selectOption('contains');
    const coreInput = panel
      .locator('input[placeholder="Enter value..."]')
      .first();
    await expect(coreInput).toHaveCSS('padding-left', '10px');
    await coreInput.fill('Alice');
    await expectVisibleColumnValues(page, 0, ['Alice']);

    await panel.evaluate((dialog) => {
      const style = document.createElement('style');
      style.textContent =
        '.custom-search-input { padding-left: 32px; margin: 0; }';
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'custom-search-input';
      input.setAttribute('aria-label', 'Custom search');
      dialog.append(style, input);
    });
    const custom = panel.getByRole('textbox', { name: 'Custom search' });
    await expect(custom).toHaveCSS('padding-left', '32px');
    await expect(custom).toHaveCSS('margin-top', '0px');
    await custom.fill('Last');
    await expect(custom).toHaveValue('Last');
  });

  test('ignores empty condition lists in runtime filter configuration', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [
        { prop: 'name', filter: true },
        { prop: 'role', filter: true },
      ],
      source: [
        { name: 'Alice', role: 'Admin' },
        { name: 'Bob', role: 'User' },
      ],
    });
    const grid = page.locator<HTMLRevoGridElement>(SELECTORS.grid);
    await grid.evaluate((element) => {
      element.filter = {
        multiFilterItems: {
          name: [],
          role: [{ id: 0, type: 'eq', value: 'Admin' }],
        },
      };
    });
    await expectVisibleColumnValues(page, 0, ['Alice']);

    await grid.evaluate((element) => {
      element.filter = { multiFilterItems: { role: [] } };
    });
    await expectVisibleColumnValues(page, 0, ['Alice', 'Bob']);
  });

  test('reapplies the same filter configuration after disabling filtering', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [
        {
          prop: 'name',
          name: 'Name',
          filter: true,
          ...withHeaderTestId('restored-filter-header'),
        },
      ],
      source: [{ name: 'Alice' }, { name: 'Bob' }],
    });
    const grid = page.locator<HTMLRevoGridElement>(SELECTORS.grid);
    await grid.evaluate((element) => {
      element.filter = {
        customFilters: {
          isAlice: {
            name: 'Is Alice',
            columnFilterType: 'string',
            func: (value) => value === 'Alice',
          },
        },
        multiFilterItems: {
          name: [{ id: 0, type: 'isAlice', relation: 'and' }],
        },
      };
    });
    await expectVisibleColumnValues(page, 0, ['Alice']);

    await grid.evaluate((element) => {
      const config = element.filter;
      element.filter = false;
      element.filter = config;
    });
    await expectVisibleColumnValues(page, 0, ['Alice']);
    await clickFilterButton(page, 'restored-filter-header');
    const operators = page
      .locator(SELECTORS.filterPanel)
      .getByRole('combobox')
      .first();
    await expect(operators.locator('option[value="isAlice"]')).toHaveCount(1);
  });

  test('enables filtering after mount and applies the initial configuration', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [
        {
          prop: 'name',
          name: 'Name',
          filter: true,
          ...withHeaderTestId('late-filter-header'),
        },
      ],
      source: [{ name: 'Alice' }, { name: 'Bob' }],
    });
    await expectVisibleColumnValues(page, 0, ['Alice', 'Bob']);
    await expect(page.locator('revogr-filter-panel')).toHaveCount(0);

    const grid = page.locator<HTMLRevoGridElement>(SELECTORS.grid);
    await grid.evaluate(async (element) => {
      const [plugin] = (await element.getPlugins()) as BasePlugin[];
      element.registerVNode = [
        () =>
          plugin.h(
            'span',
            { 'data-testid': 'custom-grid-content' },
            'Custom content',
          ),
      ];
    });
    const customContent = page.getByTestId('custom-grid-content');
    await expect(customContent).toHaveText('Custom content');

    await grid.evaluate((element) => {
      element.filter = {
        collection: { name: { type: 'eq', value: 'Alice' } },
      };
    });
    await expect(page.locator('revogr-filter-panel')).toHaveCount(1);
    await expectVisibleColumnValues(page, 0, ['Alice']);
    await expect(customContent).toHaveText('Custom content');

    await grid.evaluate((element) => {
      element.filter = false;
    });
    await expectVisibleColumnValues(page, 0, ['Alice', 'Bob']);
    await grid.evaluate((element) => {
      element.filter = {
        collection: { name: { type: 'eq', value: 'Bob' } },
      };
    });
    await expectVisibleColumnValues(page, 0, ['Bob']);
    await clickFilterButton(page, 'late-filter-header');
    await expect(page.locator(SELECTORS.filterPanel)).toBeVisible();
    await expect(page.locator('revogr-filter-panel')).toHaveCount(1);
  });

  test('filters falsy cell values with text operators', async ({ page }) => {
    await mountGrid(page, {
      columns: [{ prop: 'name' }, { prop: 'value', filter: true }],
      source: [],
      filter: true,
    });
    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      grid.columns = [
        { prop: 'name' },
        { prop: 'value', filter: true, cellTemplate: () => 'Value' },
      ];
      grid.source = [
        { name: 'Zero', value: 0 },
        { name: 'BigInt zero', value: 0n },
        { name: 'False', value: false },
        { name: 'Ten', value: 10 },
      ];
    });
    await page.waitForChanges();
    for (const [type, value, names] of [
      ['contains', '0', ['Zero', 'BigInt zero', 'Ten']],
      ['begins', '0', ['Zero', 'BigInt zero']],
      ['notContains', '0', ['False']],
      ['contains', 'false', ['False']],
      ['begins', 'false', ['False']],
    ] as const) {
      await page.evaluate(
        async ({ type, value }) => {
          const grid =
            document.querySelector<HTMLRevoGridElement>('revo-grid')!;
          await new Promise<void>((resolve) => {
            grid.addEventListener('afterfilterapply', () => resolve(), {
              once: true,
            });
            grid.dispatchEvent(
              new CustomEvent('filter', {
                detail: { value: [{ id: 0, type, value, relation: 'and' }] },
              }),
            );
          });
        },
        { type, value },
      );
      await page.waitForChanges();
      await expectVisibleColumnValues(page, 0, [...names]);
    }
  });

  test('filters nested boxed BigInt using its digits despite toJSON substitutions', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [{ prop: 'name' }, { prop: 'value', filter: true }],
      source: [],
      filter: true,
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
      const value = Object(BigInt('9007199254740993'));
      value.toJSON = () => '2';
      grid.columns = [
        { prop: 'name' },
        { prop: 'value', filter: true, cellTemplate: () => 'Value' },
      ];
      grid.source = [
        { name: 'Object', value: { id: value } },
        { name: 'Array', value: [value] },
        { name: 'Other', value: { id: '2' } },
      ];
    });
    await page.waitForChanges();

    for (const [query, names] of [
      ['9007199254740993', ['Object', 'Array']],
      ['"2"', ['Other']],
    ] as const) {
      await page.evaluate(async (value) => {
        const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
        await new Promise<void>((resolve) => {
          grid.addEventListener('afterfilterapply', () => resolve(), {
            once: true,
          });
          grid.dispatchEvent(
            new CustomEvent('filter', {
              detail: {
                value: [{ id: 0, type: 'contains', value, relation: 'and' }],
              },
            }),
          );
        });
      }, query);
      await page.waitForChanges();
      await expectVisibleColumnValues(page, 0, [...names]);
    }
    expect(errors).toEqual([]);
  });

  for (const type of ['eq', 'contains', 'begins', 'notEq', 'notContains']) {
    test(`filters BigInt and cyclic cell values with ${type}`, async ({
      page,
    }) => {
      await mountGrid(page, {
        columns: [{ prop: 'name' }, { prop: 'value', filter: true }],
        source: [],
        filter: true,
      });
      await page.evaluate(() => {
        const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
        const cyclic: Record<string, unknown> = {};
        cyclic.self = cyclic;
        // Render a label so this test isolates filtering arbitrary source values.
        grid.columns = [
          { prop: 'name' },
          { prop: 'value', filter: true, cellTemplate: () => 'Value' },
        ];
        const overridden = Object(BigInt('9007199254740993'));
        overridden.toString = () => '2';
        const throwing = Object(BigInt('9007199254740993'));
        throwing.toString = () => {
          throw new Error('Must not call toString');
        };
        grid.source = [
          { name: 'Cyclic', value: cyclic },
          { name: 'Primitive', value: BigInt('9007199254740993') },
          { name: 'Boxed', value: Object(BigInt('9007199254740993')) },
          { name: 'Overridden', value: overridden },
          { name: 'Throwing', value: throwing },
          { name: 'Other', value: 'other' },
        ];
      });
      await page.waitForChanges();

      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.evaluate(async (filterType) => {
        const grid = document.querySelector<HTMLRevoGridElement>('revo-grid')!;
        await new Promise<void>((resolve) => {
          grid.addEventListener('afterfilterapply', () => resolve(), {
            once: true,
          });
          grid.dispatchEvent(
            new CustomEvent('filter', {
              detail: {
                value: [
                  {
                    id: 0,
                    type: filterType,
                    value: '9007199254740993',
                    relation: 'and',
                  },
                ],
              },
            }),
          );
        });
      }, type);
      await page.waitForChanges();
      await expectVisibleColumnValues(
        page,
        0,
        type.startsWith('not')
          ? ['Cyclic', 'Other']
          : ['Primitive', 'Boxed', 'Overridden', 'Throwing'],
      );
      expect(errors).toEqual([]);
    });
  }

  test('applies mixed AND and OR connectors in their displayed row positions', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [{ prop: 'role', name: 'Role', filter: true }],
      source: [{ role: 'A' }, { role: 'A B' }, { role: 'C' }, { role: 'B' }],
      filter: {
        multiFilterItems: {
          role: [
            { id: 0, type: 'contains', value: 'A', relation: 'and' },
            { id: 1, type: 'contains', value: 'B', relation: 'or' },
            { id: 2, type: 'contains', value: 'C', relation: 'and' },
          ],
        },
      },
    });
    await expect(mainDataRows(page)).toHaveCount(2);
    await expectVisibleColumnValues(page, 0, ['A B', 'C']);
  });
  for (const activation of ['click', 'Enter', 'Space'] as const) {
    test(`opens the header filter without submitting an ancestor form via ${activation}`, async ({
      page,
    }) => {
      await mountGrid(page, {
        columns: [
          {
            name: 'Status',
            prop: 'status',
            filter: true,
            ...withHeaderTestId('form-filter-header'),
          },
        ],
        source: [{ status: 'Active' }],
        filter: true,
      });

      await page.evaluate(() => {
        const container = document.querySelector('revo-grid')!.parentElement!;
        const form = document.createElement('form');
        form.dataset.submissions = '0';
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          form.dataset.submissions = String(
            Number(form.dataset.submissions) + 1,
          );
        });
        container.before(form);
        form.append(container);
        const submit = document.createElement('button');
        submit.type = 'submit';
        submit.textContent = 'Submit form';
        form.append(submit);
      });
      await page.waitForChanges();

      const form = page.locator('form');
      await form.getByRole('button', { name: 'Submit form' }).click();
      await expect(form).toHaveAttribute('data-submissions', '1');

      if (activation === 'click') {
        await clickFilterButton(page, 'form-filter-header');
      } else {
        const button = page
          .getByTestId('form-filter-header')
          .locator(SELECTORS.filterButton);
        await button.focus();
        await button.press(activation);
      }

      await expect(page.locator(SELECTORS.filterPanel)).toBeVisible();
      await expect(form).toHaveAttribute('data-submissions', '1');
    });
  }

  test('keeps filter-only header text clear and reveals the button for keyboard focus', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [
        {
          name: 'Filter-only heading',
          prop: 'status',
          size: 140,
          filter: true,
          ...withHeaderTestId('keyboard-filter-header'),
        },
      ],
      source: [{ status: 'Active' }],
      filter: true,
    });

    const header = page.getByTestId('keyboard-filter-header');
    const button = header.locator(SELECTORS.filterButton);
    await button.focus();

    await expect(button).toHaveCSS('width', '24px');
    await expect(button).toHaveCSS('opacity', '1');
    await expect(header.locator('.header-content')).toHaveCSS(
      'margin-right',
      '24px',
    );

    const { buttonLeft, contentRight } = await header.evaluate((element) => {
      const content = element.querySelector('.header-content');
      const filterButton = element.querySelector('.rv-filter');
      if (!content || !filterButton) {
        throw new Error('Header content or filter button was not found');
      }
      return {
        buttonLeft: filterButton.getBoundingClientRect().left,
        contentRight: content.getBoundingClientRect().right,
      };
    });

    expect(contentRight).toBeLessThanOrEqual(buttonLeft + 1);
  });

  test('never exposes unfiltered rows while equivalent reactive sources refresh', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [
        { name: 'Name', prop: 'name', size: 160 },
        { name: 'Status', prop: 'status', size: 160, filter: true },
      ],
      source: [
        { name: 'Alice', status: 'Active' },
        { name: 'Bob', status: 'Inactive' },
        { name: 'Cara', status: 'Active' },
        { name: 'Dan', status: 'Inactive' },
      ],
      filter: {
        multiFilterItems: {
          status: [{ id: 0, type: 'eq', value: 'Active', relation: 'and' }],
        },
      },
    });

    await expect(mainDataRows(page)).toHaveCount(2);
    await expect(page.locator(SELECTORS.mainViewport)).not.toContainText(
      'Inactive',
    );

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) {
        throw new Error('Grid was not found');
      }
      (window as any).__unfilteredSourceSnapshots = [];
      grid.addEventListener('aftersourceset', async () => {
        const visibleSource = (await grid.getVisibleSource()) as Array<{
          name: string;
          status: string;
        }>;
        if (visibleSource.some((row) => row.status === 'Inactive')) {
          (window as any).__unfilteredSourceSnapshots.push(
            visibleSource.map((row) => `${row.name}:${row.status}`),
          );
        }
      });
    });

    await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) {
        throw new Error('Grid was not found');
      }
      for (let refresh = 0; refresh < 12; refresh += 1) {
        grid.source = (grid.source ?? []).map((row) => ({ ...row }));
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
      }
    });
    await nextAnimationFrames(page, 3);

    await expect(mainDataRows(page)).toHaveCount(2);
    await expect(page.locator(SELECTORS.mainViewport)).not.toContainText(
      'Inactive',
    );
    expect(
      await page.evaluate(() => (window as any).__unfilteredSourceSnapshots),
    ).toEqual([]);
  });

  test('reapplies active filters before later aftersourceset listeners run', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [
        { name: 'Name', prop: 'name', size: 160 },
        { name: 'Status', prop: 'status', size: 160, filter: true },
      ],
      source: [
        { name: 'Alice', status: 'Active' },
        { name: 'Bob', status: 'Inactive' },
      ],
      filter: {
        multiFilterItems: {
          status: [{ id: 0, type: 'eq', value: 'Active', relation: 'and' }],
        },
      },
    });

    const lifecycle = await page.evaluate(async () => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) {
        throw new Error('Grid was not found');
      }
      const events: string[] = [];
      grid.addEventListener('beforefilterapply', () =>
        events.push('beforefilterapply'),
      );
      grid.addEventListener('afterfilterapply', () =>
        events.push('afterfilterapply'),
      );
      grid.addEventListener('aftersourceset', () =>
        events.push('aftersourceset'),
      );

      grid.source = [
        { name: 'Cara', status: 'Inactive' },
        { name: 'Dan', status: 'Active' },
      ];
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      return events;
    });

    expect(lifecycle).toEqual([
      'beforefilterapply',
      'afterfilterapply',
      'aftersourceset',
    ]);
    await expectVisibleColumnValues(page, 0, ['Dan']);
  });

  test('hides a large replacement source while active filters run asynchronously', async ({
    page,
  }) => {
    await mountGrid(page, {
      columns: [
        { name: 'Name', prop: 'name', size: 160 },
        { name: 'Status', prop: 'status', size: 160, filter: true },
      ],
      source: [
        { name: 'Alice', status: 'Active' },
        { name: 'Bob', status: 'Inactive' },
      ],
      filter: {
        multiFilterItems: {
          status: [{ id: 0, type: 'eq', value: 'Active', relation: 'and' }],
        },
      },
    });

    const result = await page.evaluate(async (asyncFilterRowThreshold) => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) {
        throw new Error('Grid was not found');
      }

      return new Promise<{
        visibleAtAfterSource: string[];
        finalVisible: string[];
        browserTaskRanBeforeFilteringCompleted: boolean;
      }>((resolve) => {
        let visibleAtAfterSource: string[] = [];
        let browserTaskRan = false;
        setTimeout(() => {
          browserTaskRan = true;
        });

        grid.addEventListener(
          'aftersourceset',
          async () => {
            const rows = (await grid.getVisibleSource()) as Array<{
              name: string;
            }>;
            visibleAtAfterSource = rows.map((row) => row.name);
          },
          { once: true },
        );
        grid.addEventListener(
          'afterfilterapply',
          async () => {
            const rows = (await grid.getVisibleSource()) as Array<{
              name: string;
            }>;
            resolve({
              visibleAtAfterSource,
              finalVisible: rows.map((row) => row.name),
              browserTaskRanBeforeFilteringCompleted: browserTaskRan,
            });
          },
          { once: true },
        );

        grid.source = Array.from(
          { length: asyncFilterRowThreshold },
          (_, index) => ({
            name: `Row ${index}`,
            status:
              index === asyncFilterRowThreshold - 1 ? 'Active' : 'Inactive',
          }),
        );
      });
    }, ASYNC_FILTER_ROW_THRESHOLD);

    expect(result).toEqual({
      visibleAtAfterSource: [],
      finalVisible: [`Row ${ASYNC_FILTER_ROW_THRESHOLD - 1}`],
      browserTaskRanBeforeFilteringCompleted: true,
    });
    await expectVisibleColumnValues(page, 0, [
      `Row ${ASYNC_FILTER_ROW_THRESHOLD - 1}`,
    ]);
  });

  test('shows column defaults as inactive drafts', async ({ page }) => {
    const columns = buildColumns([
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('default-string-filter'),
      },
      {
        prop: 'score',
        name: 'Score',
        filter: 'number',
        ...withHeaderTestId('default-number-filter'),
      },
      {
        prop: 'city',
        name: 'City',
        filter: { type: 'string', default: 'eq' },
        ...withHeaderTestId('overridden-string-filter'),
      },
    ]);

    await mountGrid(page, {
      columns,
      source: [
        { role: 'Admin', score: 10, city: 'Lisbon' },
        { role: 'Editor', score: 20, city: 'Porto' },
      ],
      filter: true,
    });

    await page.evaluate(() => {
      const grid = document.querySelector('revo-grid');
      if (!grid) throw new Error('Grid not found');
      (window as any).__draftFilterEvents = [];
      grid.addEventListener('beforefilterapply', () =>
        (window as any).__draftFilterEvents.push('before'),
      );
      grid.addEventListener('afterfilterapply', () =>
        (window as any).__draftFilterEvents.push('after'),
      );
    });

    const panel = page.locator(SELECTORS.filterPanel);
    for (const [testId, expectedType] of [
      ['default-string-filter', 'contains'],
      ['default-number-filter', 'eqN'],
      ['overridden-string-filter', 'eq'],
    ] as const) {
      const button = page.getByTestId(testId).locator(SELECTORS.filterButton);
      await page.getByTestId(testId).hover();
      await button.click();
      await expect(panel.locator('.select-filter')).toHaveCount(1);
      await expect(panel.locator('.select-filter')).toHaveValue(expectedType);
      await expect(button).not.toHaveClass(/active/);
      await expect(mainDataRows(page)).toHaveCount(2);
      await panel.getByRole('button', { name: 'ok' }).click();
    }

    await page.waitForTimeout(500);
    expect(
      await page.evaluate(() => (window as any).__draftFilterEvents),
    ).toEqual([]);
  });

  test('disables default drafts grid-wide unless a column explicitly opts in', async ({ page }) => {
    const columns = buildColumns([
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('globally-disabled-default-filter'),
      },
      {
        prop: 'city',
        name: 'City',
        filter: { type: 'string', default: 'eq' },
        ...withHeaderTestId('explicitly-enabled-default-filter'),
      },
    ]);

    await mountGrid(page, {
      columns,
      source: [{ role: 'Admin', city: 'Lisbon' }],
      filter: { defaultFilter: false },
    });

    const panel = page.locator(SELECTORS.filterPanel);
    await page.getByTestId('globally-disabled-default-filter').hover();
    await page
      .getByTestId('globally-disabled-default-filter')
      .locator(SELECTORS.filterButton)
      .click();
    await expect(panel.locator('.select-filter')).toHaveCount(0);
    await panel.getByRole('button', { name: 'ok' }).click();

    await page.getByTestId('explicitly-enabled-default-filter').hover();
    await page
      .getByTestId('explicitly-enabled-default-filter')
      .locator(SELECTORS.filterButton)
      .click();
    await expect(panel.locator('.select-filter')).toHaveCount(1);
    await expect(panel.locator('.select-filter')).toHaveValue('eq');
  });

  test('disables a default draft for an individual column', async ({ page }) => {
    const columns = buildColumns([
      {
        prop: 'role',
        name: 'Role',
        filter: { type: 'string', default: false },
        ...withHeaderTestId('column-disabled-default-filter'),
      },
      {
        prop: 'city',
        name: 'City',
        filter: 'string',
        ...withHeaderTestId('column-enabled-default-filter'),
      },
    ]);

    await mountGrid(page, {
      columns,
      source: [{ role: 'Admin', city: 'Lisbon' }],
      filter: true,
    });

    const panel = page.locator(SELECTORS.filterPanel);
    await page.getByTestId('column-disabled-default-filter').hover();
    await page
      .getByTestId('column-disabled-default-filter')
      .locator(SELECTORS.filterButton)
      .click();
    await expect(panel.locator('.select-filter')).toHaveCount(0);
    await panel.getByRole('button', { name: 'ok' }).click();

    await page.getByTestId('column-enabled-default-filter').hover();
    await page
      .getByTestId('column-enabled-default-filter')
      .locator(SELECTORS.filterButton)
      .click();
    await expect(panel.locator('.select-filter')).toHaveValue('contains');
  });

  test('promotes an explicitly selected no-input draft and reseeds only after reopen', async ({ page }) => {
    const columns = buildColumns([
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('promoted-default-filter'),
      },
    ]);

    await mountGrid(page, {
      columns,
      source: [{ role: 'Admin' }, { role: '' }],
      filter: true,
    });

    const button = page
      .getByTestId('promoted-default-filter')
      .locator(SELECTORS.filterButton);
    const panel = page.locator(SELECTORS.filterPanel);
    await page.getByTestId('promoted-default-filter').hover();
    await button.click();
    await panel.locator('.select-filter').selectOption('notEmpty');

    await expect(mainDataRows(page)).toHaveCount(1);
    await expect(button).toHaveClass(/active/);

    await panel.getByRole('button', { name: 'reset' }).click();
    await expect(mainDataRows(page)).toHaveCount(2);
    await expect(panel.locator('.select-filter')).toHaveCount(0);
    await expect(button).not.toHaveClass(/active/);

    await panel.getByRole('button', { name: 'ok' }).click();
    await page.getByTestId('promoted-default-filter').hover();
    await button.click();
    await expect(panel.locator('.select-filter')).toHaveValue('contains');

    await panel.getByRole('button', { name: 'Remove filter' }).click();
    await expect(panel.locator('.select-filter')).toHaveCount(0);
    await panel.getByRole('button', { name: 'ok' }).click();
    await page.getByTestId('promoted-default-filter').hover();
    await button.click();
    await expect(panel.locator('.select-filter')).toHaveValue('contains');
  });

  test('replaces an untouched draft when adding a condition', async ({ page }) => {
    const columns = buildColumns([
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('replace-default-filter'),
      },
    ]);

    await mountGrid(page, {
      columns,
      source: [{ role: 'Admin' }],
      filter: true,
    });

    const button = page
      .getByTestId('replace-default-filter')
      .locator(SELECTORS.filterButton);
    const panel = page.locator(SELECTORS.filterPanel);
    await page.getByTestId('replace-default-filter').hover();
    await button.click();
    await panel.locator('#add-filter').selectOption('eq');

    await expect(panel.locator('.select-filter')).toHaveCount(1);
    await expect(panel.locator('.select-filter')).toHaveValue('eq');
    await expect(button).toHaveClass(/active/);
  });

  test('keeps promoted drafts local until Save when dynamic filtering is disabled', async ({ page }) => {
    const columns = buildColumns([
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('saved-default-filter'),
      },
    ]);

    await mountGrid(page, {
      columns,
      source: [{ role: 'Admin' }, { role: 'Editor' }],
      filter: { disableDynamicFiltering: true },
    });

    const button = page
      .getByTestId('saved-default-filter')
      .locator(SELECTORS.filterButton);
    const panel = page.locator(SELECTORS.filterPanel);
    await page.evaluate(() => {
      const grid = document.querySelector('revo-grid');
      if (!grid) throw new Error('Grid not found');
      (window as any).__savedDraftApplyEvents = 0;
      grid.addEventListener('beforefilterapply', () => {
        (window as any).__savedDraftApplyEvents += 1;
      });
    });
    await page.getByTestId('saved-default-filter').hover();
    await button.click();
    await panel.getByRole('button', { name: 'save' }).click();
    expect(
      await page.evaluate(() => (window as any).__savedDraftApplyEvents),
    ).toBe(0);
    await expect(button).not.toHaveClass(/active/);

    await page.locator(SELECTORS.filterInput).fill('Admin');

    await expect(mainDataRows(page)).toHaveCount(2);
    await expect(button).not.toHaveClass(/active/);

    await panel.getByRole('button', { name: 'save' }).click();
    await expect(mainDataRows(page)).toHaveCount(1);
    await expect(button).toHaveClass(/active/);
    expect(
      await page.evaluate(() => (window as any).__savedDraftApplyEvents),
    ).toBe(1);
  });

  test('allows duplicate operators by default', async ({ page }) => {
    const columns = buildColumns([
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('duplicate-default-role'),
      },
    ]);

    await mountGrid(page, {
      columns,
      source: [{ id: 1, role: 'Admin' }],
      filter: true,
    });
    await clickFilterButton(page, 'duplicate-default-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await filterPanel.locator('#add-filter').selectOption('contains');
    await filterPanel.locator('#add-filter').selectOption('contains');

    await expect(filterPanel.locator('.select-filter')).toHaveCount(2);
    await expect(filterPanel.locator('.select-filter').nth(0)).toHaveValue(
      'contains',
    );
    await expect(filterPanel.locator('.select-filter').nth(1)).toHaveValue(
      'contains',
    );
  });

  test('can make operators mutually exclusive per column', async ({ page }) => {
    const columns = buildColumns([
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('exclusive-role'),
      },
      {
        prop: 'city',
        name: 'City',
        filter: true,
        ...withHeaderTestId('exclusive-city'),
      },
    ]);

    await mountGrid(page, {
      columns,
      source: [{ id: 1, role: 'Admin', city: 'Lisbon' }],
      filter: { allowDuplicateOperators: false },
    });
    await clickFilterButton(page, 'exclusive-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await filterPanel.locator('#add-filter').selectOption('contains');
    await expect(filterPanel.locator('.select-filter').first()).toHaveValue(
      'contains',
    );
    await expect(
      filterPanel.locator('#add-filter option[value="contains"]'),
    ).toHaveCount(0);

    await filterPanel.locator('#add-filter').selectOption('eq');
    await expect(filterPanel.locator('.select-filter').nth(1)).toHaveValue(
      'eq',
    );
    await expect(
      filterPanel
        .locator('.select-filter')
        .nth(1)
        .locator('option[value="contains"]'),
    ).toHaveCount(0);

    await clickFilterButton(page, 'exclusive-city');
    await expect(
      filterPanel.locator('#add-filter option[value="contains"]'),
    ).toHaveCount(1);
  });

  test('keeps preloaded duplicate operators editable in exclusive mode', async ({
    page,
  }) => {
    const columns = buildColumns([
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('preloaded-exclusive-role'),
      },
    ]);

    await mountGrid(page, {
      columns,
      source: [{ id: 1, role: 'Admin' }],
      filter: {
        allowDuplicateOperators: false,
        multiFilterItems: {
          role: [
            { id: 0, type: 'contains', value: 'Admin', relation: 'or' },
            { id: 1, type: 'contains', value: 'Admin', relation: 'or' },
          ],
        },
      },
    });
    await clickFilterButton(page, 'preloaded-exclusive-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await expect(filterPanel.locator('.select-filter')).toHaveCount(2);
    await expect(filterPanel.locator('.select-filter').nth(0)).toHaveValue(
      'contains',
    );
    await expect(filterPanel.locator('.select-filter').nth(1)).toHaveValue(
      'contains',
    );
    await expect(
      filterPanel.locator('#add-filter option[value="contains"]'),
    ).toHaveCount(0);

    await filterPanel.locator('.select-filter').nth(1).selectOption('eq');
    await expect(filterPanel.locator('.select-filter').nth(0)).toHaveValue(
      'contains',
    );
    await expect(filterPanel.locator('.select-filter').nth(1)).toHaveValue(
      'eq',
    );
  });

  test('updates duplicate operator behavior when filter config changes at runtime', async ({
    page,
  }) => {
    const columns = buildColumns([
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('runtime-filter-role'),
      },
    ]);

    await mountGrid(page, {
      columns,
      source: [{ id: 1, role: 'Admin' }],
      filter: true,
    });
    await clickFilterButton(page, 'runtime-filter-role');
    const initialFilterPanel = page.locator(SELECTORS.filterPanel);
    await initialFilterPanel.locator('#add-filter').selectOption('contains');
    await expect(
      initialFilterPanel.locator('input[placeholder="Enter value..."]').first(),
    ).toBeVisible();
    await initialFilterPanel
      .locator('input[placeholder="Enter value..."]')
      .first()
      .fill('Admin');
    await initialFilterPanel.getByRole('button', { name: 'ok' }).click();
    await page.waitForTimeout(500);

    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid not found');
      grid.filter = { allowDuplicateOperators: false };
    });
    await page.waitForChanges();
    await clickFilterButton(page, 'runtime-filter-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await expect(filterPanel.locator('.select-filter').first()).toHaveValue(
      'contains',
    );
    await expect(
      filterPanel.locator('input[placeholder="Enter value..."]').first(),
    ).toHaveValue('Admin');
    await expect(
      filterPanel.locator('#add-filter option[value="contains"]'),
    ).toHaveCount(0);

    await clickFilterButton(page, 'runtime-filter-role');
    await page.evaluate(() => {
      const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
      if (!grid) throw new Error('Grid not found');
      grid.filter = { allowDuplicateOperators: true };
    });
    await page.waitForChanges();
    await clickFilterButton(page, 'runtime-filter-role');
    await expect(
      page.locator(`${SELECTORS.filterPanel} .select-filter`).first(),
    ).toHaveValue('contains');
    await expect(
      page.locator(
        `${SELECTORS.filterPanel} #add-filter option[value="contains"]`,
      ),
    ).toHaveCount(1);
  });

  test('filters rows correctly', async ({ page }) => {
    const source: SampleRow[] = [
      { id: 501, name: 'Alice', role: 'Admin', city: 'Lisbon' },
      { id: 502, name: 'Ben', role: 'Engineer', city: 'Porto' },
      { id: 503, name: 'Cara', role: 'Admin', city: 'Braga' },
      { id: 504, name: 'Dan', role: 'Designer', city: 'Coimbra' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID', ...withHeaderTestId('filter-header-id') },
      { prop: 'name', name: 'Name', ...withHeaderTestId('filter-header-name') },
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('filter-header-role'),
      },
      { prop: 'city', name: 'City', ...withHeaderTestId('filter-header-city') },
    ]);

    await mountGrid(page, { columns, source, filter: true });

    await expectVisibleColumnValues(page, 1, ['Alice', 'Ben', 'Cara', 'Dan']);

    await clickFilterButton(page, 'filter-header-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await expect(filterPanel).toBeVisible();
    await filterPanel.locator('.select-filter').selectOption({ label: 'Contains' });
    await expect(filterPanel.locator('.reorder-button')).toHaveCount(0);
    await page.locator(SELECTORS.filterInput).fill('Admin');

    await expectVisibleColumnValues(page, 1, ['Alice', 'Cara']);
    await expect(mainDataRows(page)).toHaveCount(2);
    await expect(dataCell(page, 0, 1)).toHaveText('Alice');
    await expect(dataCell(page, 1, 1)).toHaveText('Cara');

    await filterPanel.getByRole('button', { name: 'reset' }).click();
    await expectVisibleColumnValues(page, 1, ['Alice', 'Ben', 'Cara', 'Dan']);
    await expect(mainDataRows(page)).toHaveCount(4);
  });

  test('toggles filter panel when clicking the same filter button twice', async ({
    page,
  }) => {
    const source: SampleRow[] = [
      { id: 501, name: 'Alice', role: 'Admin', city: 'Lisbon' },
      { id: 502, name: 'Ben', role: 'Engineer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('toggle-filter-role'),
      },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, { columns, source, filter: true });

    const filterButton = page
      .getByTestId('toggle-filter-role')
      .locator(SELECTORS.filterButton);
    const filterPanel = page.locator(SELECTORS.filterPanel);

    await clickFilterButton(page, 'toggle-filter-role');
    await expect(filterPanel).toBeVisible();

    await filterButton.click();
    await expect(filterPanel).not.toBeVisible();
  });

  test('closes an open filter panel when opening another grid filter panel', async ({
    page,
  }) => {
    await page.setContent('<div id="shadow-grid-host"></div>');
    await page.evaluate(() => {
      const host = document.querySelector('#shadow-grid-host');
      if (!host) {
        throw new Error('Shadow host was not created');
      }
      const root = host.attachShadow({ mode: 'open' });
      root.innerHTML = `
        <div style="display: grid; gap: 240px; width: 900px;">
          <div style="height: 180px;">
            <revo-grid filter style="display:block; width:100%; height:100%;"></revo-grid>
          </div>
          <div style="height: 180px;">
            <revo-grid filter style="display:block; width:100%; height:100%;"></revo-grid>
          </div>
        </div>
      `;
    });
    await page.waitForFunction(() => {
      return (
        document
          .querySelector('#shadow-grid-host')
          ?.shadowRoot?.querySelectorAll('revo-grid').length === 2
      );
    });

    await page.evaluate(() => {
      const grids = Array.from(
        document
          .querySelector('#shadow-grid-host')
          ?.shadowRoot?.querySelectorAll<HTMLRevoGridElement>('revo-grid') ??
          [],
      );
      if (grids.length !== 2) {
        throw new Error('Two grid instances were not created');
      }

      const source = [
        { id: 501, name: 'Alice', role: 'Admin', city: 'Lisbon' },
        { id: 502, name: 'Ben', role: 'Engineer', city: 'Porto' },
      ];

      grids.forEach((grid, index) => {
        const prefix = index === 0 ? 'first' : 'second';
        grid.columns = [
          { prop: 'id', name: 'ID' },
          { prop: 'name', name: 'Name' },
          {
            prop: 'role',
            name: 'Role',
            filter: true,
            columnProperties: () => ({
              'data-testid': `${prefix}-filter-role`,
            }),
          },
          { prop: 'city', name: 'City' },
        ];
        grid.source = source;
        grid.filter = true;
      });
    });
    await page.waitForChanges();

    const openFilterPanels = page.locator(`${SELECTORS.filterPanel}[open]`);

    await clickFilterButton(page, 'first-filter-role');
    await expect(openFilterPanels).toHaveCount(1);

    await clickFilterButton(page, 'second-filter-role');
    await expect(openFilterPanels).toHaveCount(1);

    await expect(
      page
        .locator('#shadow-grid-host revo-grid')
        .nth(0)
        .locator(`${SELECTORS.filterPanel}[open]`),
    ).toHaveCount(0);
    await expect(
      page
        .locator('#shadow-grid-host revo-grid')
        .nth(1)
        .locator(`${SELECTORS.filterPanel}[open]`),
    ).toHaveCount(1);
  });

  test('renders filter panel as a native dialog outside overflow clipping', async ({
    page,
  }) => {
    const source: SampleRow[] = [
      { id: 501, name: 'Alice', role: 'Admin', city: 'Lisbon' },
      { id: 502, name: 'Ben', role: 'Engineer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('dialog-filter-role'),
      },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, { columns, source, filter: true, height: 72 });
    await page.locator('revo-grid').evaluate((grid) => {
      const wrapper = grid.parentElement;
      if (!wrapper) {
        throw new Error('Grid wrapper was not found');
      }
      wrapper.style.overflow = 'hidden';
    });

    await clickFilterButton(page, 'dialog-filter-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await expect(filterPanel).toBeVisible();
    await expect(filterPanel).toHaveJSProperty('open', true);

    const {
      buttonBottom,
      buttonLeft,
      panelBottom,
      panelLeft,
      panelTop,
      wrapperBottom,
    } = await page.evaluate(() => {
      const dialog = document.querySelector('revogr-filter-panel dialog');
      const button = document
        .querySelector('[data-testid="dialog-filter-role"]')
        ?.querySelector('.rv-filter');
      const wrapper = document.querySelector('revo-grid')?.parentElement;
      if (!button || !dialog || !wrapper) {
        throw new Error('Filter button, dialog, or grid wrapper was not found');
      }
      const buttonRect = button.getBoundingClientRect();
      const panelRect = dialog.getBoundingClientRect();
      return {
        buttonBottom: buttonRect.bottom,
        buttonLeft: buttonRect.left,
        panelBottom: panelRect.bottom,
        panelLeft: panelRect.left,
        panelTop: panelRect.top,
        wrapperBottom: wrapper.getBoundingClientRect().bottom,
      };
    });

    expect(Math.abs(panelLeft - buttonLeft)).toBeLessThanOrEqual(4);
    expect(Math.abs(panelTop - buttonBottom)).toBeLessThanOrEqual(4);
    expect(panelBottom).toBeGreaterThan(wrapperBottom);
  });

  test('flips filter dialog above the button near the viewport bottom', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 260 });

    const source: SampleRow[] = [
      { id: 501, name: 'Alice', role: 'Admin', city: 'Lisbon' },
      { id: 502, name: 'Ben', role: 'Engineer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('bottom-filter-role'),
      },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, { columns, source, filter: true, height: 160 });
    await page.locator('revo-grid').evaluate((grid) => {
      const wrapper = grid.parentElement;
      if (!wrapper) {
        throw new Error('Grid wrapper was not found');
      }
      // Keep the header near the viewport edge without introducing document scroll.
      wrapper.style.position = 'fixed';
      wrapper.style.top = '160px';
    });

    await clickFilterButton(page, 'bottom-filter-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await expect(filterPanel).toBeVisible();

    const { actionBottom, buttonTop, panelBottom, panelTop, viewportBottom } =
      await page.evaluate(() => {
        const dialog = document.querySelector('revogr-filter-panel dialog');
        const button = document
          .querySelector('[data-testid="bottom-filter-role"]')
          ?.querySelector('.rv-filter');
        const actions = dialog?.querySelector('.filter-actions');
        if (!button || !dialog || !actions) {
          throw new Error(
            'Filter button, dialog, or filter actions were not found',
          );
        }
        const buttonRect = button.getBoundingClientRect();
        const panelRect = dialog.getBoundingClientRect();
        const actionRect = actions.getBoundingClientRect();
        return {
          actionBottom: actionRect.bottom,
          buttonTop: buttonRect.top,
          panelBottom: panelRect.bottom,
          panelTop: panelRect.top,
          viewportBottom: window.innerHeight,
        };
      });

    expect(panelTop).toBeGreaterThanOrEqual(7);
    expect(panelBottom).toBeLessThanOrEqual(buttonTop + 3);
    expect(panelBottom).toBeLessThanOrEqual(viewportBottom - 8);
    expect(Math.abs(actionBottom - panelBottom)).toBeLessThanOrEqual(2);
  });

  test('renders filter condition actions outside select input on the same row', async ({
    page,
  }) => {
    const source: SampleRow[] = [
      { id: 501, name: 'Alice', role: 'Admin', city: 'Lisbon' },
      { id: 502, name: 'Ben', role: 'Engineer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('layout-filter-role'),
      },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, {
      columns,
      source,
      filter: {
        localization: {
          captions: {
            filterCondition: 'Condition',
          },
        },
      },
    });

    await clickFilterButton(page, 'layout-filter-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await expect(filterPanel).toBeVisible();
    await filterPanel.locator('.select-filter').selectOption({ label: 'Contains' });
    await filterPanel.locator('#add-filter').selectOption({ label: 'Equal' });

    const row = filterPanel.locator('.multi-filter-list-row').first();
    await expect(row).toBeVisible();
    await expect(row.locator(':scope > .reorder-button')).toHaveCount(1);
    await expect(row.locator(':scope > .select-input')).toHaveCount(1);
    await expect(row.locator(':scope > .multi-filter-list-action')).toHaveCount(
      1,
    );
    await expect(
      row.locator('.select-input .multi-filter-list-action'),
    ).toHaveCount(0);
    await expect(row.locator('.select-input .trash-button')).toHaveCount(0);
    await expect(
      row.locator(':scope > .multi-filter-list-action .trash-button'),
    ).toHaveCount(1);
    await expect(
      row.locator(':scope > .multi-filter-list-action .and-or-button'),
    ).toHaveCount(1);

    const isSingleRow = await row.evaluate((element) => {
      const editableControls = element.querySelector('.select-input');
      const actions = element.querySelector('.multi-filter-list-action');
      if (!editableControls || !actions) {
        return false;
      }
      const editableBox = editableControls.getBoundingClientRect();
      const actionsBox = actions.getBoundingClientRect();
      return (
        Math.abs(editableBox.top - actionsBox.top) <= 1 &&
        Math.abs(editableBox.height - actionsBox.height) <= 8 &&
        actionsBox.left >= editableBox.right
      );
    });
    expect(isSingleRow).toBe(true);
  });

  test('reorders filter conditions with the drag handle', async ({ page }) => {
    const source: SampleRow[] = [
      { id: 501, name: 'Alice', role: 'Admin', city: 'Lisbon' },
      { id: 502, name: 'Ben', role: 'Engineer', city: 'Porto' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('reorder-filter-role'),
      },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, { columns, source, filter: true });

    await clickFilterButton(page, 'reorder-filter-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    const filterInputs = page.locator(SELECTORS.filterInput);
    await expect(filterPanel).toBeVisible();
    await filterPanel.locator('.select-filter').selectOption({ label: 'Contains' });
    await filterInputs.fill('Admin');
    await filterPanel.locator('#add-filter').selectOption({ label: 'Equal' });
    await filterInputs.nth(1).fill('Engineer');

    await expect(filterPanel.locator('.multi-filter-list-row')).toHaveCount(2);
    await expect(
      filterPanel.getByRole('listitem', { name: 'Condition 1' }),
    ).toBeVisible();
    await expect(
      filterPanel.getByRole('listitem', { name: 'Condition 2' }),
    ).toBeVisible();
    await expect(filterPanel.locator('.select-filter').nth(0)).toHaveValue(
      'contains',
    );
    await expect(filterPanel.locator('.select-filter').nth(1)).toHaveValue(
      'eq',
    );

    await filterPanel.evaluate((panel) => {
      const rows = Array.from(panel.querySelectorAll('.multi-filter-list-row'));
      const sourceHandle = rows[1].querySelector('.reorder-button');
      const targetDrop = rows[0].querySelector('.filter-row-drop-target');
      if (!sourceHandle || !targetDrop) {
        throw new Error('Filter reorder controls were not found');
      }
      const dataTransfer = new DataTransfer();
      sourceHandle.dispatchEvent(
        new DragEvent('dragstart', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
      targetDrop.dispatchEvent(
        new DragEvent('dragover', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
    });

    await expect(
      filterPanel.locator('.multi-filter-list-row').nth(0),
    ).toHaveClass(/filter-row-drag-over/);

    await filterPanel.evaluate((panel) => {
      const rows = Array.from(panel.querySelectorAll('.multi-filter-list-row'));
      const sourceHandle = rows[1].querySelector('.reorder-button');
      const targetDrop = rows[0].querySelector('.filter-row-drop-target');
      if (!sourceHandle || !targetDrop) {
        throw new Error('Filter reorder controls were not found');
      }
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain', '2');
      targetDrop.dispatchEvent(
        new DragEvent('drop', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
      sourceHandle.dispatchEvent(
        new DragEvent('dragend', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
    });

    await expect(filterPanel.locator('.filter-row-drag-over')).toHaveCount(0);
    await expect(filterPanel.locator('.select-filter').nth(0)).toHaveValue(
      'eq',
    );
    await expect(filterPanel.locator('.select-filter').nth(1)).toHaveValue(
      'contains',
    );
    await expect(filterInputs.nth(0)).toHaveValue('Engineer');
    await expect(filterInputs.nth(1)).toHaveValue('Admin');

    await filterPanel.locator('.reorder-button').first().focus();
    await page.keyboard.press('ArrowDown');

    await expect(filterPanel.locator('.select-filter').nth(0)).toHaveValue(
      'contains',
    );
    await expect(filterPanel.locator('.select-filter').nth(1)).toHaveValue(
      'eq',
    );
    await expect(filterInputs.nth(0)).toHaveValue('Admin');
    await expect(filterInputs.nth(1)).toHaveValue('Engineer');
  });

  test('reapplies active filters after source replacement', async ({
    page,
  }) => {
    const source: SampleRow[] = [
      { id: 501, name: 'Alice', role: 'Admin', city: 'Lisbon' },
      { id: 502, name: 'Ben', role: 'Engineer', city: 'Porto' },
      { id: 503, name: 'Cara', role: 'Admin', city: 'Braga' },
      { id: 504, name: 'Dan', role: 'Designer', city: 'Coimbra' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      {
        prop: 'role',
        name: 'Role',
        filter: true,
        ...withHeaderTestId('source-filter-role'),
      },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, { columns, source, filter: true });

    await clickFilterButton(page, 'source-filter-role');

    const filterPanel = page.locator(SELECTORS.filterPanel);
    await expect(filterPanel).toBeVisible();
    await filterPanel.locator('.select-filter').selectOption({ label: 'Contains' });
    await page.locator(SELECTORS.filterInput).fill('Admin');

    await expectVisibleColumnValues(page, 1, ['Alice', 'Cara']);

    await filterPanel.getByRole('button', { name: 'ok' }).click();
    await expect(filterPanel).not.toBeVisible();

    await page.evaluate(() => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      grid.source = [
        { id: 601, name: 'Eve', role: 'Admin', city: 'Madrid' },
        { id: 602, name: 'Finn', role: 'Engineer', city: 'Paris' },
        { id: 603, name: 'Gia', role: 'Admin', city: 'Rome' },
      ];
    });
    await page.waitForChanges();

    await expectVisibleColumnValues(page, 1, ['Eve', 'Gia']);
    await expect(mainDataRows(page)).toHaveCount(2);
  });

  test('reapplies programmatic filters after source replacement', async ({
    page,
  }) => {
    const source: SampleRow[] = [
      { id: 501, name: 'Alice', role: 'Admin', city: 'Lisbon' },
      { id: 502, name: 'Ben', role: 'Engineer', city: 'Porto' },
      { id: 503, name: 'Cara', role: 'Admin', city: 'Braga' },
    ];

    const columns = buildColumns([
      { prop: 'id', name: 'ID' },
      { prop: 'name', name: 'Name' },
      { prop: 'role', name: 'Role', filter: true },
      { prop: 'city', name: 'City' },
    ]);

    await mountGrid(page, {
      columns,
      source,
      filter: true,
    });

    await page.evaluate(() => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      grid.dispatchEvent(
        new CustomEvent('filter', {
          detail: {
            role: [
              {
                id: 0,
                type: 'contains',
                value: 'Manager',
                relation: 'and',
              },
            ],
          },
        }),
      );
    });
    await page.waitForChanges();

    await expectVisibleColumnValues(page, 1, []);
    await expect(mainDataRows(page)).toHaveCount(0);

    await page.evaluate(() => {
      const grid = document.querySelector(
        'revo-grid',
      ) as HTMLRevoGridElement | null;
      if (!grid) {
        throw new Error('Grid was not found');
      }
      grid.source = [
        { id: 601, name: 'Eve', role: 'Manager', city: 'Madrid' },
        { id: 602, name: 'Finn', role: 'Engineer', city: 'Paris' },
        { id: 603, name: 'Gia', role: 'Manager', city: 'Rome' },
      ];
    });
    await page.waitForChanges();

    await expectVisibleColumnValues(page, 1, ['Eve', 'Gia']);
    await expect(mainDataRows(page)).toHaveCount(2);
  });
});
