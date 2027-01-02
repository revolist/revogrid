import { h } from '@stencil/core';
import type { PluginProviders, PluginBaseComponent } from '../types';
import type { FunctionalPlugin } from './define.plugin';

export type WatchConfig = { immediate: boolean };

/**
 * Base layer for plugins
 * Provide minimal starting core for plugins to work
 * Extend this class to create plugin
 */
export class BasePlugin implements PluginBaseComponent {
  readonly h = h;
  readonly subscriptions: Record<string, (...args: any[]) => void> = {};
  private readonly eventSubscriptions: Array<{
    eventName: string;
    callback: (...args: any[]) => void;
  }> = [];
  private readonly watchers: Array<{
    target: object;
    prop: string;
    registration: WatchRegistration;
  }> = [];
  constructor(
    public revogrid: HTMLRevoGridElement,
    public providers: PluginProviders,
  ) {}
  /**
   *
   * @param eventName - event name to subscribe to in revo-grid component (e.g. 'beforeheaderclick')
   * @param callback - callback function for event
   */
  addEventListener<K extends keyof HTMLRevoGridElementEventMap>(
    eventName: K,
    callback: (
      this: BasePlugin,
      e: CustomEvent<HTMLRevoGridElementEventMap[K]>,
    ) => void,
  ) {
    this.revogrid.addEventListener(eventName as string, callback);
    this.subscriptions[eventName as string] = callback;
    this.eventSubscriptions.push({
      eventName: eventName as string,
      callback,
    });
  }

  /**
   * Subscribe to property change in revo-grid component
   * You can return false in callback to prevent default value set
   *
   * Several plugins can watch the same property: every callback runs, in
   * registration order, and the value is not set if any of them returns false.
   * Watchers are removed when the plugin is destroyed.
   *
   * @param prop - property name
   * @param callback - callback function
   * @param immediate - trigger callback immediately with current value
   */
  watch<T extends any>(
    prop: string,
    callback: (arg: T) => boolean | void,
    { immediate }: Partial<WatchConfig> = { immediate: false },
  ) {
    const entry = getWatchEntry(this.revogrid, prop);
    const registration: WatchRegistration = { callback };
    entry.registrations.push(registration);
    this.watchers.push({ target: this.revogrid, prop, registration });
    if (immediate) {
      callback(entry.read(this.revogrid));
    }
  }

  /**
   * Remove event listener
   * @param eventName
   */
  removeEventListener(eventName: string) {
    this.eventSubscriptions
      .filter((subscription) => subscription.eventName === eventName)
      .forEach(({ callback }) =>
        this.revogrid.removeEventListener(eventName, callback),
      );
    for (let i = this.eventSubscriptions.length - 1; i >= 0; i--) {
      if (this.eventSubscriptions[i].eventName === eventName) {
        this.eventSubscriptions.splice(i, 1);
      }
    }
    delete this.subscriptions[eventName];
  }

  /**
   * Emit event from revo-grid component
   * Event can be cancelled by calling event.preventDefault() in callback
   */
  emit<T = any>(eventName: string, detail?: T) {
    const event = new CustomEvent<T>(eventName, { detail, cancelable: true });
    this.revogrid.dispatchEvent(event);
    return event;
  }

  /**
   * Clear all subscriptions
   */
  clearSubscriptions() {
    for (let type in this.subscriptions) {
      this.removeEventListener(type);
    }
  }

  /**
   * Destroy plugin and clear all subscriptions
   */
  destroy() {
    this.clearSubscriptions();
    this.clearWatchers();
  }

  /**
   * Remove every property watcher registered by this plugin
   */
  private clearWatchers() {
    for (const { target, prop, registration } of this.watchers.splice(0)) {
      releaseWatchEntry(target, prop, registration);
    }
  }
}

/**
 * Plugin definition accepted by the `plugins` property:
 * a class extending `BasePlugin`, or a definition created with `definePlugin`.
 */
export type GridPlugin = typeof BasePlugin | FunctionalPlugin<any>;

type WatchRegistration = { callback: (arg: any) => boolean | void };

type WatchEntry = {
  registrations: WatchRegistration[];
  /** Reads the current value of the property, bypassing watchers. */
  read: (target: object) => any;
  /** Removes the shared descriptor, restoring the property as it was before. */
  restore: () => void;
};

/**
 * One shared descriptor per (element, prop). Each descriptor holds the list of
 * watcher callbacks, so plugins do not overwrite or chain each other and a
 * destroyed plugin's callbacks can be removed.
 */
const watchEntries = new WeakMap<object, Map<string, WatchEntry>>();

function getWatchEntry(target: object, prop: string): WatchEntry {
  let entries = watchEntries.get(target);
  if (!entries) {
    entries = new Map();
    watchEntries.set(target, entries);
  }
  const existing = entries.get(prop);
  if (existing) {
    return existing;
  }

  const original = Object.getOwnPropertyDescriptor(target, prop);
  const native = original || findInheritedDescriptor(target, prop);
  const isAccessor = !!(native?.get || native?.set);
  // Data properties (or missing ones) keep their value here while watched
  let value = native && !isAccessor ? native.value : undefined;
  let written = false;

  const read = (self: object) => (isAccessor ? native?.get?.call(self) : value);
  const registrations: WatchRegistration[] = [];
  function get(this: object) {
    return read(this);
  }
  // While a set is running, restoring is deferred until it finishes, so a
  // callback that releases the last watcher doesn't lose the value being set
  let activeSets = 0;
  let restorePending = false;
  function set(this: object, val: any) {
    activeSets++;
    try {
      let keepDefault = true;
      // Snapshot so callbacks may unwatch while running
      for (const { callback } of registrations.slice()) {
        if (callback(val) === false) {
          keepDefault = false;
        }
      }
      if (!keepDefault) {
        return;
      }
      if (isAccessor) {
        native?.set?.call(this, val);
      } else {
        value = val;
        written = true;
      }
    } finally {
      activeSets--;
      if (restorePending && !activeSets) {
        restorePending = false;
        // A watcher may have registered again while the set was running
        if (!registrations.length) {
          restoreNow();
        }
      }
    }
  }

  Object.defineProperty(target, prop, {
    configurable: true,
    enumerable: native?.enumerable ?? true,
    get,
    set,
  });

  function restoreNow() {
    entries?.delete(prop);
    const current = Object.getOwnPropertyDescriptor(target, prop);
    if (current?.get !== get || current?.set !== set) {
      // Someone redefined the property after us: leave their descriptor alone
      return;
    }
    if (original) {
      Object.defineProperty(
        target,
        prop,
        isAccessor ? original : { ...original, value },
      );
    } else if (!isAccessor && written) {
      Object.defineProperty(target, prop, {
        configurable: true,
        enumerable: true,
        writable: true,
        value,
      });
    } else {
      delete (target as Record<string, unknown>)[prop];
    }
  }

  const entry: WatchEntry = {
    registrations,
    read,
    restore() {
      if (activeSets) {
        restorePending = true;
        return;
      }
      restoreNow();
    },
  };
  entries.set(prop, entry);
  return entry;
}

function findInheritedDescriptor(target: object, prop: string) {
  for (
    let proto = Object.getPrototypeOf(target);
    proto;
    proto = Object.getPrototypeOf(proto)
  ) {
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    if (desc) {
      return desc;
    }
  }
  return undefined;
}

function releaseWatchEntry(
  target: object,
  prop: string,
  registration: WatchRegistration,
) {
  const entry = watchEntries.get(target)?.get(prop);
  if (!entry) {
    return;
  }
  const index = entry.registrations.indexOf(registration);
  if (index > -1) {
    entry.registrations.splice(index, 1);
  }
  if (!entry.registrations.length) {
    entry.restore();
  }
}
