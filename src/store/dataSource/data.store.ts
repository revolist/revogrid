import findIndex from 'lodash/findIndex';
import range from 'lodash/range';
import { createStore } from '@stencil/store';

import { getVisibleItems, Trimmed, trimmedPlugin } from './trimmed.plugin';
import { setStore, Observable } from '../../utils';
import { proxyPlugin } from './data.proxy';
import { pendingItemsPlugin } from './data.pending.plugin';
import { resolvePhysicalItem } from './physical-row-resolver';
import type {
  GroupCellTemplateFunc,
  GroupLabelTemplateFunc,
} from '../../plugins/groupingRow/grouping.row.types';
import type {
  DimensionRows,
  DimensionCols,
  ColumnProperties,
  ColumnGrouping,
  ColumnRegular,
  DataType,
  DataSourceState,
  ColumnProp,
} from '@type';

export interface Group extends ColumnProperties {
  name: string;
  children: (ColumnGrouping | ColumnRegular)[];
  // physical indexes to start from
  indexes: number[];
}
export type Groups = Record<number, Group[]>;
export type GDataType = DataType | ColumnRegular;
export type GDimension = DimensionRows | DimensionCols;
type ProxyOrderChange = 'reorder' | 'projection' | 'reindex' | 'source';
export type DSourceState<
  T1 extends GDataType,
  T2 extends GDimension,
> = DataSourceState<T1, T2> & {
  /** Synthetic group models keyed by negative, projection-local row IDs. */
  syntheticRows?: Map<number, T1>;
  /** Unsorted grouped order; absent when the store has no local row projection. */
  groupingOrder?: number[];
  groupingCustomRenderer?: GroupLabelTemplateFunc | null;
  groupingCellRenderer?: GroupCellTemplateFunc | null;
};

/**
 * Data store
 * Manage the state of a data source and provide methods for updating, adding, and refreshing the data.
 */
export class DataStore<T extends GDataType, ST extends GDimension> {
  private readonly dataStore: Observable<DSourceState<T, ST>>;
  private proxyOrderChange?: ProxyOrderChange;
  /**
   * The source, proxy order, and trims may continue changing,
   * but visible items must remain empty until the operation finishes.
   */
  private itemsPending = false;
  get store(): Observable<DSourceState<T, ST>> {
    return this.dataStore;
  }
  constructor(type: ST, storeData?: DSourceState<T, ST>) {
    const store = (this.dataStore = createStore<DSourceState<T, ST>>({
      items: [],
      proxyItems: [],
      source: [],
      groupingDepth: 0,
      syntheticRows: undefined,
      groupingOrder: undefined,
      groups: {},
      type,
      trimmed: {},
      groupingCustomRenderer: undefined,
      groupingCellRenderer: undefined,
      ...storeData,
    }));
    store.use(proxyPlugin(store));
    store.use(trimmedPlugin(store));
    store.use(pendingItemsPlugin(store, () => this.itemsPending));
  }

  onProxyOrderChange(
    callback: (order: number[], change: ProxyOrderChange) => void,
  ) {
    let previousSource = this.store.get('source');
    let sourceOrderChanged = false;
    const unsubscribeSource = this.store.onChange('source', (source) => {
      // Refresh can publish a new array without changing any physical indexes.
      if (!sourceOrderChanged && this.proxyOrderChange !== 'source') {
        sourceOrderChanged =
          source.length !== previousSource.length ||
          source.some((row, index) => row !== previousSource[index]);
      }
      previousSource = source;
    });
    const unsubscribeProxy = this.store.onChange('proxyItems', (order) => {
      // Direct source and proxy writes can renumber an existing row layout.
      const change =
        this.proxyOrderChange ?? (sourceOrderChanged ? 'reindex' : 'reorder');
      sourceOrderChanged = false;
      callback(order, change);
    });
    return () => {
      unsubscribeSource();
      unsubscribeProxy();
    };
  }

  private writeData(
    data: Partial<DSourceState<T, ST>>,
    change: ProxyOrderChange,
  ) {
    const previousChange = this.proxyOrderChange;
    this.proxyOrderChange = change;
    try {
      setStore(this.store, data);
    } finally {
      this.proxyOrderChange = previousChange;
    }
  }

  /**
   * full data source update
   * @param source - data column/rgRow source
   * @param grouping - grouping information if present
   * @param silent - if true, store will be updated without resetting trimmed state
   * @param preserveTrimmed - if true, current trimmed indexes will be re-applied to the new source, use with caution because physical indexes may change across full data refreshes
   */
  updateData(
    source: T[],
    grouping?: {
      // grouping depth, how many levels of groups are there
      depth: number;
      groups?: Groups;
      // custom renderer for group label, if not provided default will be used
      customRenderer?: GroupLabelTemplateFunc;
      // custom renderer for horizontally virtualized group cells
      cellRenderer?: GroupCellTemplateFunc;
    },
    // if true, store will be updated without resetting trimmed state
    silent = false,
    // if true, current trimmed indexes will be re-applied to the new source
    preserveTrimmed = false,
  ) {
    const trimmed = this.store.get('trimmed');
    const preserveCurrentTrimmed = silent && preserveTrimmed;
    // during full update we do drop trim
    if (!silent) {
      this.store.set('trimmed', {});
    }
    // clear items
    this.store.set('items', []);
    const items = range(0, source?.length || 0);

    // A full replacement invalidates every synthetic row ID.
    if (this.store.get('groupingOrder')) {
      setStore(this.store, {
        syntheticRows: undefined,
        groupingOrder: undefined,
        groupingDepth: 0,
        groupingCustomRenderer: undefined,
        groupingCellRenderer: undefined,
      });
    }
    // set proxy first
    this.writeData(
      {
        source,
        proxyItems: [...items],
      },
      'source',
    );
    // Explicit trim preservation is opt-in because physical indexes may change
    // across full data refreshes.
    this.store.set(
      'items',
      preserveCurrentTrimmed ? getVisibleItems(items, trimmed) : items,
    );
    // apply grouping if present
    if (grouping) {
      setStore(this.store, {
        groupingDepth: grouping.depth,
        // if groups are not provided, we will consider that there is only one group with all items
        groups: grouping.groups,
        groupingCustomRenderer: grouping.customRenderer,
        groupingCellRenderer: grouping.cellRenderer,
      });
    }
  }

  /**
   * Publish a local row projection without replacing its source on regroup.
   * Publish visible indexes last so every index resolves to the new model.
   */
  setRowProjection(
    order: number[],
    syntheticRows: Map<number, T> | undefined,
    trimmed: Trimmed,
    depth: number,
    customRenderer?: GroupLabelTemplateFunc,
    cellRenderer?: GroupCellTemplateFunc,
    replacementSource?: T[],
  ) {
    this.store.set('items', []);
    if (replacementSource !== undefined) {
      this.store.set('source', replacementSource);
    }
    setStore(this.store, {
      syntheticRows,
      groupingOrder: syntheticRows ? [...order] : undefined,
      groupingDepth: depth,
      groupingCustomRenderer: customRenderer,
      groupingCellRenderer: cellRenderer,
      proxyItems: [...order],
      trimmed,
    });
    this.store.set('items', getVisibleItems(order, trimmed));
  }

  addTrimmed(some: Partial<Trimmed>) {
    let trimmed = this.store.get('trimmed');
    trimmed = { ...trimmed, ...some };
    setStore(this.store, { trimmed });
  }

  /**
   * Keeps visible items empty while an asynchronous source operation is pending.
   * Releasing the state restores the current proxy order with all trims applied.
   */
  setItemsPending(pending: boolean) {
    if (this.itemsPending === pending) {
      return;
    }
    this.itemsPending = pending;
    if (pending) {
      this.store.set('items', []);
      return;
    }

    this.store.set(
      'items',
      getVisibleItems(this.store.get('proxyItems'), this.store.get('trimmed')),
    );
  }

  setSourceData(items: Record<number, any>, mutate = true) {
    setSourceByVirtualIndex(this.store, items, mutate);
  }

  // local data update
  setData(input: Partial<DSourceState<T, ST>>) {
    const data: Partial<DSourceState<T, ST>> = {
      ...input,
    };
    this.writeData(
      data,
      data.items && data.proxyItems ? 'projection' : 'reorder',
    );
  }

  refresh() {
    const source = this.store.get('source');
    this.store.set('source', [...source]);
  }
}
/**
 * get physical index by virtual
 * @param store - store to process
 */
export function getPhysical(
  store: Observable<DSourceState<any, any>>,
  virtualIndex: number,
) {
  const items = store.get('items');
  return items[virtualIndex];
}

/**
 * get all visible items
 * @param store - store to process
 */
export function getVisibleSourceItem(
  store: Observable<DSourceState<any, any>>,
) {
  const source = store.get('source');
  const synthetic = store.get('syntheticRows');
  return store.get('items').map(v =>
    synthetic ? resolvePhysicalItem(source, v, synthetic) : resolvePhysicalItem(source, v),
  );
}

/**
 * Resolve a model from the physical index in the current store.
 * This is not a virtual index or an original index from a grouped source.
 */
export function getSourceItemByPhysicalIndex<
  T1 extends GDataType,
  T2 extends GDimension,
>(store: Observable<DSourceState<T1, T2>>, physicalIndex: number): T1 {
  const source = store.get('source');
  const synthetic = store.get('syntheticRows');
  // Keep the existing resolver return type; unknown slots resolve to undefined
  // at runtime, as they did for ordinary array indexes.
  return (synthetic
    ? resolvePhysicalItem(source, physicalIndex, synthetic)
    : resolvePhysicalItem(source, physicalIndex)) as T1;
}

/**
 * get mapped item from source
 * @param store - store to process
 * @param virtualIndex - virtual index to process
 */
export const getSourceItem = <T1 extends GDataType, T2 extends GDimension>(
  store: Observable<DSourceState<T1, T2>>,
  virtualIndex: number,
) => {
  return getSourceItemByPhysicalIndex(
    store,
    getSourcePhysicalIndex(store, virtualIndex),
  );
};
/**
 * Get physical index from virtual index
 */
export const getSourcePhysicalIndex = <
  T1 extends GDataType,
  T2 extends GDimension,
>(
  store: Observable<DSourceState<T1, T2>>,
  virtualIndex: number,
) => {
  const items = store.get('items');
  return items[virtualIndex];
};

/**
 * Apply silently item/model/row value to data source
 * @param store  - data source with changes
 * @param modelByIndex - collection of rows/values with virtual indexes to setup/replace in store/data source
 * @param mutate - if true, store will be mutated and whole viewport will be re-rendered
 */
export function setSourceByVirtualIndex<T extends GDataType>(
  store: Observable<DSourceState<T, any>>,
  modelByIndex: Record<number, T | undefined>,
  mutate = true,
) {
  const items = store.get('items');
  const source = store.get('source');
  if (store.get('groupingOrder')) {
    const updates: Record<number, T> = {};
    for (const virtualIndex in modelByIndex) {
      const index = items[virtualIndex];
      const model = modelByIndex[virtualIndex];
      if (index !== undefined && model !== undefined) updates[index] = model;
    }
    setSourceByPhysicalIndex(store, updates, mutate);
    return;
  }

  for (let virtualIndex in modelByIndex) {
    const realIndex = items[virtualIndex];
    const item = modelByIndex[virtualIndex];
    source[realIndex] = item as T;
  }
  if (mutate) {
    store.set('source', [...source]);
  }
}

/**
 * set item to source
 * @param store  - store to process
 * @param modelByIndex - collection of rows with physical indexes to setup
 * @param mutate - if true, store will be mutated and whole viewport will be re-rendered
 */
export function setSourceByPhysicalIndex<T extends GDataType>(
  store: Observable<DSourceState<T, any>>,
  modelByIndex: Record<number, T>,
  mutate = true,
) {
  const source = store.get('source');
  const synthetic = store.get('syntheticRows');
  if (store.get('groupingOrder')) {
    let changedSource = false;
    let changedSynthetic = false;
    for (const key in modelByIndex) {
      const index = Number(key);
      if (!Number.isSafeInteger(index)) continue;
      if (index >= 0 && index < source.length) {
        source[index] = modelByIndex[index];
        changedSource = true;
      } else if (synthetic?.has(index)) {
        synthetic.set(index, modelByIndex[index]);
        changedSynthetic = true;
      }
    }
    if (mutate && changedSource) store.set('source', [...source]);
    if (mutate && changedSynthetic && synthetic) store.set('syntheticRows', new Map(synthetic));
    return;
  }
  for (let index in modelByIndex) {
    source[index] = modelByIndex[index];
  }
  if (mutate) {
    store.set('source', [...source]);
  }
}

export function setItems<T extends GDataType>(
  store: Observable<DSourceState<T, any>>,
  items: number[],
) {
  store.set('items', items);
}

export function getSourceItemVirtualIndexByProp(
  store: Observable<DSourceState<any, any>>,
  prop: ColumnProp,
) {
  const items = store.get('items');
  const source = store.get('source');
  const physicalIndex = findIndex(source, { prop });
  return items.indexOf(physicalIndex);
}
