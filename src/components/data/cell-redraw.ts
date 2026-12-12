import type { VNode } from '@stencil/core';

/**
 * Key of the cell content renderer, used by `revogr-data.updateCell`.
 * Set on the cell vnode object itself, not in its attributes, so Stencil
 * never writes it to the DOM (a `redraw` attribute was written as an HTML
 * attribute on every cell on every render).
 * Not exported from the package entry point.
 */
export const CELL_REDRAW = Symbol('cellRedraw');

export type CellVNode = VNode & { [CELL_REDRAW]?: () => VNode[] };
