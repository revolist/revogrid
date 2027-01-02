import { PluginBaseComponent, PluginProviders, PluginServiceBase } from '@type';
import type { GridPlugin } from '../../plugins/base.plugin';
import type { FunctionalPlugin } from '../../plugins/define.plugin';
import {
  FunctionalPluginHost,
  createFunctionalPlugin,
  isFunctionalPlugin,
} from '../../plugins/functional.plugin.host';

/**
 * Plugin service
 * Manages plugins
 */
export class PluginService implements PluginServiceBase {
  /**
   * Plugins
   * Define plugins collection
   */
  internalPlugins: PluginBaseComponent[] = [];
  private readonly pluginsByName = new Map<string, PluginBaseComponent>();
  /** Instances created from user plugin definitions, keyed by definition */
  private readonly userPlugins = new Map<GridPlugin, PluginBaseComponent>();
  private readonly retainedUserPlugins = new Set<GridPlugin>();

  /**
   * Get all plugins
   */
  get() {
    return [...this.internalPlugins];
  }

  /**
   * Add plugin to collection
   */
  add(plugin: PluginBaseComponent) {
    if (this.internalPlugins.includes(plugin)) {
      for (const [definition, instance] of this.userPlugins) {
        if (instance === plugin) {
          this.retainedUserPlugins.add(definition);
          return;
        }
      }
    }
    const name = plugin.name?.toLowerCase();
    const existing = name !== undefined ? this.pluginsByName.get(name) : undefined;
    if (existing) {
      if (existing !== plugin) plugin.destroy?.();
      throw new Error(`A plugin named "${plugin.name}" is already registered`);
    }
    this.internalPlugins.push(plugin);
    if (name !== undefined) this.pluginsByName.set(name, plugin);
  }

  /**
   * Add user plugins and create
   */
  addUserPluginsAndCreate(
    element: HTMLRevoGridElement,
    plugins: GridPlugin[] = [],
    prevPlugins?: GridPlugin[],
    pluginData?: PluginProviders,
  ) {
    if (!pluginData) {
      return;
    }

    // Step 1: Identify plugins to remove, compare new and old plugins
    const pluginsToRemove =
      prevPlugins?.filter((prevPlugin) => !plugins.includes(prevPlugin)) || [];

    // Step 2: Remove old plugins
    pluginsToRemove.forEach((definition) => {
      const plugin = this.findUserPlugin(definition);
      if (plugin) {
        this.remove(plugin);
      }
    });

    // Step 3: Register user plugins, skipping definitions that already have an instance
    plugins?.forEach((definition) => {
      if (this.findUserPlugin(definition)) {
        return;
      }
      const plugin = isFunctionalPlugin(definition)
        ? createFunctionalPlugin(definition, element, pluginData)
        : new definition(element, pluginData);
      this.add(plugin);
      this.userPlugins.set(definition, plugin);
    });
  }

  /** Synchronize grid and theme definitions without removing core plugins. */
  syncPlugins(
    element: HTMLRevoGridElement,
    plugins: GridPlugin[],
    pluginData?: PluginProviders,
  ) {
    if (!pluginData) {
      return;
    }
    this.addUserPluginsAndCreate(
      element,
      plugins,
      [...this.userPlugins.keys()].filter(
        (definition) => !this.retainedUserPlugins.has(definition),
      ),
      pluginData,
    );
  }

  /**
   * Instance created for a user plugin definition.
   * Class definitions without one of their own fall back to `instanceof`, as before,
   * so core plugins and subclass instances keep deduplicating them.
   */
  private findUserPlugin(
    definition: GridPlugin,
  ): PluginBaseComponent | undefined {
    const created = this.userPlugins.get(definition);
    if (created || isFunctionalPlugin(definition)) {
      return created;
    }
    if (typeof definition !== 'function') {
      throw new TypeError(
        'Invalid plugin: expected a class extending BasePlugin or a definePlugin() definition',
      );
    }
    return this.internalPlugins.find((p) => p instanceof definition);
  }

  getByName(name: string): PluginBaseComponent | undefined {
    return this.pluginsByName.get(name.toLowerCase());
  }

  /**
   * Get plugin by class, or by a `definePlugin` definition
   */
  getByClass<T extends PluginBaseComponent>(
    pluginClass: new (...args: any[]) => T,
  ): T | undefined;
  getByClass(
    definition: FunctionalPlugin<any>,
  ): PluginBaseComponent | undefined;
  getByClass(
    definition:
      | (new (...args: any[]) => PluginBaseComponent)
      | FunctionalPlugin<any>,
  ): PluginBaseComponent | undefined {
    if (isFunctionalPlugin(definition)) {
      return this.userPlugins.get(definition);
    }
    return this.internalPlugins.find((p) => p instanceof definition);
  }

  /**
   * Get the API returned by a function plugin's setup
   */
  getPlugin<API extends object>(
    definition: FunctionalPlugin<API>,
  ): API | undefined {
    const plugin = this.userPlugins.get(definition);
    return plugin instanceof FunctionalPluginHost
      ? (plugin.api as API)
      : undefined;
  }

  /**
   * Remove plugin
   */
  remove(plugin: PluginBaseComponent) {
    const index = this.internalPlugins.indexOf(plugin);
    if (index > -1) {
      this.internalPlugins.splice(index, 1);
      const name = plugin.name?.toLowerCase();
      if (name !== undefined && this.pluginsByName.get(name) === plugin) {
        this.pluginsByName.delete(name);
      }
      this.userPlugins.forEach((created, definition) => {
        if (created === plugin) {
          this.userPlugins.delete(definition);
          this.retainedUserPlugins.delete(definition);
        }
      });
      plugin.destroy?.();
    }
  }

  /**
   * Remove all plugins.
   * Every plugin is destroyed even if one throws; the first error is rethrown.
   */
  destroy() {
    const plugins = this.internalPlugins;
    this.internalPlugins = [];
    this.pluginsByName.clear();
    this.userPlugins.clear();
    this.retainedUserPlugins.clear();
    let failed = false;
    let firstError: unknown;
    plugins.forEach((p) => {
      try {
        p.destroy?.();
      } catch (e) {
        if (!failed) {
          failed = true;
          firstError = e;
        }
      }
    });
    if (failed) {
      throw firstError;
    }
  }
}
