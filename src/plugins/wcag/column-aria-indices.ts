import { columnTypes } from '@store';
import type { DimensionCols } from '@type';
import type { ColumnDataSources } from '../../services/column.data.provider';

type PaneColumns = {
  offset: number;
  visibleCount: number;
  /** Logical positions are contiguous unless a column is hidden. */
  positions?: number[];
};

export type ColumnAriaLayout = {
  count: number;
  panes: Partial<Record<DimensionCols, PaneColumns>>;
};

/**
 * Map visible virtual positions to logical ARIA columns. The full proxy order
 * retains slots for hidden columns; actual visible order may differ after drag.
 * Indices belong to positions, not column definitions or rendered DOM nodes.
 */
export function getColumnAriaLayout(
  stores: ColumnDataSources,
): ColumnAriaLayout {
  let count = 0;
  const panes: ColumnAriaLayout['panes'] = {};
  for (const type of columnTypes) {
    const store = stores[type].store;
    const length = store.get('source').length;
    const items = store.get('items');
    const pane = (panes[type] = {
      offset: count,
      visibleCount: items.length,
    } as PaneColumns);
    // Virtualization alone does not require building a per-column map.
    if (items.length && items.length < length) {
      const visible = new Set(items);
      // Source and proxy order can be updated separately during replacement.
      // The next store update will replace this temporary snapshot.
      const order = store.get('proxyItems');
      const fullOrder =
        order.length === length ? order : Array.from({ length }, (_, i) => i);
      pane.positions = [];
      for (let position = 0; position < fullOrder.length; position++) {
        if (visible.has(fullOrder[position])) {
          pane.positions.push(count + position + 1);
        }
      }
    }
    count += length;
  }
  return { count, panes };
}

export function getColumnAriaIndex(
  layout: ColumnAriaLayout,
  type: DimensionCols,
  index: number,
): string | undefined {
  const pane = layout.panes[type];
  if (!pane || index < 0 || index >= pane.visibleCount) return undefined;
  const position = pane.positions
    ? pane.positions[index]
    : pane.offset + index + 1;
  return position === undefined ? undefined : String(position);
}
