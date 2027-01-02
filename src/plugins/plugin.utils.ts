import type { GridPlugin } from './base.plugin';
import { isFunctionalPlugin } from './functional.plugin.host';

/** Runtime guard for class and functional plugin definitions. */
export function isGridPlugin(plugin: unknown): plugin is GridPlugin {
  return isFunctionalPlugin(plugin) || typeof plugin === 'function' && typeof plugin.prototype === 'object';
}
