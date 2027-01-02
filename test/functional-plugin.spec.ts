import { BasePlugin } from '../src/plugins/base.plugin';
import { definePlugin, PLUGIN_SETUP } from '../src/plugins/define.plugin';
import { PluginService } from '../src/components/revoGrid/plugin.service';
import type { PluginProviders } from '../src/types';

/**
 * Minimal grid stand-in: props are accessors on the prototype, like Stencil's.
 * (Mock-doc custom elements bypass own accessors on assignment, so they can't test `watch`.)
 */
class FakeGrid {
  private readonly events = document.createElement('div');
  private data: unknown;
  get additionalData() {
    return this.data;
  }
  set additionalData(value: unknown) {
    this.data = value;
  }
  refresh = jest.fn();
  addEventListener(...args: Parameters<HTMLElement['addEventListener']>) {
    this.events.addEventListener(...args);
  }
  removeEventListener(...args: Parameters<HTMLElement['removeEventListener']>) {
    this.events.removeEventListener(...args);
  }
  dispatchEvent(event: Event) {
    return this.events.dispatchEvent(event);
  }
}

function createHarness() {
  const grid = new FakeGrid() as unknown as HTMLRevoGridElement;
  const service = new PluginService();
  const providers = { plugins: service } as unknown as PluginProviders;
  const setPlugins = (
    next: HTMLRevoGridElement['plugins'],
    prev?: HTMLRevoGridElement['plugins'],
  ) => service.addUserPluginsAndCreate(grid, next, prev, providers);
  return { grid, service, providers, setPlugins };
}

describe('definePlugin', () => {
  it('returns a frozen, stable definition marked with the setup symbol', () => {
    const setup = () => {};
    const def = definePlugin(setup, { name: 'x' });
    expect(Object.isFrozen(def)).toBe(true);
    expect(def[PLUGIN_SETUP]).toBe(setup);
    expect(def.pluginName).toBe('x');
    expect('pluginName' in definePlugin(setup)).toBe(false);
    expect(() => definePlugin(undefined as never)).toThrow(TypeError);
  });
});

describe('function plugins in PluginService', () => {
  it('creates a function plugin once and does not recreate it for the same definition', () => {
    const { setPlugins, service } = createHarness();
    const setup = jest.fn();
    const def = definePlugin(setup);

    setPlugins([def]);
    expect(setup).toHaveBeenCalledTimes(1);
    expect(service.get()).toHaveLength(1);

    setPlugins([def], [def]);
    setPlugins([def, def], [def]);
    expect(setup).toHaveBeenCalledTimes(1);
    expect(service.get()).toHaveLength(1);
    service.destroy();
  });

  it('destroys a removed function plugin: onDestroy runs, listeners and watchers stop', () => {
    const { grid, setPlugins, service } = createHarness();
    const order: string[] = [];
    const onEvent = jest.fn();
    const onWatch = jest.fn();
    const def = definePlugin(({ addEventListener, watch, onDestroy }) => {
      addEventListener('beforeheaderclick', onEvent);
      watch('additionalData', onWatch);
      onDestroy(() => order.push('first'));
      onDestroy(() => order.push('second'));
    });

    setPlugins([def]);
    grid.dispatchEvent(new CustomEvent('beforeheaderclick'));
    grid.additionalData = { v: 1 };
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onWatch).toHaveBeenCalledTimes(1);

    setPlugins([], [def]);
    expect(order).toEqual(['second', 'first']);
    expect(service.get()).toEqual([]);
    expect(service.getByClass(def)).toBeUndefined();

    grid.dispatchEvent(new CustomEvent('beforeheaderclick'));
    grid.additionalData = { v: 2 };
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onWatch).toHaveBeenCalledTimes(1);
    expect(grid.additionalData).toEqual({ v: 2 });
  });

  it('adds, removes and reorders a mixed list of class and function plugins', () => {
    const { setPlugins, service } = createHarness();
    const classCreated = jest.fn();
    const classDestroyed = jest.fn();
    class ClassPlugin extends BasePlugin {
      constructor(...args: ConstructorParameters<typeof BasePlugin>) {
        super(...args);
        classCreated();
      }
      destroy() {
        classDestroyed();
        super.destroy();
      }
    }
    const fnSetup = jest.fn();
    const fnDestroyed = jest.fn();
    const Fn = definePlugin((ctx) => {
      fnSetup();
      ctx.onDestroy(fnDestroyed);
    });

    setPlugins([ClassPlugin, Fn]);
    const [classInstance, fnInstance] = service.get();
    expect(classInstance).toBeInstanceOf(ClassPlugin);
    expect(service.getByClass(Fn)).toBe(fnInstance);

    // Reorder: nothing is created or destroyed
    setPlugins([Fn, ClassPlugin], [ClassPlugin, Fn]);
    expect(classCreated).toHaveBeenCalledTimes(1);
    expect(fnSetup).toHaveBeenCalledTimes(1);
    expect(service.get()).toEqual([classInstance, fnInstance]);

    // Remove the class only
    setPlugins([Fn], [Fn, ClassPlugin]);
    expect(classDestroyed).toHaveBeenCalledTimes(1);
    expect(fnDestroyed).not.toHaveBeenCalled();
    expect(service.get()).toEqual([fnInstance]);

    // Re-add the class, remove the function
    setPlugins([ClassPlugin], [Fn]);
    expect(classCreated).toHaveBeenCalledTimes(2);
    expect(fnDestroyed).toHaveBeenCalledTimes(1);
    expect(service.get()).toHaveLength(1);
    expect(service.getByClass(ClassPlugin)).not.toBe(classInstance);
    expect(service.getByClass(Fn)).toBeUndefined();

    service.destroy();
    expect(classDestroyed).toHaveBeenCalledTimes(2);
  });

  it('exposes the setup API through getPlugin and the name through getByName', () => {
    const { setPlugins, service, providers } = createHarness();
    const Providers = definePlugin(({ providers }) => ({ providers }), {
      name: 'Providers',
    });
    const NoApi = definePlugin(() => {});

    expect(service.getPlugin(Providers)).toBeUndefined();
    setPlugins([Providers, NoApi]);

    expect(service.getPlugin(Providers)?.providers).toBe(providers);
    expect(service.getPlugin(NoApi)).toEqual({});
    expect(service.getByName('providers')).toBe(service.getByClass(Providers));
    expect(service.getByName('providers')?.name).toBe('Providers');

    setPlugins([NoApi], [Providers, NoApi]);
    expect(service.getPlugin(Providers)).toBeUndefined();
    expect(service.getByName('providers')).toBeUndefined();
    service.destroy();
    expect(service.getPlugin(NoApi)).toBeUndefined();
  });

  it('treats two definitions with identical setup code as separate plugins', () => {
    const { setPlugins, service } = createHarness();
    const setup = jest.fn(() => ({ id: Symbol() }));
    const A = definePlugin(setup);
    const B = definePlugin(setup);

    setPlugins([A, B]);
    expect(setup).toHaveBeenCalledTimes(2);
    expect(service.get()).toHaveLength(2);
    expect(service.getPlugin(A)).not.toBe(service.getPlugin(B));

    setPlugins([B], [A, B]);
    expect(service.getPlugin(A)).toBeUndefined();
    expect(service.getPlugin(B)).toBeDefined();
    service.destroy();
  });

  it('destroys the host and keeps no entry when setup throws', () => {
    const { grid, setPlugins, service } = createHarness();
    const onEvent = jest.fn();
    const cleanup = jest.fn();
    const error = new Error('setup failed');
    const Broken = definePlugin(({ addEventListener, onDestroy }) => {
      addEventListener('beforeheaderclick', onEvent);
      onDestroy(cleanup);
      throw error;
    });

    expect(() => setPlugins([Broken])).toThrow(error);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(service.get()).toEqual([]);
    expect(service.getByClass(Broken)).toBeUndefined();
    expect(service.getPlugin(Broken)).toBeUndefined();
    grid.dispatchEvent(new CustomEvent('beforeheaderclick'));
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('runs every onDestroy callback and still destroys when one throws', () => {
    const { grid, setPlugins, service } = createHarness();
    const onEvent = jest.fn();
    const first = new Error('first');
    const calls: string[] = [];
    const Def = definePlugin(({ addEventListener, onDestroy }) => {
      addEventListener('beforeheaderclick', onEvent);
      onDestroy(() => calls.push('a'));
      onDestroy(() => {
        calls.push('b');
        throw new Error('second');
      });
      onDestroy(() => {
        calls.push('c');
        throw first;
      });
    });
    setPlugins([Def]);

    expect(() => setPlugins([], [Def])).toThrow(first);
    expect(calls).toEqual(['c', 'b', 'a']);
    expect(service.get()).toEqual([]);
    expect(service.getByClass(Def)).toBeUndefined();
    grid.dispatchEvent(new CustomEvent('beforeheaderclick'));
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('rejects a duplicate name without keeping a map entry for the new definition', () => {
    const { setPlugins, service } = createHarness();
    const cleanup = jest.fn();
    const A = definePlugin(() => {}, { name: 'dup' });
    const B = definePlugin(({ onDestroy }) => onDestroy(cleanup), {
      name: 'DUP',
    });

    expect(() => setPlugins([A, B])).toThrow('already registered');
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(service.getByClass(B)).toBeUndefined();
    expect(service.getByName('dup')).toBe(service.getByClass(A));
    service.destroy();
  });

  it('removes the map entry when a plugin is removed directly', () => {
    const { setPlugins, service } = createHarness();
    const Def = definePlugin(() => ({ ok: true }));
    setPlugins([Def]);
    const host = service.getByClass(Def)!;
    service.remove(host);
    expect(service.getPlugin(Def)).toBeUndefined();

    // Same definition can be created again
    setPlugins([Def], []);
    expect(service.getPlugin(Def)).toEqual({ ok: true });
    service.destroy();
  });

  it('ignores watchers, listeners and onDestroy registered after removal', async () => {
    const { grid, setPlugins } = createHarness();
    const onWatch = jest.fn();
    const onEvent = jest.fn();
    const lateCleanup = jest.fn();
    let release!: () => void;
    const ready = new Promise<void>((resolve) => (release = resolve));
    const Async = definePlugin(({ watch, addEventListener, onDestroy }) => {
      ready.then(() => {
        watch('additionalData', onWatch, { immediate: true });
        addEventListener('beforeheaderclick', onEvent);
        onDestroy(lateCleanup);
      });
    });

    setPlugins([Async]);
    setPlugins([], [Async]);
    release();
    await ready;

    grid.additionalData = { v: 1 };
    grid.dispatchEvent(new CustomEvent('beforeheaderclick'));
    expect(onWatch).not.toHaveBeenCalled();
    expect(onEvent).not.toHaveBeenCalled();
    expect(lateCleanup).toHaveBeenCalledTimes(1);
    expect(
      Object.getOwnPropertyDescriptor(grid, 'additionalData'),
    ).toBeUndefined();
    expect(grid.additionalData).toEqual({ v: 1 });
  });

  it('works with the documented RefreshOnVersion example', async () => {
    const { grid, setPlugins, service } = createHarness();
    const refresh = grid.refresh as jest.Mock;
    const RefreshOnVersion = definePlugin(
      ({ revogrid, watch, onDestroy }) => {
        let pending = false;
        let alive = true;
        watch('additionalData', () => {
          if (pending) return;
          pending = true;
          queueMicrotask(() => {
            pending = false;
            if (alive) revogrid.refresh('all');
          });
        });
        onDestroy(() => {
          alive = false;
        });
      },
      { name: 'refresh-on-version' },
    );

    setPlugins([RefreshOnVersion]);
    grid.additionalData = { version: 1 };
    grid.additionalData = { version: 2 };
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith('all');
    expect(service.getByName('refresh-on-version')).toBeDefined();

    grid.additionalData = { version: 3 };
    setPlugins([], [RefreshOnVersion]);
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('BasePlugin.watch shared descriptors', () => {
  it('fires every watcher of a prop and restores the original descriptor', () => {
    const grid = new FakeGrid() as unknown as HTMLRevoGridElement;
    expect(
      Object.getOwnPropertyDescriptor(grid, 'additionalData'),
    ).toBeUndefined();
    const a = new BasePlugin(grid, {} as never);
    const b = new BasePlugin(grid, {} as never);
    const first = jest.fn();
    const second = jest.fn();
    a.watch('additionalData', first);
    b.watch('additionalData', second);

    grid.additionalData = { v: 1 };
    expect(first).toHaveBeenCalledWith({ v: 1 });
    expect(second).toHaveBeenCalledWith({ v: 1 });

    a.destroy();
    grid.additionalData = { v: 2 };
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    expect(grid.additionalData).toEqual({ v: 2 });

    b.destroy();
    expect(
      Object.getOwnPropertyDescriptor(grid, 'additionalData'),
    ).toBeUndefined();
    grid.additionalData = { v: 3 };
    expect(second).toHaveBeenCalledTimes(2);
    expect(grid.additionalData).toEqual({ v: 3 });
  });

  it('restores an own accessor descriptor and skips the set when a watcher returns false', () => {
    let value = 1;
    const get = () => value;
    const set = (next: number) => {
      value = next;
    };
    const target = {} as { count: number };
    Object.defineProperty(target, 'count', {
      get,
      set,
      configurable: true,
      enumerable: true,
    });
    const grid = target as unknown as HTMLRevoGridElement;
    const a = new BasePlugin(grid, {} as never);
    const b = new BasePlugin(grid, {} as never);
    const seen: number[] = [];
    a.watch<number>('count', (v) => {
      seen.push(v);
      return v < 10;
    });
    b.watch<number>('count', (v) => {
      seen.push(-v);
    });

    target.count = 5;
    target.count = 50;
    expect(seen).toEqual([5, -5, 50, -50]);
    expect(target.count).toBe(5);

    a.destroy();
    target.count = 50;
    expect(target.count).toBe(50);

    b.destroy();
    const restored = Object.getOwnPropertyDescriptor(target, 'count');
    expect(restored?.get).toBe(get);
    expect(restored?.set).toBe(set);
  });

  it('keeps data property values when watching and after restore', () => {
    const target = { plain: 1 } as { plain: number; missing?: number };
    const grid = target as unknown as HTMLRevoGridElement;
    const plugin = new BasePlugin(grid, {} as never);
    const seen: Array<number | undefined> = [];
    plugin.watch<number>(
      'plain',
      (v) => {
        seen.push(v);
      },
      { immediate: true },
    );
    plugin.watch<number>('missing', (v) => {
      seen.push(v);
    });

    target.plain = 2;
    target.missing = 3;
    expect(seen).toEqual([1, 2, 3]);
    expect(target.plain).toBe(2);
    expect(target.missing).toBe(3);

    plugin.destroy();
    expect(Object.getOwnPropertyDescriptor(target, 'plain')).toMatchObject({
      value: 2,
      writable: true,
    });
    expect(target.missing).toBe(3);
  });

  it('keeps the value being set when its callback releases the last watcher', () => {
    const target = { bar: 1 } as { bar: number };
    const grid = target as unknown as HTMLRevoGridElement;
    const plugin = new BasePlugin(grid, {} as never);
    plugin.watch<number>('bar', () => {
      plugin.destroy();
    });

    target.bar = 2;
    expect(target.bar).toBe(2);
    expect(Object.getOwnPropertyDescriptor(target, 'bar')).toMatchObject({
      value: 2,
      writable: true,
    });
  });

  it('forwards the set and restores a prototype accessor when the callback releases the last watcher', () => {
    const grid = new FakeGrid() as unknown as HTMLRevoGridElement;
    const plugin = new BasePlugin(grid, {} as never);
    plugin.watch('additionalData', () => {
      plugin.destroy();
    });

    grid.additionalData = { v: 1 };
    expect(grid.additionalData).toEqual({ v: 1 });
    expect(
      Object.getOwnPropertyDescriptor(grid, 'additionalData'),
    ).toBeUndefined();
  });

  it('still vetoes and restores when a callback returns false after releasing the last watcher', () => {
    const target = { bar: 1 } as { bar: number };
    const grid = target as unknown as HTMLRevoGridElement;
    const plugin = new BasePlugin(grid, {} as never);
    plugin.watch<number>('bar', () => {
      plugin.destroy();
      return false;
    });

    target.bar = 2;
    expect(target.bar).toBe(1);
    expect(Object.getOwnPropertyDescriptor(target, 'bar')).toMatchObject({
      value: 1,
      writable: true,
    });
  });

  it('keeps watching when a callback releases the last watcher and registers a new one', () => {
    const target = { bar: 1 } as { bar: number };
    const grid = target as unknown as HTMLRevoGridElement;
    const first = new BasePlugin(grid, {} as never);
    const second = new BasePlugin(grid, {} as never);
    const next = jest.fn();
    first.watch<number>('bar', () => {
      first.destroy();
      second.watch<number>('bar', next);
    });

    target.bar = 2;
    target.bar = 3;
    expect(target.bar).toBe(3);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(3);

    second.destroy();
    expect(Object.getOwnPropertyDescriptor(target, 'bar')).toMatchObject({
      value: 3,
      writable: true,
    });
  });
});
