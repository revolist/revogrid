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
    await Promise.resolve();
    expect(changed).toHaveBeenLastCalledWith(grid);
    dispose();
    expect(changed).toHaveBeenLastCalledWith(null);
    host.remove();
    win.MutationObserver = original;
  });
});

describe('scoped grid readiness and teardown', () => {
  let originalObserver: typeof MutationObserver;
  let mutation: MutationCallback;
  beforeEach(() => {
    originalObserver = window.MutationObserver;
    window.MutationObserver = class {
      constructor(callback: MutationCallback) {
        mutation = callback;
      }
      observe() {}
      disconnect() {}
    } as unknown as typeof MutationObserver;
  });
  afterEach(() => {
    window.MutationObserver = originalObserver;
    jest.restoreAllMocks();
  });

  it('discovers an already initialized standalone grid', async () => {
    const host = document.createElement('div');
    host.setAttribute('data-rv-grid-controls-scope', '');
    const grid = document.createElement('revo-grid') as HTMLRevoGridElement & {
      isGridReady: () => Promise<boolean>;
    };
    grid.isGridReady = jest.fn().mockResolvedValue(true);
    jest
      .spyOn(window.customElements, 'whenDefined')
      .mockResolvedValue(undefined as never);
    host.append(grid);
    document.body.append(host);
    const changed = jest.fn();
    const dispose = observeScopedGrid(host, changed);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(changed).toHaveBeenLastCalledWith(grid);
    dispose();
    host.remove();
  });

  it('continues waiting for an uninitialized standalone grid', async () => {
    const host = document.createElement('div');
    host.setAttribute('data-rv-grid-controls-scope', '');
    const grid = document.createElement('revo-grid') as HTMLRevoGridElement & {
      isGridReady: () => Promise<boolean>;
    };
    grid.isGridReady = jest.fn().mockResolvedValue(false);
    jest
      .spyOn(window.customElements, 'whenDefined')
      .mockResolvedValue(undefined as never);
    host.append(grid);
    document.body.append(host);
    const changed = jest.fn();
    const dispose = observeScopedGrid(host, changed);
    await Promise.resolve();
    await Promise.resolve();
    expect(changed).not.toHaveBeenCalled();
    dispose();
    grid.isGridReady = jest.fn().mockResolvedValue(true);
    const disposeAfterReady = observeScopedGrid(host, changed);
    await Promise.resolve();
    await Promise.resolve();
    expect(changed).toHaveBeenLastCalledWith(grid);
    disposeAfterReady();
    host.remove();
  });

  it('disconnects a grid removed from a scope inside another grid', async () => {
    const outer = document.createElement('revo-grid');
    const host = document.createElement('div');
    host.setAttribute('data-rv-grid-controls-scope', '');
    const wrapper = document.createElement('div');
    const grid = document.createElement('revo-grid') as HTMLRevoGridElement;
    grid.componentOnReady = jest.fn().mockResolvedValue(grid);
    wrapper.append(grid);
    host.append(wrapper);
    outer.append(host);
    document.body.append(outer);
    const changed = jest.fn();
    const dispose = observeScopedGrid(host, changed);
    await Promise.resolve();
    await Promise.resolve();
    expect(changed).toHaveBeenLastCalledWith(grid);
    wrapper.remove();
    mutation(
      [
        {
          target: host,
          addedNodes: [],
          removedNodes: [wrapper],
        } as unknown as MutationRecord,
      ],
      {} as MutationObserver,
    );
    expect(changed).toHaveBeenLastCalledWith(null);
    dispose();
    outer.remove();
  });

  it('removes its host and calls cleanup once when cleanup throws', async () => {
    const host = document.createElement('div');
    const grid = document.createElement('revo-grid') as HTMLRevoGridElement;
    const release = jest.fn(() => {
      throw new Error('cleanup failed');
    });
    const dispose = mountGridControl(host, grid, () => release);
    await Promise.resolve();
    expect(dispose).toThrow('cleanup failed');
    expect(host.children).toHaveLength(0);
    expect(() => dispose()).not.toThrow();
    expect(release).toHaveBeenCalledTimes(1);
  });
});
