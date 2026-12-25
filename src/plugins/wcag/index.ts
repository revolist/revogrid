import type {
  Cell,
  CellProps,
  DimensionRows,
  FocusAfterRenderEvent,
  PluginProviders,
} from '@type';
import { BasePlugin } from '../base.plugin';
import { ColumnCollection } from 'src/utils';
import { createStore } from '@stencil/store';
import { columnTypes } from '@store';
import {
  getHeaderRowIndices,
  type HeaderRowIndices,
} from './header-row-indices';
import { TreegridOwnership } from './treegrid-ownership';
import { DATA_COL, DATA_ROW } from '../../utils/consts';
import { getKeyboardNavigationOrigin } from '../../components/overlay/keyboard.service';

const toAriaIndex = (index: number) => `${index + 1}`;

/**
 * WCAG Plugin is responsible for enhancing the accessibility features of the RevoGrid component.
 * It ensures that the grid is fully compliant with Web Content Accessibility Guidelines (WCAG) 2.1.
 * This plugin should be the last plugin you add, as it modifies the grid's default behavior.
 *
 * The WCAG Plugin performs the following tasks:
 * - Sets the 'dir' attribute to 'ltr' for left-to-right text direction.
 * - Provides the treegrid role, accessible name, and counts for the main viewport.
 * - Exposes the 'Enter' keyboard shortcut.
 * - Adds event listeners for keyboard navigation and editing.
 *
 * By default, the plugin adds ARIA roles and properties to the grid elements, providing semantic information
 * for assistive technologies. These roles include 'grid', 'row', and 'gridcell'. The plugin also sets
 * ARIA attributes such as 'aria-rowindex', 'aria-colindex', and 'aria-selected'.
 *
 * The WCAG Plugin ensures that the grid is fully functional and usable for users with various disabilities,
 * including visual impairments, deaf-blindness, and cognitive disabilities.
 *
 * Note: The WCAG Plugin should be added as the last plugin in the list of plugins, as it modifies the grid's
 * default behavior and may conflict with other plugins if added earlier.
 */
export class WCAGPlugin extends BasePlugin {
  private static readonly active = new WeakMap<
    HTMLRevoGridElement,
    WCAGPlugin
  >();
  readonly ownership = new TreegridOwnership();
  private readonly unsubscribe: Array<() => void> = [];
  private cellFocusOrigin?: {
    cell: Cell;
    activeElement: Element;
    ownedByGrid: boolean;
    relinquished?: boolean;
  };
  private pendingCellFocus?: {
    event: CustomEvent<FocusAfterRenderEvent>;
    cell: Cell;
    activeElement: Element;
  };
  private readonly counts = createStore({
    rowPinStart: 0,
    rgRow: 0,
    rowPinEnd: 0,
    columns: 0,
    headers: { groups: {}, leaf: 0 } as HeaderRowIndices,
  });

  get headerRowIndices() {
    return this.counts.state.headers;
  }

  get treegridAttributes() {
    const { rowPinStart, rgRow, rowPinEnd, columns } = this.counts.state;
    return {
      role: 'treegrid',
      'aria-label': this.revogrid.getAttribute('aria-label') ?? undefined,
      'aria-labelledby':
        this.revogrid.getAttribute('aria-labelledby') ?? undefined,
      'aria-describedby':
        this.revogrid.getAttribute('aria-describedby') ?? undefined,
      'aria-description':
        this.revogrid.getAttribute('aria-description') ?? undefined,
      'aria-keyshortcuts': 'Enter',
      'aria-multiselectable': 'true',
      'aria-rowcount':
        this.headerRowIndices.leaf + rowPinStart + rgRow + rowPinEnd,
      'aria-colcount': columns,
      'aria-owns': this.ownership.rowGroupIds,
      tabIndex: 0,
    } as const;
  }

  constructor(revogrid: HTMLRevoGridElement, providers: PluginProviders) {
    super(revogrid, providers);
    WCAGPlugin.active.set(revogrid, this);

    const columnStores = providers.column.stores;
    this.counts.state.columns =
      columnStores.colPinStart.store.get('source').length +
      columnStores.rgCol.store.get('source').length +
      columnStores.colPinEnd.store.get('source').length;

    const updateHeaderIndices = () => {
      this.counts.state.headers = getHeaderRowIndices(columnStores);
    };
    updateHeaderIndices();
    this.addEventListener('aftercolumnsset', (event) => {
      if (this.isOwnEvent(event)) {
        updateHeaderIndices();
      }
    });
    for (const type of columnTypes) {
      this.unsubscribe.push(
        columnStores[type].store.onChange('items', updateHeaderIndices),
      );
    }

    for (const type of ['rowPinStart', 'rgRow', 'rowPinEnd'] as const) {
      this.counts.state[type] =
        providers.data.stores[type].store.get('items').length;
      this.unsubscribe.push(
        providers.data.stores[type].store.onChange('items', (items) => {
          this.counts.state[type] = items.length;
        }),
      );
    }

    /**
     * Before Columns Set Event
     */
    this.addEventListener(
      'beforecolumnsset',
      (event: CustomEvent<ColumnCollection>) => {
        if (!this.isOwnEvent(event)) {
          return;
        }
        const { detail } = event;
        const columns = [
          ...detail.columns.colPinStart,
          ...detail.columns.rgCol,
          ...detail.columns.colPinEnd,
        ];

        this.counts.state.columns = columns.length;

        columns.forEach((column, index) => {
          const { columnProperties, cellProperties } = column;

          column.columnProperties = (...args) => {
            const result = columnProperties?.(...args) || {};

            result.role = 'columnheader';
            result['aria-colindex'] = toAriaIndex(index);

            return result;
          };

          column.cellProperties = (...args) => {
            const wcagProps: CellProps = {
              ['role']: 'gridcell',
              ['aria-colindex']: toAriaIndex(index),
              ['aria-rowindex']: WCAGPlugin.active
                .get(revogrid)
                ?.getRowAriaIndex(args[0].type, args[0].rowIndex),
              ['tabindex']: -1,
            };
            const columnProps: CellProps = cellProperties?.(...args) || {};

            return {
              ...wcagProps,
              ...columnProps,
            };
          };
        });
      },
    );

    /**
     * Before Row Set Event
     */
    this.addEventListener(
      'beforerowrender',
      (
        event: CustomEvent<HTMLRevogrDataElementEventMap['beforerowrender']>,
      ) => {
        if (!this.isOwnEvent(event)) {
          return;
        }
        const { detail } = event;
        detail.node.$attrs$ = {
          ...detail.node.$attrs$,
          role: 'row',
          ['aria-rowindex']: this.getRowAriaIndex(
            detail.rowType,
            detail.item.itemIndex,
          ),
        };
      },
    );

    // A native click can focus a cell before the focus overlay renders. If the
    // application subsequently focuses a control, the older render must not
    // restore the cell (including when the same control held focus before click).
    const onFocusIn = (event: Event) => {
      if (!this.cellFocusOrigin && !this.pendingCellFocus) {
        return;
      }
      const target = this.getActiveElement() ?? event.composedPath()[0];
      if (target instanceof Element && !this.isGridCell(target)) {
        if (this.cellFocusOrigin) {
          this.cellFocusOrigin.relinquished = true;
        }
        this.pendingCellFocus = undefined;
      }
    };
    for (const scope of new Set([
      revogrid.ownerDocument,
      revogrid.getRootNode(),
    ])) {
      scope.addEventListener('focusin', onFocusIn, true);
      this.unsubscribe.push(() =>
        scope.removeEventListener('focusin', onFocusIn, true),
      );
    }

    this.addEventListener('focuscell', (event) => {
      if (!this.isOwnEvent(event)) {
        return;
      }

      // Keyboard navigation updates selection before the focus overlay renders.
      // Remember its DOM owner so render cannot take focus back from a control.
      const { originalEvent } = event.detail;
      const keyOrigin =
        originalEvent instanceof KeyboardEvent &&
        getKeyboardNavigationOrigin(originalEvent);
      const activeElement = this.getActiveElement();
      const focused = this.providers.selection.focusedStore;
      this.cellFocusOrigin = undefined;
      if (!event.defaultPrevented && focused) {
        if (keyOrigin) {
          this.cellFocusOrigin = {
            cell: focused.cell,
            activeElement: keyOrigin.element,
            ownedByGrid: keyOrigin.grid === this.revogrid,
          };
        } else if (
          activeElement &&
          (!originalEvent ||
            originalEvent instanceof MouseEvent ||
            originalEvent instanceof TouchEvent)
        ) {
          this.cellFocusOrigin = {
            cell: focused.cell,
            activeElement,
            ownedByGrid: true,
          };
        }
      }
    });

    this.addEventListener('afterfocus', (event) => {
      if (!this.isOwnEvent(event)) {
        return;
      }
      this.pendingCellFocus = undefined;
      const origin = this.cellFocusOrigin;
      this.cellFocusOrigin = undefined;
      if (event.defaultPrevented) {
        return;
      }

      const { detail } = event;
      const selection = this.providers.selection;
      const focused = selection.focusedStore;
      const ownedOrigin = origin?.cell === focused?.cell ? origin : undefined;
      const active = this.getActiveElement();
      // A preceding queued move may already have focused another data cell.
      const activeGridCell = active && this.isGridCell(active);
      if (
        ownedOrigin &&
        (ownedOrigin.relinquished ||
          !ownedOrigin.ownedByGrid ||
          (!activeGridCell &&
            !this.canRestoreCellFocus(ownedOrigin.activeElement)))
      ) {
        return;
      }

      // The visible focus layer and data pane are siblings in one viewport.
      // A nested grid can have the same row/column types, so don't search the
      // entire grid tree for a pane with those types.
      const overlay =
        event.target instanceof Element && event.target.parentElement;
      const pane =
        overlay &&
        Array.from(overlay.children).find((child) =>
          this.isFocusPane(child, detail),
        );
      const target = pane && this.findFocusTarget(pane, detail);
      if (target) {
        target.focus();
        return;
      }

      if (
        focused?.cell.x === detail.colIndex &&
        focused.cell.y === detail.rowIndex &&
        selection.storesXToType[focused.position.x] === detail.colType &&
        selection.storesYToType[focused.position.y] === detail.rowType
      ) {
        // The focus overlay can scroll before the destination data pane renders.
        const activeElement = activeGridCell
          ? active
          : ownedOrigin?.activeElement;
        if (activeElement) {
          this.pendingCellFocus = { event, cell: focused.cell, activeElement };
        }
      }
    });

    this.addEventListener('afterrender', (event) => {
      const pending = this.pendingCellFocus;
      const pane = event.target;
      if (
        !pending ||
        !this.isFocusPane(pane, pending.event.detail) ||
        !this.isOwnEvent(event)
      ) {
        return;
      }

      const focused = this.providers.selection.focusedStore;
      if (
        pending.event.defaultPrevented ||
        !focused ||
        focused.cell !== pending.cell ||
        focused.entity.store.get('edit') ||
        !this.canRestoreCellFocus(pending.activeElement)
      ) {
        this.pendingCellFocus = undefined;
        return;
      }

      const target = this.findFocusTarget(pane, pending.event.detail);
      if (target) {
        this.pendingCellFocus = undefined;
        // The overlay already positioned the viewport; don't scroll the page.
        target.focus({ preventScroll: true });
      }
    });
  }

  private isOwnEvent(event: Event): boolean {
    const origin = event
      .composedPath()
      .find(
        (target) =>
          target === this.revogrid ||
          (target instanceof Element && target.localName === 'revo-grid'),
      );
    return origin === this.revogrid;
  }

  private getRowAriaIndex(type: DimensionRows, index: number): string {
    const rowIndex = this.headerRowIndices.leaf + index;
    if (type === 'rowPinStart') {
      return toAriaIndex(rowIndex);
    }
    const pinnedTopCount = this.counts.state.rowPinStart;
    if (type === 'rowPinEnd') {
      const mainCount = this.counts.state.rgRow;
      return toAriaIndex(pinnedTopCount + mainCount + rowIndex);
    }
    return toAriaIndex(pinnedTopCount + rowIndex);
  }

  private isFocusPane(
    pane: EventTarget | null,
    { rowType, colType }: FocusAfterRenderEvent,
  ): pane is HTMLRevogrDataElement {
    if (!(pane instanceof HTMLElement) || pane.localName !== 'revogr-data') {
      return false;
    }
    const data = pane as HTMLRevogrDataElement;
    return data.type === rowType && data.colType === colType;
  }

  private findFocusTarget(
    pane: Element,
    { rowIndex, colIndex }: FocusAfterRenderEvent,
  ) {
    const target = pane.querySelector(
      `[data-rgrow="${rowIndex}"][data-rgcol="${colIndex}"]`,
    );
    return target instanceof HTMLElement &&
      target.closest('revo-grid') === this.revogrid
      ? target
      : null;
  }

  private isGridCell(element: Element): boolean {
    return (
      element.matches(`[${DATA_ROW}][${DATA_COL}]`) &&
      element.closest('revo-grid') === this.revogrid
    );
  }

  private canRestoreCellFocus(previous: Element) {
    const document = this.revogrid.ownerDocument;
    return (
      this.getActiveElement() === previous ||
      // Virtualization may detach the previous cell while focus is in transit.
      (!previous.isConnected && document.activeElement === document.body)
    );
  }

  private getActiveElement() {
    const root = this.revogrid.getRootNode();
    return root instanceof ShadowRoot
      ? root.activeElement ?? this.revogrid.ownerDocument.activeElement
      : this.revogrid.ownerDocument.activeElement;
  }

  destroy() {
    this.cellFocusOrigin = undefined;
    this.pendingCellFocus = undefined;
    WCAGPlugin.active.delete(this.revogrid);
    this.ownership.destroy();
    this.unsubscribe.forEach((unsubscribe) => unsubscribe());
    this.unsubscribe.length = 0;
    this.counts.dispose();
    super.destroy();
  }
}
