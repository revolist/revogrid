import type { Cell, SelectionStoreState } from '@type';
import type { Observable } from '../../utils';

type PaneSelection = Observable<SelectionStoreState>;
type CellLookup = (cell: Cell) => HTMLElement | undefined;

// Each pinned or main pane has its own selection store and rendered rows.
const paneLookups = new WeakMap<PaneSelection, CellLookup>();

export function registerRenderedCellLookup(
  selection: PaneSelection,
  lookup: CellLookup,
) {
  paneLookups.set(selection, lookup);
  return () => {
    if (paneLookups.get(selection) === lookup) {
      paneLookups.delete(selection);
    }
  };
}

export function getRenderedCell(selection: PaneSelection, cell: Cell) {
  return paneLookups.get(selection)?.(cell);
}
