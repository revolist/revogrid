import {
  mountGridControl,
  observeScopedGrid,
} from '../src/utils/grid-controls-scope';

describe('custom grid control lifecycle', () => {
  it('aborts a pending mount and releases its late result without removing a newer control', async () => {
    const host = document.createElement('div');
    const grid = document.createElement('revo-grid') as HTMLRevoGridElement;
    let resolve!: (release: () => void) => void;
    let signal!: AbortSignal;
    const lateRelease = jest.fn();
    const dispose = mountGridControl(
      host,
      grid,
      (_target, _grid, currentSignal) => {
        signal = currentSignal;
        return new Promise<() => void>(done => {
          resolve = done;
        });
      },
    );
    dispose();
    expect(signal.aborted).toBe(true);
    const newerRelease = jest.fn();
    const disposeNew = mountGridControl(host, grid, () => newerRelease);
    await Promise.resolve();
    resolve(lateRelease);
    await Promise.resolve();
    expect(lateRelease).toHaveBeenCalledTimes(1);
    expect(host.children).toHaveLength(1);
    disposeNew();
    expect(newerRelease).toHaveBeenCalledTimes(1);
    expect(host.children).toHaveLength(0);
  });
});

describe('scoped grid discovery', () => {
  it('connects the owning grid and ignores a nested scope', async () => {
    const host = document.createElement('div');
    host.setAttribute('data-rv-grid-controls-scope', '');
    const grid = document.createElement('revo-grid') as HTMLRevoGridElement;
    const nestedScope = document.createElement('div');
    nestedScope.setAttribute('data-rv-grid-controls-scope', '');
    nestedScope.append(document.createElement('revo-grid'));
    grid.componentOnReady = jest.fn().mockResolvedValue(grid);
    host.append(grid, nestedScope);
    document.body.append(host);
    const changed = jest.fn();
    const win = host.ownerDocument.defaultView!;
    const original = win.MutationObserver;
    win.MutationObserver = class {
      observe() {}
      disconnect() {}
    } as unknown as typeof MutationObserver;
    const dispose = observeScopedGrid(host, changed);
    await Promise.resolve();
    expect(changed).toHaveBeenLastCalledWith(grid);
    dispose();
    expect(changed).toHaveBeenLastCalledWith(null);
    host.remove();
    win.MutationObserver = original;
  });
});
