const scopeAttribute = 'data-rv-grid-controls-scope';
const scopeTag = 'revo-grid-controls-provider';
const scopeSelector = `[${scopeAttribute}],${scopeTag}`;
const gridSelector = 'revo-grid';
const controlHostSelector = '[data-rv-grid-control-host]';

// Node identity works for custom elements adopted from another document.
const isElement = (node: EventTarget | null): node is Element =>
  (node as Node | null)?.nodeType === 1;

/** Connect a framework scope to grid elements without depending on a framework VNode. */
export function observeScopedGrid(
  host: HTMLElement,
  change: (grid: HTMLRevoGridElement | null) => void,
): () => void {
  const win = host.ownerDocument.defaultView;
  if (!win) {
    return () => {};
  }

  let current: HTMLRevoGridElement | null = null;
  let candidates: HTMLRevoGridElement[] = [];
  let active = true;
  const ready = new WeakSet<HTMLRevoGridElement>();
  const waiting = new WeakSet<HTMLRevoGridElement>();
  const owns = (grid: Element) => {
    const enclosingGrid = grid.parentElement?.closest(gridSelector);
    const controlHost = grid.closest(controlHostSelector);
    return (
      grid.closest(scopeSelector) === host &&
      (!controlHost || !host.contains(controlHost)) &&
      (!enclosingGrid || !host.contains(enclosingGrid))
    );
  };
  const publish = () => {
    if (candidates.length > 1) {
      if (current) {
        current = null;
        change(null);
      }
      throw new Error(
        'A grid controls scope supports only one grid; use a separate provider for each grid.',
      );
    }
    const next =
      candidates[0] && ready.has(candidates[0]) ? candidates[0] : null;
    if (current !== next) {
      current = next;
      change(next);
    }
  };
  const trackReady = (grid: HTMLRevoGridElement) => {
    if (ready.has(grid) || waiting.has(grid)) {
      return;
    }
    waiting.add(grid);
    const wait = () => {
      if (!active || !candidates.includes(grid) || !owns(grid)) {
        waiting.delete(grid);
        return;
      }
      const readiness =
        typeof grid.componentOnReady === 'function'
          ? grid.componentOnReady().then(() => true)
          : grid.isGridReady?.();
      if (!readiness) {
        waiting.delete(grid);
        return;
      }
      void readiness.then(
        isReady => {
          waiting.delete(grid);
          if (isReady && active && candidates.includes(grid) && owns(grid)) {
            ready.add(grid);
            publish();
          }
        },
        () => {
          waiting.delete(grid);
        },
      );
    };
    if (
      typeof grid.componentOnReady === 'function' ||
      typeof grid.isGridReady === 'function'
    ) {
      wait();
    } else {
      void win.customElements.whenDefined(gridSelector).then(wait);
    }
  };
  const scan = () => {
    candidates = Array.from(
      host.querySelectorAll<HTMLRevoGridElement>(gridSelector),
    ).filter(owns);
    publish();
    for (const grid of candidates) {
      trackReady(grid);
    }
  };
  const onReady = (event: Event) => {
    const grid = event.target;
    if (
      !isElement(grid) ||
      grid.localName !== gridSelector ||
      !owns(grid)
    ) {
      return;
    }
    scan();
    const candidate = grid as HTMLRevoGridElement;
    // Lazy elements must finish their first render before connecting controls.
    if (typeof candidate.componentOnReady !== 'function') {
      // aftergridinit is emitted just before the standalone initialization flag.
      void Promise.resolve().then(() => {
        if (active && candidates.includes(candidate) && owns(candidate)) {
          ready.add(candidate);
          publish();
        }
      });
    }
  };
  const observer = new win.MutationObserver(records => {
    for (const record of records) {
      // Grid rendering and virtualization produce frequent internal mutations.
      // A directly inserted/removed grid or scope still triggers discovery.
      const target =
        isElement(record.target)
          ? record.target
          : record.target.parentElement;
      const controlHost = target?.closest(controlHostSelector);
      if (controlHost && host.contains(controlHost)) {
        continue;
      }
      const enclosingGrid = target?.closest(gridSelector);
      const insideGrid = !!enclosingGrid && host.contains(enclosingGrid);
      const relevant = [
        ...Array.from(record.addedNodes),
        ...Array.from(record.removedNodes),
      ].some(node => {
        if (!isElement(node)) {
          return false;
        }
        if (
          node.localName === gridSelector ||
          node.localName === scopeTag ||
          node.hasAttribute(scopeAttribute)
        ) {
          return true;
        }
        return (
          !insideGrid &&
          !!node.querySelector(`${gridSelector},${scopeSelector}`)
        );
      });
      if (relevant) {
        scan();
        return;
      }
    }
  });
  host.addEventListener('aftergridinit', onReady, true);
  observer.observe(host, { childList: true, subtree: true });
  try {
    scan();
  } catch (error) {
    active = false;
    observer.disconnect();
    host.removeEventListener('aftergridinit', onReady, true);
    throw error;
  }
  return () => {
    active = false;
    observer.disconnect();
    host.removeEventListener('aftergridinit', onReady, true);
    candidates = [];
    if (current) {
      current = null;
      change(null);
    }
  };
}

/** Mount an application-owned control for a scoped grid. */
export type GridControlMount = (
  host: HTMLElement,
  grid: HTMLRevoGridElement,
  signal: AbortSignal,
) =>
  | void
  | (() => void)
  | { destroy(): void }
  | Promise<void | (() => void) | { destroy(): void }>;

/** Mount a control and release it, including results that arrive after teardown. */
export function mountGridControl(
  host: HTMLElement,
  grid: HTMLRevoGridElement,
  mount: GridControlMount,
): () => void {
  const target = host.ownerDocument.createElement('div');
  target.dataset.rvGridControlHost = '';
  host.appendChild(target);
  const abort = new AbortController();
  let dispose: (() => void) | undefined;
  void (async () => {
    const result = await mount(target, grid, abort.signal);
    let release: (() => void) | undefined;
    if (typeof result === 'function') {
      release = result;
    } else if (result) {
      release = () => result.destroy();
    }
    if (!abort.signal.aborted) {
      dispose = release;
    } else {
      release?.();
    }
  })().catch((error: unknown) => {
    if (!abort.signal.aborted) {
      console.error('Could not connect grid control:', error);
    }
  });
  return () => {
    if (abort.signal.aborted) {
      return;
    }
    abort.abort();
    const release = dispose;
    dispose = undefined;
    try {
      release?.();
    } finally {
      target.remove();
    }
  };
}
