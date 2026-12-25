import debounce from 'lodash/debounce';

import { BasePlugin } from '../base.plugin';
import type {
  CellCompareFunc,
  ColumnProp,
  DataType,
  Order,
  ColumnRegular,
  DimensionRows,
  PluginProviders,
} from '@type';
import type {
  AfterSortingApplyEvent,
  SortingColumnMap,
  SortingColumnOrder,
  SortingConfig,
  SortingOrder,
  SortingOrderFunction,
} from './sorting.types';
import { getColumnByProp } from '../../utils/column.utils';
import { columnTypes, rowTypes } from '@store';
import { isGrouping } from '../groupingRow/grouping.service';
import { gatherGroupedRowIndexes } from '../groupingRow/grouping.sorting.service';
import {
  getComparer,
  getNextOrder,
  getSortingIndex,
  hasActiveSorting,
  sortIndexByItems,
} from './sorting.func';

export * from './sorting.types';
export * from './sorting.func';
export * from './sorting.sign';

type SortingState = {
  sorting: SortingOrder;
  sortingFunc: SortingOrderFunction;
  sortingColumns: SortingColumnMap;
  sortingOrder: SortingColumnOrder;
};

function getSortableRowIndexes(indexes: number[], source: DataType[]) {
  return indexes.filter((index) => !isGrouping(source[index]));
}

/**
 * Lifecycle
 * 1. @event `beforesorting` - Triggered when sorting just starts. Nothing has happened yet. This can be triggered from a column or from the source. If the type is from rows, the column will be undefined.
 * 2. @event `beforesourcesortingapply` - Triggered before the sorting data is applied to the data source. You can prevent this event, and the data will not be sorted.
 * 3. @event `beforesortingapply` - Triggered before the sorting data is applied to the data source. You can prevent this event, and the data will not be sorted. This event is only called from a column sorting click.
 * 4. @event `aftersortingapply` - Triggered after sorting has been applied and completed. The event detail includes the final sorting state and sorting column metadata when available.
 *
 * Note: If you prevent an event, it will not proceed to the subsequent steps.
 */

export class SortingPlugin extends BasePlugin {
  /**
   * Current sorting order per column property.
   */
  sorting?: SortingOrder;

  /**
   * Comparator functions indexed by column property.
   *
   * Multiple columns can be sorted at the same time.
   */
  sortingFunc?: SortingOrderFunction;

  /**
   * Column metadata for the current sorting state.
   *
   * Used internally to optimize default sorting without changing comparator
   * functions or their public API contract.
   */
  private sortingColumns?: SortingColumnMap;

  /**
   * Active sorting priority in click/config insertion order.
   *
   * Required for numeric column props because object key iteration does not
   * preserve insertion order for integer-like keys.
   */
  private sortingOrder?: SortingColumnOrder;

  private config?: SortingConfig;
  private lastSortingProp?: SortingConfig;
  private detachedSources?: Map<DimensionRows, DataType[]>;

  /**
   * Delayed sorting promise registered in the grid render job queue.
   */
  sortingPromise: (() => void) | null = null;

  /**
   * Debounced sorting entry point.
   *
   * Sorting can be requested by column changes, source changes, and header
   * clicks in quick succession, so the actual sort is delayed and coalesced.
   */
  postponeSort = debounce(
    (
      order?: SortingOrder,
      comparison?: SortingOrderFunction,
      sortingColumns?: SortingColumnMap,
      sortingOrder?: SortingColumnOrder,
      ignoreViewportUpdate?: boolean,
    ) =>
      this.runSorting(
        order,
        comparison,
        sortingColumns,
        sortingOrder,
        ignoreViewportUpdate,
      ),
    50,
  );

  constructor(
    public revogrid: HTMLRevoGridElement,
    providers: PluginProviders,
    config?: SortingConfig,
  ) {
    super(revogrid, providers);

    this.config = config;
    this.lastSortingProp = this.revogrid.sorting;
    this.applySortingConfig(config);
    this.subscribe();
  }

  /**
   * Reattach listeners after a DOM move without replaying the initial config:
   * the plugin owns the live sort state and the row stores retain their order.
   */
  reconnect() {
    this.subscribe();
    if (this.lastSortingProp !== this.revogrid.sorting) {
      this.lastSortingProp = this.revogrid.sorting;
      this.config = this.lastSortingProp;
      this.applySortingConfig(this.config);
      this.startSorting(
        this.sorting,
        this.sortingFunc,
        this.sortingColumns,
        this.sortingOrder,
      );
    } else {
      for (const [type, source] of this.detachedSources ?? []) {
        if (source !== this.providers.data.stores[type].store.get('source')) {
          this.requestSourceSorting(type);
        }
      }
    }
    this.detachedSources = undefined;
  }

  destroy() {
    this.detachedSources = new Map(
      rowTypes.map((type) => [
        type,
        this.providers.data.stores[type].store.get('source'),
      ]),
    );
    super.destroy();
  }

  private subscribe() {
    if (this.subscriptions.sortingconfigchanged) {
      return;
    }
    this.addEventListener('sortingconfigchanged', ({ detail }) => {
      this.lastSortingProp = this.revogrid.sorting;
      this.config = detail;
      this.applySortingConfig(detail);
      this.startSorting(
        this.sorting,
        this.sortingFunc,
        this.sortingColumns,
        this.sortingOrder,
      );
    });

    this.addEventListener('beforeheaderrender', ({ detail }) => {
      const { data: column } = detail;
      if (column?.sortable) {
        detail.data = {
          ...column,
          order: this.sorting?.[column.prop],
          sortIndex: getSortingIndex(
            this.sorting,
            column.prop,
            this.sortingOrder,
          ),
        };
      }
    });

    this.addEventListener('beforeanysource', ({ detail: { type } }) => {
      this.requestSourceSorting(type);
    });
    this.addEventListener('aftercolumnsset', ({ detail: { order } }) => {
      // if config provided - do nothing, read from config
      if (this.config) {
        return;
      }

      const columns = this.providers.column.getColumns();
      const sortingFunc: SortingOrderFunction = {};
      const sortingColumns: SortingColumnMap = {};
      const sortingOrder: SortingColumnOrder = [];
      const sorting: SortingOrder = {};

      for (let prop in order) {
        if (order[prop]) {
          const column = getColumnByProp(columns, prop);
          const cmp = getComparer(column, order[prop]);
          sorting[prop] = order[prop];
          sortingFunc[prop] = cmp;
          sortingColumns[prop] = column;
          sortingOrder.push(prop);
        }
      }

      // set sorting
      this.sorting = hasActiveSorting(sorting) ? sorting : undefined;
      this.sortingFunc = this.sorting ? sortingFunc : undefined;
      this.sortingColumns = this.sorting ? sortingColumns : undefined;
      this.sortingOrder = this.sorting ? sortingOrder : undefined;
    });
    this.addEventListener('beforeheaderclick', (e) => {
      if (e.defaultPrevented) {
        return;
      }

      if (!e.detail?.column?.sortable) {
        return;
      }

      this.headerclick(e.detail.column, e.detail?.originalEvent?.shiftKey);
    });
  }

  private requestSourceSorting(type: DimensionRows) {
    if (!hasActiveSorting(this.sorting) || !this.sortingFunc) {
      return;
    }
    const event = this.emit('beforesourcesortingapply', {
      type,
      sorting: this.sorting,
    });
    if (!event.defaultPrevented) {
      this.startSorting(
        this.sorting,
        this.sortingFunc,
        this.sortingColumns,
        this.sortingOrder,
      );
    }
  }

  /**
   * Creates mutable sorting maps from current state when additive sorting is requested.
   */
  private createSortingState(additive?: boolean): SortingState {
    return {
      sorting: additive ? { ...this.sorting } : {},
      sortingFunc: additive ? { ...this.sortingFunc } : {},
      sortingColumns: additive ? { ...this.sortingColumns } : {},
      sortingOrder: additive ? [...(this.sortingOrder ?? [])] : [],
    };
  }

  /**
   * Stores normalized sorting state, clearing inactive empty maps.
   */
  private setSortingState({
    sorting,
    sortingFunc,
    sortingColumns,
    sortingOrder,
  }: SortingState) {
    this.sorting = hasActiveSorting(sorting) ? sorting : undefined;
    this.sortingFunc = this.sorting ? sortingFunc : undefined;
    this.sortingColumns = this.sorting ? sortingColumns : undefined;
    this.sortingOrder = this.sorting ? sortingOrder : undefined;
  }

  /**
   * Adds or replaces a column in a sorting state.
   */
  private setColumnSorting(
    state: SortingState,
    prop: ColumnProp,
    order: Order,
    cmp: CellCompareFunc | undefined,
    column: ColumnRegular | Partial<ColumnRegular> | undefined,
  ) {
    state.sorting[prop] = order;
    state.sortingFunc[prop] = cmp;
    state.sortingColumns[prop] = column;
    if (
      !state.sortingOrder.some(
        (sortingProp) => String(sortingProp) === String(prop),
      )
    ) {
      state.sortingOrder.push(prop);
    }
  }

  /**
   * Removes a column from a sorting state.
   */
  private clearColumnSorting(state: SortingState, prop: ColumnProp) {
    delete state.sorting[prop];
    delete state.sortingFunc[prop];
    delete state.sortingColumns[prop];
    const index = state.sortingOrder.findIndex(
      (sortingProp) => String(sortingProp) === String(prop),
    );
    if (index >= 0) {
      state.sortingOrder.splice(index, 1);
    }
  }

  /**
   * Normalizes external sorting configuration into internal order,
   * comparator, and column metadata maps.
   */
  private applySortingConfig(cfg?: SortingConfig) {
    if (!cfg) {
      return;
    }
    const state = this.createSortingState(cfg.additive);
    cfg.columns?.forEach((col) => {
      if (col.order) {
        this.setColumnSorting(
          state,
          col.prop,
          col.order,
          getComparer(col, col.order),
          col,
        );
        return;
      }
      this.clearColumnSorting(state, col.prop);
    });

    this.setSortingState(state);
  }

  private resetSortingForStore(type: DimensionRows) {
    const storeService = this.providers.data.stores[type];
    // row data
    const source = storeService.store.get('source');
    const proxyItems = Array.from(
      { length: source.length },
      (_, index) => index,
    );
    storeService.setData({ proxyItems });
    this.providers.dimension.setViewPortCoordinate({ type, force: true });
  }

  private applySortingForStore(
    type: DimensionRows,
    sorting: SortingOrder | undefined,
    sortingFunc: SortingOrderFunction | undefined,
    sortingColumns: SortingColumnMap | undefined,
    sortingOrder: SortingColumnOrder | undefined,
    ignoreViewportUpdate: boolean,
  ) {
    const storeService = this.providers.data.stores[type];
    // row data
    const source = storeService.store.get('source');
    // row indexes
    const proxyItems = storeService.store.get('proxyItems');
    const sortItems = getSortableRowIndexes(proxyItems, source);

    const sortedItems = sortIndexByItems(
      [...sortItems],
      source,
      sortingFunc,
      sorting,
      sortingColumns,
      sortingOrder,
    );
    const hasGroupingRows = sortedItems.length !== proxyItems.length;
    const newItemsOrder = hasGroupingRows
      ? gatherGroupedRowIndexes(source, sortedItems) ?? proxyItems
      : sortedItems;

    storeService.setData({
      proxyItems: newItemsOrder,
    });
    if (!ignoreViewportUpdate) {
      this.providers.dimension.setViewPortCoordinate({ type, force: true });
    }
  }

  /**
   * Schedules sorting before the next render.
   *
   * @param order - Active sorting order by column property.
   * @param sortingFunc - Comparator functions by column property.
   * @param sortingColumns - Column metadata by property.
   * @param sortingOrder - Active sorting priority in click/config insertion order.
   * @param ignoreViewportUpdate - Skips dimension position recalculation when true.
   */
  startSorting(
    order?: SortingOrder,
    sortingFunc?: SortingOrderFunction,
    ignoreViewportUpdate?: boolean,
  ): void;
  startSorting(
    order?: SortingOrder,
    sortingFunc?: SortingOrderFunction,
    sortingColumns?: SortingColumnMap,
    sortingOrder?: SortingColumnOrder,
    ignoreViewportUpdate?: boolean,
  ): void;
  startSorting(
    order?: SortingOrder,
    sortingFunc?: SortingOrderFunction,
    sortingColumns?: SortingColumnMap | boolean,
    sortingOrder?: SortingColumnOrder,
    ignoreViewportUpdate?: boolean,
  ) {
    if (!this.sortingPromise) {
      // add job before render
      this.revogrid.jobsBeforeRender.push(
        new Promise<void>((resolve) => {
          this.sortingPromise = resolve;
        }),
      );
    }
    if (typeof sortingColumns === 'boolean') {
      this.postponeSort(
        order,
        sortingFunc,
        undefined,
        undefined,
        sortingColumns,
      );
      return;
    }
    this.postponeSort(
      order,
      sortingFunc,
      sortingColumns,
      sortingOrder,
      ignoreViewportUpdate,
    );
  }

  /**
   * Schedules the current active sort again after another plugin rebuilds row
   * proxy indexes while keeping the physical source unchanged.
   */
  reapplySorting() {
    if (!hasActiveSorting(this.sorting) || !this.sortingFunc) {
      return;
    }
    this.startSorting(
      this.sorting,
      this.sortingFunc,
      this.sortingColumns,
      this.sortingOrder,
    );
  }

  /**
   * Applies sorting requested by a sortable header click.
   *
   * @param column - Column that initiated sorting.
   * @param additive - If true, add/remove this column from the current multi-sort state.
   */
  headerclick(column: ColumnRegular, additive: boolean) {
    const columnProp = column.prop;
    let order: Order = getNextOrder(this.sorting?.[columnProp]);
    const beforeEvent = this.emit('beforesorting', { column, order, additive });
    if (beforeEvent.defaultPrevented) {
      return;
    }
    order = beforeEvent.detail.order;

    // apply sort data
    const beforeApplyEvent = this.emit('beforesortingapply', {
      column: beforeEvent.detail.column,
      order,
      additive,
    });
    if (beforeApplyEvent.defaultPrevented) {
      return;
    }
    const cmp = getComparer(
      beforeApplyEvent.detail.column,
      beforeApplyEvent.detail.order,
    );
    this.applyHeaderSorting(
      beforeApplyEvent.detail.column,
      beforeApplyEvent.detail.additive,
      order,
      cmp,
    );

    this.startSorting(
      this.sorting,
      this.sortingFunc,
      this.sortingColumns,
      this.sortingOrder,
    );
  }

  /**
   * Applies sorting state produced by a header click.
   */
  private applyHeaderSorting(
    column: ColumnRegular,
    additive: boolean,
    order: Order,
    cmp: CellCompareFunc | undefined,
  ) {
    if (!additive) {
      this.setSortingState(
        order
          ? {
              sorting: { [column.prop]: order },
              sortingFunc: { [column.prop]: cmp },
              sortingColumns: { [column.prop]: column },
              sortingOrder: [column.prop],
            }
          : this.createSortingState(),
      );
      return;
    }

    const state = this.createSortingState(true);
    if (order) {
      this.setColumnSorting(state, column.prop, order, cmp, column);
    } else {
      this.clearColumnSorting(state, column.prop);
    }
    this.setSortingState(state);
  }

  /**
   * Runs a scheduled sort and resolves the render-blocking sorting promise.
   *
   * @param order - Active sorting order by column property.
   * @param comparison - Comparator functions by column property.
   * @param sortingColumns - Column metadata by property.
   * @param sortingOrder - Active sorting priority in click/config insertion order.
   * @param ignoreViewportUpdate - Skips dimension position recalculation when true.
   */
  runSorting(
    order?: SortingOrder,
    comparison?: SortingOrderFunction,
    ignoreViewportUpdate?: boolean,
  ): void;
  runSorting(
    order?: SortingOrder,
    comparison?: SortingOrderFunction,
    sortingColumns?: SortingColumnMap,
    sortingOrder?: SortingColumnOrder,
    ignoreViewportUpdate?: boolean,
  ): void;
  runSorting(
    order?: SortingOrder,
    comparison?: SortingOrderFunction,
    sortingColumns?: SortingColumnMap | boolean,
    sortingOrder?: SortingColumnOrder,
    ignoreViewportUpdate?: boolean,
  ) {
    if (typeof sortingColumns === 'boolean') {
      this.sort(
        order,
        comparison,
        undefined,
        undefined,
        undefined,
        sortingColumns,
      );
      this.sortingPromise?.();
      this.sortingPromise = null;
      return;
    }
    this.sort(
      order,
      comparison,
      sortingColumns,
      sortingOrder,
      undefined,
      ignoreViewportUpdate,
    );
    this.sortingPromise?.();
    this.sortingPromise = null;
  }

  /**
   * Sorts row proxy indexes by sorting functions.
   *
   * @requires proxyItems applied to row store
   * @requires source applied to row store
   *
   * @param sorting - per column sorting
   * @param sortingFunc - Comparator functions by column property.
   * @param sortingColumns - Column metadata by property.
   * @param sortingOrder - Active sorting priority in click/config insertion order.
   * @param types - Row stores to sort.
   * @param ignoreViewportUpdate - Skips dimension position recalculation when true.
   */
  sort(
    sorting?: SortingOrder,
    sortingFunc?: SortingOrderFunction,
    types?: DimensionRows[],
    ignoreViewportUpdate?: boolean,
  ): void;
  sort(
    sorting?: SortingOrder,
    sortingFunc?: SortingOrderFunction,
    sortingColumns?: SortingColumnMap,
    sortingOrder?: SortingColumnOrder,
    types?: DimensionRows[],
    ignoreViewportUpdate?: boolean,
  ): void;
  sort(
    sorting?: SortingOrder,
    sortingFunc?: SortingOrderFunction,
    sortingColumns?: SortingColumnMap | DimensionRows[],
    sortingOrder?: SortingColumnOrder | boolean,
    types: DimensionRows[] = rowTypes,
    ignoreViewportUpdate = false,
  ) {
    let activeSortingColumns: SortingColumnMap | undefined;
    let activeSortingOrder: SortingColumnOrder | undefined;
    let activeTypes = types;
    let activeIgnoreViewportUpdate = ignoreViewportUpdate;

    if (Array.isArray(sortingColumns)) {
      activeTypes = sortingColumns;
      activeIgnoreViewportUpdate =
        typeof sortingOrder === 'boolean' ? sortingOrder : false;
    } else {
      activeSortingColumns = sortingColumns;
      activeSortingOrder = Array.isArray(sortingOrder)
        ? sortingOrder
        : undefined;
    }

    // if no sorting - reset
    if (!Object.keys(sorting || {}).length) {
      for (let type of activeTypes) {
        this.resetSortingForStore(type);
      }
    } else {
      for (let type of activeTypes) {
        this.applySortingForStore(
          type,
          sorting,
          sortingFunc,
          activeSortingColumns,
          activeSortingOrder,
          activeIgnoreViewportUpdate,
        );
      }
    }
    // refresh columns to redraw column headers and show correct icon
    columnTypes.forEach((type) => {
      this.providers.column.dataSources[type].refresh();
    });
    const afterSortingDetail: AfterSortingApplyEvent = {
      sorting: hasActiveSorting(sorting) ? sorting : undefined,
      sortingColumns: activeSortingColumns,
      sortingOrder: activeSortingOrder,
      types: activeTypes,
    };
    this.emit('aftersortingapply', afterSortingDetail);
  }
}
