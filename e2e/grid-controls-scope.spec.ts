import { expect } from '@playwright/test';
import { test } from '@stencil/playwright';

test('connects an initialized grid and releases it when removed from a nested scope', async ({
  page,
}) => {
  await page.setContent(
    '<revo-grid id="outer"><div id="scope" data-rv-grid-controls-scope><div id="wrapper"><revo-grid id="inner"></revo-grid></div></div></revo-grid>',
  );
  await page.waitForFunction(async () => {
    const grid = document.querySelector<HTMLRevoGridElement>('#inner');
    return (
      !!grid &&
      typeof grid.componentOnReady === 'function' &&
      !!(await grid.componentOnReady())
    );
  });
  const result = await page.evaluate(async () => {
    const { observeScopedGrid } = await import('/build/index.esm.js');
    const host = document.querySelector<HTMLElement>('#scope')!;
    const grid = document.querySelector<HTMLRevoGridElement>('#inner')!;
    const changes: Array<HTMLRevoGridElement | null> = [];
    const dispose = observeScopedGrid(
      host,
      (current: HTMLRevoGridElement | null) => changes.push(current),
    );
    await new Promise(resolve => setTimeout(resolve, 50));
    const connected = changes[0] === grid;
    document.querySelector('#wrapper')!.remove();
    await new Promise(resolve => setTimeout(resolve, 50));
    const disconnected = changes.at(-1) === null;
    dispose();
    return { connected, disconnected };
  });
  expect(result).toEqual({ connected: true, disconnected: true });
});
