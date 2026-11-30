# Programmatic grid APIs

## Find an active plugin

`getPlugin` returns an active plugin matching a constructor or its stable, case-insensitive name. It returns `undefined` when the plugin is not active. Constructor lookup preserves the plugin type and also matches subclasses:

```ts
import { ExportFilePlugin } from '@revolist/revogrid';

const exporter = await grid.getPlugin(ExportFilePlugin);
await exporter?.exportFile();

// A custom plugin can opt into lookup by assigning a unique name.
const custom = await grid.getPlugin('myplugin');
```

Core plugins do not currently define lookup names; use their constructors. Custom plugins can expose a stable `readonly name: string` instance property. Names must be unique ignoring case. Registration throws if a name is already in use. A subclass inherits its parent’s name and must override it when both are active.

## Update sparse cells

```ts
await grid.setDataAtCells([
  { row: 0, col: 0, val: 'Updated' },
  { row: 2, col: 0, rowType: 'rowPinStart', colType: 'colPinStart', val: 42 },
]);
```

Indexes are virtual, relative to each row and column region. The default region is `rgRow` / `rgCol`. Invalid rows or columns are ignored. When a cell appears more than once, its last value wins. The grid writes the batch to its row stores before rendering the viewports that contain affected cells. Offscreen writes appear when those cells scroll into view. Like `setDataAt`, this update bypasses editing events, validation, sorting, filtering, and a full source or cache rebuild.
