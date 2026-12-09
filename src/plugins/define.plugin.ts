import type { PluginProviders } from '../types';
import type { BasePlugin } from './base.plugin';

/**
 * Marks a plugin definition created by `definePlugin`.
 * Registered with `Symbol.for` so definitions stay recognisable when more than
 * one copy of RevoGrid is bundled (for example a framework wrapper and the core package).
 */
export const PLUGIN_SETUP: unique symbol = Symbol.for(
  '@revolist/revogrid/plugin-setup',
);

/**
 * Context passed to a function plugin's setup.
 * Every function is bound to the plugin instance, so it can be destructured.
 */
export interface PluginContext {
  /** Grid element the plugin is attached to. */
  readonly revogrid: HTMLRevoGridElement;
  /** Grid services, same as `BasePlugin.providers`. */
  readonly providers: PluginProviders;
  /** Subscribe to a grid property change. Removed automatically on destroy. */
  watch: BasePlugin['watch'];
  /** Subscribe to a grid event. Removed automatically on destroy. */
  addEventListener: BasePlugin['addEventListener'];
  /** Remove every listener this plugin added for an event. */
  removeEventListener: BasePlugin['removeEventListener'];
  /** Dispatch a cancelable event from the grid element. */
  emit: BasePlugin['emit'];
  /** Runs when the plugin is removed or the grid is destroyed, in reverse registration order. */
  onDestroy(cb: () => void): void;
}

/** What the setup returns becomes the plugin's public API (reachable via lookup). */
export type PluginSetup<API extends object = {}> = (
  ctx: PluginContext,
) => API | void;

/**
 * Plugin definition created by `definePlugin`.
 * Its identity is the plugin's identity, like a class is for class plugins.
 */
export interface FunctionalPlugin<API extends object = {}> {
  readonly [PLUGIN_SETUP]: PluginSetup<API>;
  readonly pluginName?: string;
}

/**
 * Define a plugin as a plain function.
 *
 * Call it once, at module level, and pass the result to the grid's `plugins` property.
 * Each call returns a new definition, so two calls are two different plugins even when
 * their setup code is identical.
 *
 * @example
 * export const Logger = definePlugin(({ addEventListener }) => {
 *   addEventListener('afteredit', (e) => console.log(e.detail));
 * }, { name: 'logger' });
 *
 * grid.plugins = [Logger];
 */
export function definePlugin<API extends object = {}>(
  setup: PluginSetup<API>,
  options?: { name?: string },
): FunctionalPlugin<API> {
  if (typeof setup !== 'function') {
    throw new TypeError('definePlugin: setup must be a function');
  }
  const definition: {
    -readonly [K in keyof FunctionalPlugin<API>]: FunctionalPlugin<API>[K];
  } = {
    [PLUGIN_SETUP]: setup,
  };
  if (options?.name !== undefined) {
    definition.pluginName = options.name;
  }
  return Object.freeze(definition);
}
