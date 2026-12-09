# Changelog

## Unreleased

### Features

- **plugins:** plugins can now be written as plain functions with `definePlugin(setup, { name? })`, as well as classes extending `BasePlugin`. Function and class plugins can be mixed in the `plugins` property. The setup receives a `PluginContext` (`revogrid`, `providers`, `watch`, `addEventListener`, `removeEventListener`, `emit`, `onDestroy`), and whatever it returns is the plugin's API, available through `grid.getPlugin(definition)` and `providers.plugins.getPlugin(definition)`. New exports: `definePlugin`, `PluginContext`, `PluginSetup`, `FunctionalPlugin`, `PLUGIN_SETUP`. See the [Function plugins](https://rv-grid.com/guide/plugin/#function-plugins) guide.
- **plugins:** `GridPlugin` is now `typeof BasePlugin | FunctionalPlugin<any>`, and `getPlugin()` / `PluginServiceBase.getByClass()` accept function plugin definitions.

### Bug Fixes

- **plugins:** `BasePlugin.watch` no longer leaks after a plugin is destroyed. Each watched property now has one shared descriptor with a list of callbacks: `destroy()` removes only that plugin's callbacks, and the original descriptor is restored once nobody watches the property. Several plugins watching the same property all fire; the value is not set if any callback returns `false`.
- **plugins:** user plugins are now tracked by the definition that created them, so removing a definition from `plugins` destroys exactly the instance it created. `PluginService.remove()` and `destroy()` drop the plugin from the collection before calling its `destroy()`, and `destroy()` still destroys every plugin when one throws.
