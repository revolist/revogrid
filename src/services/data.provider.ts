import reduce from 'lodash/reduce';

import {
  isRowType,
  rowTypes,
  DataStore,
  getSourceItem,
  getSourcePhysicalIndex,
  gatherTrimmedItems,
  Groups,
  Trimmed,
} from '@store';
import DimensionProvider from './dimension.provider';
import type { GroupingProjection } from '../plugins/groupingRow/grouping.projection';
import type {
  GroupCellTemplateFunc,
  GroupLabelTemplateFunc,
} from '../plugins/groupingRow/grouping.row.types';
import type {
  DataLookup,
  DimensionRows,
  DataType,
  BeforeSaveDataDetails,
  BeforeRangeSaveDataDetails,
} from '@type';

export type RowDataSources = {
  [T in DimensionRows]: DataStore<DataType, DimensionRows>;
};

type RowStore = RowDataSources[DimensionRows]['store'];
type CellEdit = Pick<BeforeSaveDataDetails, 'type' | 'rowIndex' | 'prop' | 'val' | 'model'>;
type RangeEdit = Pick<BeforeRangeSaveDataDetails, 'type' | 'data' | 'models'>;

/** The row mapping at the start of an edit, before cancellable events. */
type EditTarget = {
  store: RowStore;
  source: DataType[];
  items: number[];
  syntheticRows?: Map<number, DataType>;
  physicalIndex?: number;
};

/**
 * Data source provider
 * 
 * @dependsOn DimensionProvider
 */

export class DataProvider {
  public readonly stores: RowDataSources;
  private projectionNoVirtual = false;
  constructor(private dimensionProvider: DimensionProvider) {
    this.stores = reduce(
      rowTypes,
      (sources: Partial<RowDataSources>, k: DimensionRows) => {
        sources[k] = new DataStore(k);
        return sources;
      },
      {},
    ) as RowDataSources;
  }

  /**
   * Replaces the data source for a row type and synchronizes the related dimension metadata.
   *
   * `rgRow` updates also refresh the virtual row model unless `disableVirtualRows` is set.
   * Pinned row types skip virtual row recalculation because they are rendered directly.
   *
   * @param data Full source data assigned to the target row store.
   * @param type Row collection to update. Defaults to the main body rows.
   * @param disableVirtualRows Prevents recalculating virtual rows for the main row store.
   * @param grouping Optional grouping metadata applied together with the new data set.
   * @param silent Preserves the current trimmed state instead of resetting it during the update.
   * @param preserveTrimmed Re-applies current trimmed indexes after a silent update.
   * @returns The same `data` array that was provided to the method.
   */
  setData(
    data: DataType[],
    type: DimensionRows = 'rgRow',
    disableVirtualRows = false,
    grouping?: {
      depth: number;
      groups?: Groups;
      customRenderer?: GroupLabelTemplateFunc;
      cellRenderer?: GroupCellTemplateFunc;
    },
    // if true, store will be updated without resetting trimmed state
    silent = false,
    preserveTrimmed = false,
  ): DataType[] {
    // set rgRow data
    this.stores[type].updateData([...data], grouping, silent, preserveTrimmed);

    // for pinned row no need virtual data
    const noVirtual = type !== 'rgRow' || disableVirtualRows;
    this.dimensionProvider.setData(data.length, type, noVirtual);
    return data;
  }

  /** Install a grouping projection on rgRow; data slots never move. */
  setRowProjection(
    projection: GroupingProjection,
    trimmed: Trimmed,
    grouping: {
      customRenderer?: GroupLabelTemplateFunc;
      cellRenderer?: GroupCellTemplateFunc;
    } = {},
    disableVirtualRows = false,
    replacementSource?: DataType[],
  ) {
    const data = this.stores.rgRow;
    this.projectionNoVirtual = disableVirtualRows;
    data.setRowProjection(
      projection.proxyItems,
      projection.depth ? new Map(projection.syntheticRows) : undefined,
      trimmed,
      projection.depth,
      grouping.customRenderer,
      grouping.cellRenderer,
      replacementSource,
    );
    this.syncRowProjectionDimensions('rgRow', disableVirtualRows);
  }

  /**
   * Rebuild source-indexed row definitions in the untrimmed view order.
   * Dimension trimming then projects those sizes onto the visible rows.
   */
  syncRowProjectionDimensions(type: DimensionRows = 'rgRow', noVirtual = this.projectionNoVirtual) {
    const store = this.stores[type].store;
    const sizes: Record<number, number> = {};
    const definitions = new Map(
      this.dimensionProvider.getRowDefinitions()
        .filter(definition => definition.type === type)
        .map(definition => [definition.index, definition.size]),
    );
    if (definitions.size) {
      store.get('proxyItems').forEach((physical, virtual) => {
        const size = definitions.get(physical);
        if (size !== undefined) sizes[virtual] = size;
      });
    }
    this.dimensionProvider.setCustomSizes(type, sizes);
    this.dimensionProvider.setTrimmed(this.getDimensionTrimmed(type), type);
    this.dimensionProvider.setData(store.get('items').length, type, noVirtual || type !== 'rgRow');
  }

  /** Dimension trim keys are view positions; data trim keys are physical IDs. */
  private getDimensionTrimmed(type: DimensionRows): Trimmed {
    const store = this.stores[type].store;
    const hidden = gatherTrimmedItems(store.get('trimmed'));
    const positions: Record<number, boolean> = {};
    store.get('proxyItems').forEach((physical, position) => {
      if (hidden[physical]) positions[position] = true;
    });
    return { rows: positions };
  }

  getModel(virtualIndex: number, type: DimensionRows = 'rgRow') {
    const store = this.stores[type].store;
    return getSourceItem(store, virtualIndex);
  }

  changeOrder({ rowType = 'rgRow', from, to }: { rowType: DimensionRows, from: number; to: number }) {
    const storeService = this.stores[rowType];

    // take currently visible row indexes
    const newItemsOrder = [...storeService.store.get('proxyItems')];
    const prevItems = storeService.store.get('items');

    // take out
    const toMove = newItemsOrder.splice(
      newItemsOrder.indexOf(prevItems[from]), // get index in proxy
      1
    );
    const targetItem = prevItems[from < to ? to + 1 : to];
    const targetIndex = targetItem === undefined
      ? newItemsOrder.length
      : newItemsOrder.indexOf(targetItem);
    // insert before
    newItemsOrder.splice(
      targetIndex,
      0,
      ...toMove
    );
    storeService.setData({
      proxyItems: newItemsOrder,
      ...(storeService.store.get('groupingOrder')
        ? { groupingOrder: [...newItemsOrder] }
        : {}),
    });

    // take currently visible row indexes
    const newItems = storeService.store.get('items');
    if (storeService.store.get('groupingOrder')) {
      this.syncRowProjectionDimensions(rowType);
    } else {
      this.dimensionProvider.updateSizesPositionByNewDataIndexes(
        rowType,
        newItems,
        prevItems,
      );
    }
  }

  /**
   * Capture the target before an edit event can change the source or view.
   * A cell remembers its physical slot; a range remembers the whole mapping.
   */
  captureEditTarget(type: DimensionRows, rowIndex?: number): EditTarget {
    const store = this.stores[type].store;
    const items = store.get('items');
    return {
      store,
      source: store.get('source'),
      items,
      syntheticRows: store.get('syntheticRows'),
      physicalIndex: rowIndex === undefined ? undefined : items[rowIndex],
    };
  }

  private isEditTargetCurrent(
    store: RowStore,
    target: EditTarget | undefined,
    detail: CellEdit | RangeEdit,
  ): boolean {
    // Preserve the existing ungrouped edit path.
    if (!target?.syntheticRows && !store.get('groupingOrder')) return true;
    if (!target || store !== target.store || store.get('source') !== target.source) {
      return false;
    }
    if ('rowIndex' in detail) {
      const physical = getSourcePhysicalIndex(store, detail.rowIndex);
      return physical !== undefined &&
        physical === target.physicalIndex &&
        (physical >= 0 || store.get('syntheticRows') === target.syntheticRows) &&
        getSourceItem(store, detail.rowIndex) === detail.model;
    }
    // Silent row replacement can leave the source and index arrays unchanged.
    return store.get('items') === target.items &&
      store.get('syntheticRows') === target.syntheticRows &&
      Object.entries(detail.models).every(([index, model]) =>
        getSourceItem(store, Number(index)) === model,
      );
  }

  /** Commit a cell edit only if its captured row occurrence is still current. */
  applyCellEdit(detail: CellEdit, target?: EditTarget): boolean {
    const store = this.stores[detail.type].store;
    if (!this.isEditTargetCurrent(store, target, detail)) return false;
    this.setCellData(detail);
    if (store.get('groupingOrder')) {
      detail.model = this.getModel(detail.rowIndex, detail.type);
    }
    return true;
  }

  /** Reject stale ranges as a whole rather than writing to different rows. */
  applyRangeEdit(detail: RangeEdit, target: EditTarget): boolean {
    const store = this.stores[detail.type].store;
    if (!this.isEditTargetCurrent(store, target, detail)) return false;
    this.setRangeData(detail.data, detail.type);
    if (store.get('groupingOrder')) {
      for (const key of Object.keys(detail.models)) {
        const rowIndex = Number(key);
        detail.models[rowIndex] = this.getModel(rowIndex, detail.type);
      }
    }
    return true;
  }

  setCellData(
    { type, rowIndex, prop, val }: Pick<BeforeSaveDataDetails, 'type' | 'rowIndex' | 'prop' | 'val'>, 
    mutate = true,
  ) {
    const model = this.getEditableModel(rowIndex, type);
    if (!model) return;
    model[prop] = val;
    this.stores[type].setSourceData({ [rowIndex]: model }, mutate);
  }

  setRangeData(data: DataLookup, type: DimensionRows) {
    const items: Record<number, DataType> = {};
    for (let rowIndex in data) {
      const model = this.getEditableModel(Number(rowIndex), type);
      if (!model) continue;
      for (let prop in data[rowIndex]) {
        model[prop] = data[rowIndex][prop];
      }
      items[rowIndex] = model;
    }
    this.stores[type].setSourceData(items);
  }

  /** Copy grouped leaf occurrences so editing one cannot change shared rows. */
  private getEditableModel(rowIndex: number, type: DimensionRows): DataType {
    const store = this.stores[type].store;
    const model = getSourceItem(store, rowIndex);
    if (!model || !store.get('groupingOrder') || getSourcePhysicalIndex(store, rowIndex) < 0) {
      return model;
    }
    // Preserve sparse array slots and named fields, including grouping keys.
    return Array.isArray(model) ? Object.assign(model.slice(), model) : { ...model };
  }

  refresh(type: DimensionRows | 'all' = 'all') {
    if (type === 'all') {
      rowTypes.forEach((t: DimensionRows) => this.refreshItems(t));
    } else if (isRowType(type)) {
      this.refreshItems(type);
    }
  }

  refreshItems(type: DimensionRows = 'rgRow') {
    const items = this.stores[type].store.get('items');
    this.stores[type].setData({ items: [...items] });
  }

  setGrouping(
    {
      depth,
      customRenderer,
      cellRenderer,
    }: {
      depth: number;
      customRenderer?: GroupLabelTemplateFunc;
      cellRenderer?: GroupCellTemplateFunc;
    },
    type: DimensionRows = 'rgRow',
  ) {
    this.stores[type].setData({
      groupingDepth: depth,
      groupingCustomRenderer: customRenderer,
      groupingCellRenderer: cellRenderer,
    });
  }

  setTrimmed(trimmed: Trimmed, type: DimensionRows = 'rgRow') {
    const store = this.stores[type];
    store.addTrimmed(trimmed);
    if (store.store.get('groupingOrder')) {
      this.syncRowProjectionDimensions(type);
      return;
    }
    this.dimensionProvider.setTrimmed(this.getDimensionTrimmed(type), type);
    if (type === 'rgRow') {
      this.dimensionProvider.setData(
        store.store.get('items').length,
        type,
      );
    }
  }

  /** Keep a row source empty until its current asynchronous update is ready. */
  setItemsPending(pending: boolean, type: DimensionRows = 'rgRow') {
    const store = this.stores[type];
    store.setItemsPending(pending);
    if (store.store.get('groupingOrder')) {
      this.syncRowProjectionDimensions(type);
      return;
    }
    this.dimensionProvider.setData(
      store.store.get('items').length,
      type,
      type !== 'rgRow',
    );
  }
}
