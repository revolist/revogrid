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
    await new Promise((resolve) => setTimeout(resolve, 50));
    const connected = changes[0] === grid;
    document.querySelector('#wrapper')!.remove();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const disconnected = changes.at(-1) === null;
    dispose();
    return { connected, disconnected };
  });
  expect(result).toEqual({ connected: true, disconnected: true });
});

test('mounting into the scope preserves grid removal and replacement discovery', async ({
  page,
}) => {
  await page.setContent(
    '<div id="scope" data-rv-grid-controls-scope><revo-grid id="original"></revo-grid></div>',
  );
  await page.evaluate(async () => {
    const { observeScopedGrid, mountGridControl } =
      await import('/build/index.esm.js');
    const host = document.querySelector<HTMLElement>('#scope')!;
    const grid = document.querySelector<HTMLRevoGridElement>('#original')!;
    const stop = observeScopedGrid(
      host,
      (current: HTMLRevoGridElement | null) => {
        host.dataset.connected = current?.id ?? '';
      },
    );
    const unmount = mountGridControl(host, grid, (target: HTMLElement) => {
      const inner = document.createElement('revo-grid');
      inner.id = 'control-grid';
      target.append(inner);
    });
    host.addEventListener(
      'cleanup',
      () => {
        unmount();
        stop();
      },
      { once: true },
    );
  });
  const scope = page.locator('#scope');
  await expect(scope).toHaveAttribute('data-connected', 'original');
  await expect(scope).not.toHaveAttribute('data-rv-grid-control-host', '');
  await page.locator('#original').evaluate((grid) => grid.remove());
  await expect(scope).toHaveAttribute('data-connected', '');
  await scope.evaluate((host) => {
    const replacement = document.createElement('revo-grid');
    replacement.id = 'replacement';
    host.append(replacement);
  });
  await expect(scope).toHaveAttribute('data-connected', 'replacement');
  await scope.dispatchEvent('cleanup');
  await expect(page.locator('#control-grid')).toHaveCount(0);
  await expect(page.locator('#replacement')).toHaveCount(1);
});
