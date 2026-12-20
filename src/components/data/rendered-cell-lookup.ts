import type { Cell } from '@type';

/** The data pane supplies the element for a virtual coordinate. */
export interface RenderedCellLookup {
  getCell?: (cell: Cell) => HTMLElement | undefined;
}
