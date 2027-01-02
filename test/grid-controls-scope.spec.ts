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
        return new Promise<() => void>((done) => {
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

  it('discovers an initialized standalone grid without a registry definition', async () => {
    const host = document.createElement('div');
    host.setAttribute('data-rv-grid-controls-scope', '');
    const grid = document.createElement('revo-grid') as HTMLRevoGridElement & {
      isGridReady: () => Promise<boolean>;
    };
    grid.isGridReady = jest.fn().mockResolvedValue(true);
    // An adopted standalone grid can be initialized before its destination
    // document registers the custom element.
    const whenDefined = jest
      .spyOn(window.customElements, 'whenDefined')
      .mockReturnValue(new Promise<CustomElementConstructor>(() => {}));
    host.append(grid);
    document.body.append(host);
    const changed = jest.fn();
    const dispose = observeScopedGrid(host, changed);
    await Promise.resolve();
    expect(grid.isGridReady).toHaveBeenCalledTimes(1);
    expect(whenDefined).not.toHaveBeenCalled();
    expect(changed).toHaveBeenLastCalledWith(grid);
    dispose();
    host.remove();
  });

  it('waits for definition when neither readiness method exists', async () => {
    const host = document.createElement('div');
    host.setAttribute('data-rv-grid-controls-scope', '');
    const grid = document.createElement('revo-grid') as HTMLRevoGridElement;
    let define!: (constructor: CustomElementConstructor) => void;
    const whenDefined = jest
      .spyOn(window.customElements, 'whenDefined')
      .mockReturnValue(
        new Promise<CustomElementConstructor>((resolve) => {
          define = resolve;
        }),
      );
    host.append(grid);
    document.body.append(host);
    const changed = jest.fn();
    const dispose = observeScopedGrid(host, changed);
    expect(whenDefined).toHaveBeenCalledWith('revo-grid');
    expect(changed).not.toHaveBeenCalled();

    grid.isGridReady = jest.fn().mockResolvedValue(true);
    define(class extends HTMLElement {});
    await Promise.resolve();
    await Promise.resolve();
    expect(grid.isGridReady).toHaveBeenCalledTimes(1);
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
    grid.isGridReady = jest.fn().mockResolvedValue(true);
    grid.dispatchEvent(new Event('aftergridinit', { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(changed).toHaveBeenLastCalledWith(grid);
    dispose();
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

  it('waits for lazy component readiness even after the initialization event', async () => {
    const host = document.createElement('div');
    host.setAttribute('data-rv-grid-controls-scope', '');
    const grid = document.createElement('revo-grid') as HTMLRevoGridElement;
    let resolve!: (value: HTMLRevoGridElement) => void;
    grid.componentOnReady = jest.fn(
      () => new Promise<HTMLRevoGridElement>((done) => (resolve = done)),
    );
    host.append(grid);
    document.body.append(host);
    const changed = jest.fn();
    const dispose = observeScopedGrid(host, changed);
    grid.dispatchEvent(new Event('aftergridinit', { bubbles: true }));
    expect(changed).not.toHaveBeenCalled();
    resolve(grid);
    await Promise.resolve();
    await Promise.resolve();
    expect(changed).toHaveBeenLastCalledWith(grid);
    expect(grid.componentOnReady).toHaveBeenCalledTimes(1);
    dispose();
    host.remove();
  });

  it('keeps the scope discoverable when mounting directly into it', async () => {
    const host = document.createElement('div');
    host.setAttribute('data-rv-grid-controls-scope', '');
    const grid = document.createElement('revo-grid') as HTMLRevoGridElement;
    grid.componentOnReady = jest.fn().mockResolvedValue(grid);
    host.append(grid);
    document.body.append(host);
    const changed = jest.fn();
    const dispose = observeScopedGrid(host, changed);
    await Promise.resolve();
    await Promise.resolve();

    const unmount = mountGridControl(host, grid, (target) => {
      target.append(document.createElement('revo-grid'));
    });
    const target = host.lastElementChild!;
    const mutate = (addedNodes: Node[], removedNodes: Node[]) =>
      mutation(
        [
          {
            target: host,
            addedNodes,
            removedNodes,
          } as unknown as MutationRecord,
        ],
        {} as MutationObserver,
      );
    mutate([target], []);
    expect(host.hasAttribute('data-rv-grid-control-host')).toBe(false);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenLastCalledWith(grid);
    expect(grid.componentOnReady).toHaveBeenCalledTimes(1);

    grid.remove();
    mutate([], [grid]);
    expect(changed).toHaveBeenLastCalledWith(null);

    const replacement = document.createElement(
      'revo-grid',
    ) as HTMLRevoGridElement;
    replacement.componentOnReady = jest.fn().mockResolvedValue(replacement);
    host.append(replacement);
    mutate([replacement], []);
    await Promise.resolve();
    await Promise.resolve();
    expect(changed).toHaveBeenLastCalledWith(replacement);

    unmount();
    expect(host.children).toHaveLength(1);
    expect(host.firstElementChild).toBe(replacement);
    dispose();
    host.remove();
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
