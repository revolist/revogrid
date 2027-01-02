import reduce from 'lodash/reduce';

import {
  isRowType,
  columnTypes,
  rowTypes,
  getSourceItem,
  Groups,
  Trimmed,
} from '@store';
import { RowDataStore } from '../store/dataSource/row.data.store';
import type ColumnDataProvider from './column.data.provider';
import DimensionProvider from './dimension.provider';
import type {
  GroupCellTemplateFunc,
  GroupLabelTemplateFunc,
} from '../plugins/groupingRow/grouping.row.types';
import type {
  DataLookup,
  DimensionRows,
  DataType,
  BeforeSaveDataDetails,
  CellUpdate,
} from '@type';

export type RowDataSources = {
  [T in DimensionRows]: RowDataStore;
};

/**
 * Data source provider
 *
 * @dependsOn DimensionProvider
 */

export class DataProvider {
  public readonly stores: RowDataSources;
  constructor(private dimensionProvider: DimensionProvider) {
    this.stores = reduce(
      rowTypes,
      (sources: Partial<RowDataSources>, k: DimensionRows) => {
        const rows = new RowDataStore(k);
        rows.onProxyOrderChange((order, change) => {
          if (change !== 'source') {
            this.dimensionProvider.stores[k].commitRowOrder(order, change);
          }
        });
        sources[k] = rows;
        return sources;
      },
      {},
    ) as RowDataSources;
    this.dimensionProvider.connectVisibleRowOrder((type) =>
      this.stores[type].store.get('items'),
    );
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
    const rows = this.stores[type];
    rows.updateData([...data], grouping, silent, preserveTrimmed);
    this.dimensionProvider.resetRowOrder(
      type,
      rows.store.get('proxyItems'),
      silent && preserveTrimmed ? rows.store.get('trimmed') : undefined,
    );

    // for pinned row no need virtual data
    const noVirtual = type !== 'rgRow' || disableVirtualRows;
    this.dimensionProvider.setData(
      rows.store.get('items').length,
      type,
      noVirtual,
    );
    return data;
  }

  getModel(virtualIndex: number, type: DimensionRows = 'rgRow') {
    const store = this.stores[type].store;
    return getSourceItem(store, virtualIndex);
  }

  changeOrder({
    rowType = 'rgRow',
    from,
    to,
  }: {
    rowType: DimensionRows;
    from: number;
    to: number;
  }) {
    const storeService = this.stores[rowType];

    // take currently visible row indexes
    const newItemsOrder = [...storeService.store.get('proxyItems')];
    const prevItems = storeService.store.get('items');

    // take out
    const toMove = newItemsOrder.splice(
      newItemsOrder.indexOf(prevItems[from]), // get index in proxy
      1,
    );
    const targetItem = prevItems[from < to ? to + 1 : to];
    const targetIndex =
      targetItem === undefined
        ? newItemsOrder.length
        : newItemsOrder.indexOf(targetItem);
    // insert before
    newItemsOrder.splice(targetIndex, 0, ...toMove);
    storeService.setData({
      proxyItems: newItemsOrder,
    });

    this.dimensionProvider.setViewPortCoordinate({
      type: rowType,
      force: true,
    });
  }

  setCellData(
    {
      type,
      rowIndex,
      prop,
      val,
    }: Pick<BeforeSaveDataDetails, 'type' | 'rowIndex' | 'prop' | 'val'>,
    mutate = true,
  ) {
    const model = this.getModel(rowIndex, type);
    model[prop] = val;
    this.stores[type].setSourceData({ [rowIndex]: model }, mutate);
  }

  /** Write through the virtual row mapping before publishing any redraws. */
  async setDataAtCells(
    cells: readonly CellUpdate[],
    columns: Pick<ColumnDataProvider, 'getColumn'>,
  ): Promise<void> {
    const changes = new Map<RowDataStore, Map<number, Set<string>>>();
    try {
      for (const { row, col, val, rowType = 'rgRow', colType = 'rgCol' } of cells) {
        if (!isRowType(rowType) || !columnTypes.includes(colType)) continue;

        const store = this.stores[rowType];
        const model = getSourceItem(store.store, row);
        const prop = columns.getColumn(col, colType)?.prop;
        if (!model || prop === undefined) continue;

        model[prop] = val;
        let rows = changes.get(store);
        if (!rows) {
          rows = new Map();
          changes.set(store, rows);
        }
        let props = rows.get(row);
        if (!props) {
          props = new Set();
          rows.set(row, props);
        }
        props.add(String(prop));
      }
    } finally {
      // Earlier writes still need a redraw if a later assignment throws.
      await Promise.all(Array.from(changes, ([store, rows]) => store.notifyCellUpdates(rows)));
    }
  }

  setRangeData(data: DataLookup, type: DimensionRows) {
    const items: Record<number, DataType> = {};
    for (let rowIndex in data) {
      const oldModel = (items[rowIndex] = getSourceItem(
        this.stores[type].store,
        parseInt(rowIndex, 10),
      ));
      if (!oldModel) {
        continue;
      }
      for (let prop in data[rowIndex]) {
        oldModel[prop] = data[rowIndex][prop];
      }
    }
    this.stores[type].setSourceData(items);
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
    this.dimensionProvider.setTrimmed(store.store.get('trimmed'), type);
    if (type === 'rgRow') {
      this.dimensionProvider.setData(store.store.get('items').length, type);
    }
  }

  /** Keep a row source empty until its current asynchronous update is ready. */
  setItemsPending(pending: boolean, type: DimensionRows = 'rgRow') {
    const store = this.stores[type];
    store.setItemsPending(pending);
    this.dimensionProvider.setData(
      store.store.get('items').length,
      type,
      type !== 'rgRow',
    );
  }
}
