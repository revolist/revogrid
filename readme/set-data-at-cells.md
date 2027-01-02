# Update sparse cells

```ts
await grid.setDataAtCells([
  { row: 0, col: 0, val: 'Updated' },
  { row: 2, col: 0, rowType: 'rowPinStart', colType: 'colPinStart', val: 42 },
]);
```

Indexes are virtual, relative to each row and column region. The default region is `rgRow` / `rgCol`. Invalid rows or columns are ignored. When a cell appears more than once, its last value wins. The grid writes the batch to its row stores before rendering the viewports that contain affected cells. Offscreen writes appear when those cells scroll into view. Like `setDataAt`, this update bypasses editing events, validation, sorting, filtering, and a full source or cache rebuild.
