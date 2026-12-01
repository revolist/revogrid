import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';
import {
  SELECTORS,
  clickFilterButton,
  expectVisibleColumnValues,
  mountGrid,
  withHeaderTestId,
} from './helpers';

for (const locale of ['tr-TR', 'az-AZ']) {
  test.describe(`Explicit text filter locale: ${locale}`, () => {
    test.use({ locale });

    const matches = ['ISPARTA', 'ısparta'];
    const nonMatches = ['İSPARTA', 'isparta', 'ANKARA'];
    const cases = [
      { operator: 'eq', expected: matches },
      { operator: 'notEq', expected: nonMatches },
      { operator: 'contains', expected: matches },
      { operator: 'notContains', expected: nonMatches },
      { operator: 'begins', expected: matches },
    ];

    for (const { operator, expected } of cases) {
      test(`applies ${operator} to ASCII I and dotless i`, async ({ page }) => {
        await mountGrid(page, {
          columns: [{ prop: 'city', name: 'City', filter: true, ...withHeaderTestId('city-filter') }],
          source: [...matches, ...nonMatches].map(city => ({ city })),
          filter: true,
        });
        expect(await page.evaluate(() => navigator.language)).toBe(locale);
        await clickFilterButton(page, 'city-filter');
        const panel = page.locator(SELECTORS.filterPanel);
        await panel.locator('#add-filter').selectOption(operator);
        await panel.getByPlaceholder('Enter value...').fill('ısparta');
        await expectVisibleColumnValues(page, 0, expected);
      });
    }
  });
}

test.describe('Ordinary English casing', () => {
  test.use({ locale: 'en-US' });

  test('matches ASCII I with dotted lowercase i', async ({ page }) => {
    await mountGrid(page, {
      columns: [{ prop: 'city', name: 'City', filter: true, ...withHeaderTestId('city-filter') }],
      source: [{ city: 'ISPARTA' }, { city: 'ısparta' }, { city: 'isparta' }],
      filter: true,
    });
    await clickFilterButton(page, 'city-filter');
    const panel = page.locator(SELECTORS.filterPanel);
    await panel.locator('#add-filter').selectOption('contains');
    await panel.getByPlaceholder('Enter value...').fill('isparta');
    await expectVisibleColumnValues(page, 0, ['ISPARTA', 'isparta']);
  });
});
