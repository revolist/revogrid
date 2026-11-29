# Programmatic grid APIs

## Find an active plugin

`getPlugin` returns an active plugin matching a constructor or its stable, case-insensitive name. It returns `undefined` when the plugin is not active. Constructor lookup preserves the plugin type and also matches subclasses:

```ts
import { ExportFilePlugin } from '@revolist/revogrid';

const exporter = await grid.getPlugin(ExportFilePlugin);
await exporter?.exportFile();

const sorting = await grid.getPlugin('SortingPlugin');
```

Core names are their class names: `SortingPlugin`, `FilterPlugin`, `ExportFilePlugin`, `GroupingRowPlugin`, `RowResizePlugin`, `ColumnMovePlugin`, `AutoSizeColumnPlugin`, `StretchColumn`, `RTLPlugin`, `WCAGPlugin`, and `AutoAddRowsPlugin`. Only active plugins can be found. Custom plugins can expose a stable `readonly name: string` instance property; names must be unique ignoring case. Registration throws if a name is already in use. Subclasses inherit their parent’s name and must override it when both are active.

## Update sparse cells

```ts
await grid.setDataAtCells([
  { row: 0, col: 0, val: 'Updated' },
  { row: 2, col: 0, rowType: 'rowPinStart', colType: 'colPinStart', val: 42 },
]);
```

Indexes are virtual, relative to each row and column region. The default region is `rgRow` / `rgCol`. Invalid rows or columns are ignored; when a cell appears more than once its last value wins. Values are written before visible cells are redrawn, and offscreen values are retained. Like `setDataAt`, this is a targeted update: it does not emit editing events or run validation, sorting, filtering, or a full source/cache rebuild. If those operations are needed, use the appropriate grid or plugin APIs explicitly.
