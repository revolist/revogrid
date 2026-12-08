# Plugin lookup

`getPlugin` returns an active plugin matching a constructor or its stable, case-insensitive name. It returns `undefined` when the plugin is not active. Constructor lookup preserves the plugin type and also matches subclasses:

```ts
import { ExportFilePlugin } from '@revolist/revogrid';

const exporter = await grid.getPlugin(ExportFilePlugin);
await exporter?.exportFile();

// A custom plugin can opt into lookup by assigning a unique name.
const custom = await grid.getPlugin('myplugin');
```

Core plugins do not currently define lookup names; use their constructors. Custom plugins can expose a stable `readonly name: string` instance property. Names must be unique ignoring case. Registration throws if a name is already in use. A subclass inherits its parent’s name and must override it when both are active.
