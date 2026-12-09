import type { PluginProviders } from '../types';
import { BasePlugin, type WatchConfig } from './base.plugin';
import {
  PLUGIN_SETUP,
  type FunctionalPlugin,
  type PluginContext,
} from './define.plugin';

/**
 * Internal plugin instance behind a `definePlugin` definition.
 * Reuses BasePlugin for watchers, event listeners and their cleanup.
 */
export class FunctionalPluginHost<API extends object = {}> extends BasePlugin {
  readonly name?: string;
  /** Value returned by the setup, or an empty object when it returned nothing. */
  api: API = {} as API;
  readonly context: PluginContext;
  private destroyCallbacks: Array<() => void> = [];
  private destroyed = false;

  constructor(
    revogrid: HTMLRevoGridElement,
    providers: PluginProviders,
    readonly definition: FunctionalPlugin<API>,
  ) {
    super(revogrid, providers);
    if (definition.pluginName !== undefined) {
      this.name = definition.pluginName;
    }
    this.context = Object.freeze({
      revogrid,
      providers,
      watch: this.watch.bind(this),
      addEventListener: this.addEventListener.bind(this),
      removeEventListener: this.removeEventListener.bind(this),
      emit: this.emit.bind(this),
      onDestroy: (cb: () => void) => {
        if (typeof cb !== 'function') {
          throw new TypeError('onDestroy: callback must be a function');
        }
        if (this.destroyed) {
          // Registered after destroy (e.g. from async setup work): clean up right away
          cb();
          return;
        }
        this.destroyCallbacks.push(cb);
      },
    });
  }

  /**
   * Ignored once the plugin is destroyed, so async setup work that finishes
   * after removal can't leave a watcher behind.
   */
  watch<T extends any>(
    prop: string,
    callback: (arg: T) => boolean | void,
    config?: Partial<WatchConfig>,
  ) {
    if (this.destroyed) {
      return;
    }
    super.watch(prop, callback, config);
  }

  /**
   * Ignored once the plugin is destroyed, so async setup work that finishes
   * after removal can't leave a listener behind.
   */
  addEventListener<K extends keyof HTMLRevoGridElementEventMap>(
    eventName: K,
    callback: (
      this: BasePlugin,
      e: CustomEvent<HTMLRevoGridElementEventMap[K]>,
    ) => void,
  ) {
    if (this.destroyed) {
      return;
    }
    super.addEventListener(eventName, callback);
  }

  /**
   * Run `onDestroy` callbacks (last registered first), then clear subscriptions.
   * Every callback runs even if one throws; the first error is rethrown at the end.
   */
  destroy() {
    this.destroyed = true;
    const callbacks = this.destroyCallbacks;
    this.destroyCallbacks = [];
    let failed = false;
    let firstError: unknown;
    for (let i = callbacks.length - 1; i >= 0; i--) {
      try {
        callbacks[i]();
      } catch (e) {
        if (!failed) {
          failed = true;
          firstError = e;
        }
      }
    }
    try {
      super.destroy();
    } finally {
      if (failed) {
        // eslint-disable-next-line no-unsafe-finally
        throw firstError;
      }
    }
  }
}

/**
 * Create and set up a function plugin.
 * If the setup throws, the partly set up plugin is destroyed and the error rethrown.
 */
export function createFunctionalPlugin<API extends object>(
  definition: FunctionalPlugin<API>,
  revogrid: HTMLRevoGridElement,
  providers: PluginProviders,
): FunctionalPluginHost<API> {
  const host = new FunctionalPluginHost(revogrid, providers, definition);
  try {
    const api = definition[PLUGIN_SETUP](host.context);
    if (api !== undefined && api !== null) {
      host.api = api;
    }
  } catch (e) {
    try {
      host.destroy();
    } catch {
      // The setup error is the one worth reporting
    }
    throw e;
  }
  return host;
}

/** Whether a value is a definition created by `definePlugin`. */
export function isFunctionalPlugin(
  value: unknown,
): value is FunctionalPlugin<any> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Partial<FunctionalPlugin>)[PLUGIN_SETUP] === 'function'
  );
}
