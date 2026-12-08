import { h } from '@stencil/core';
import type { PluginProviders, PluginBaseComponent } from '../types';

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
   * @param prop - property name
   * @param callback - callback function
   * @param immediate - trigger callback immediately with current value
   */
  watch<T extends any>(
    prop: string,
    callback: (arg: T) => boolean | void,
    { immediate }: Partial<WatchConfig> = { immediate: false },
  ) {
    const nativeValueDesc =
      Object.getOwnPropertyDescriptor(this.revogrid, prop) ||
      Object.getOwnPropertyDescriptor(
        this.revogrid.constructor.prototype,
        prop,
      );

    // Overwrite property descriptor for this instance
    Object.defineProperty(this.revogrid, prop, {
      configurable: true,
      enumerable: nativeValueDesc?.enumerable ?? true,
      set(val: T) {
        const keepDefault = callback(val);
        if (keepDefault === false) {
          return;
        }
        // Continue with native behavior
        return nativeValueDesc?.set?.call(this, val);
      },
      get() {
        // Continue with native behavior
        return nativeValueDesc?.get?.call(this);
      },
    });
    if (immediate) {
      callback(
        nativeValueDesc?.get
          ? nativeValueDesc.get.call(this.revogrid)
          : nativeValueDesc?.value,
      );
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
  }
}

export type GridPlugin = typeof BasePlugin;
