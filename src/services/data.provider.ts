import reduce from 'lodash/reduce';

import {
  isRowType,
  rowTypes,
  DataStore,
  getSourceItem,
  Groups,
  Trimmed,
} from '@store';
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
} from '@type';

export type RowDataSources = {
  [T in DimensionRows]: DataStore<DataType, DimensionRows>;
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
        const rows = new DataStore<DataType, DimensionRows>(k);
        rows.store.onChange('proxyItems', (order) =>
          this.dimensionProvider.stores[k].syncRowOrder(
            order,
            rows.store.get('items'),
          ),
        );
        sources[k] = rows;
        return sources;
      },
      {},
    ) as RowDataSources;
    this.dimensionProvider.connectRowOrder((type) =>
      this.stores[type].store.get('proxyItems'),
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
    const previousOrder = rows.store.get('proxyItems');
    rows.updateData([...data], grouping, silent, preserveTrimmed);
    this.dimensionProvider.resetRowOrder(
      type,
      previousOrder,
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
    const previousOrder = storeService.store.get('proxyItems');
    const newItemsOrder = [...previousOrder];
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

    this.dimensionProvider.updateSizesPositionByNewDataIndexes(
      rowType,
      newItemsOrder,
      previousOrder,
      true,
    );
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
    this.dimensionProvider.setTrimmed(
      store.store.get('trimmed'),
      type,
      store.store.get('proxyItems'),
    );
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
