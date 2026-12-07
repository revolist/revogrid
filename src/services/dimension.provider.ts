import debounce from 'lodash/debounce';
import ViewportProvider from './viewport.provider';
import { RESIZE_INTERVAL } from '../utils/consts';

import {
  columnTypes,
  isRowType,
  rowTypes,
  getItemByIndex,
  DimensionStore,
  DimensionStoreCollection,
  gatherTrimmedItems,
  Trimmed,
} from '@store';
import type {
  DimensionCols,
  DimensionType,
  MultiDimensionType,
  ColumnRegular,
  DimensionSettingsState,
  ViewPortScrollEvent,
  ViewSettingSizeProp,
  ViewportState,
  RowDefinition,
  DimensionRows,
} from '@type';
import { getColumnSizes } from '../utils/column.utils';
import { getScrollDimension } from './scroll.dimension.helpers';

export type DimensionConfig = {
  realSizeChanged(k: MultiDimensionType): void;
  rowDefinitionsChanged?(definitions: RowDefinition[]): void;
};

export const DEFAULT_VIRTUAL_X: readonly DimensionCols[] = ['rgCol'];

export function isVirtualXDimension(
  type: DimensionCols,
  disableVirtualX = false,
  virtualX: readonly DimensionCols[] = DEFAULT_VIRTUAL_X,
): boolean {
  return !disableVirtualX && virtualX.includes(type);
}

/**
 * Dimension provider
 * Stores dimension information and custom sizes
 *
 * @dependsOn ViewportProvider
 */
export default class DimensionProvider {
  readonly stores: DimensionStoreCollection;
  private rowDefinitions: RowDefinition[] = [];
  private readRowOrder?: (type: DimensionRows) => number[];
  constructor(
    private viewports: ViewportProvider,
    private config: DimensionConfig,
  ) {
    const sizeChanged = debounce(
      (k: MultiDimensionType) => this.config.realSizeChanged(k),
      RESIZE_INTERVAL,
    );
    this.stores = [...rowTypes, ...columnTypes].reduce(
      (sources: Partial<DimensionStoreCollection>, t: MultiDimensionType) => {
        sources[t] = new DimensionStore(t);
        sources[t].store.onChange('realSize', () => sizeChanged(t));
        return sources;
      },
      {},
    ) as DimensionStoreCollection;
  }

  /**
   * Clear old sizes from dimension and viewports
   * @param type - dimension type
   * @param count - count of items
   */
  clearSize(t: MultiDimensionType, count: number) {
    this.stores[t].drop();
    // after we done with drop trigger viewport recalculaction
    this.viewports.stores[t].setOriginalSizes(
      this.stores[t].store.get('originItemSize'),
    );
    this.setItemCount(count, t);
  }

  getRowDefinitions(): RowDefinition[] {
    return this.rowDefinitions;
  }

  syncRowDefinitions(definitions: RowDefinition[]) {
    this.rowDefinitions = definitions;
  }

  setRowDefinitions(definitions: RowDefinition[]) {
    if (definitions === this.rowDefinitions) {
      return;
    }
    this.syncRowDefinitions(definitions);
    this.config.rowDefinitionsChanged?.(definitions);
  }

  /**
   * Apply new custom sizes to dimension and view port
   * @param type - dimension type
   * @param sizes - new custom sizes keyed by visible dimension index
   * @param keepOld - merge with current visible sizes. Hidden row sizes are retained.
   */
  setCustomSizes(
    type: MultiDimensionType,
    sizes: ViewSettingSizeProp,
    keepOld = false,
  ) {
    let newSizes = sizes;
    if (keepOld) {
      const oldSizes = this.stores[type].store.get('sizes');
      newSizes = {
        ...oldSizes,
        ...sizes,
      };
    }
    this.stores[type].setDimensionSize(newSizes);
    this.setViewPortCoordinate({
      type,
      force: true,
    });
  }

  applyRowDefinitions(
    type: DimensionRows,
    order: readonly number[],
    definitions: ViewSettingSizeProp,
    previousDefinitions: ViewSettingSizeProp,
  ) {
    this.stores[type].applyRowDefinitions(
      order,
      definitions,
      previousDefinitions,
    );
    this.setViewPortCoordinate({ type, force: true });
  }

  resetRowOrder(
    type: DimensionRows,
    previousOrder: readonly number[],
    order: readonly number[],
    preservedTrim?: Trimmed,
  ) {
    this.stores[type].resetRowOrder(
      previousOrder,
      order,
      preservedTrim ? gatherTrimmedItems(preservedTrim) : null,
      this.rowDefinitions,
    );
  }

  connectRowOrder(readOrder: (type: DimensionRows) => number[]) {
    this.readRowOrder = readOrder;
  }

  setItemCount(realCount: number, type: MultiDimensionType) {
    this.viewports.stores[type].setViewport({ realCount });
    this.stores[type].setStore({ count: realCount });
  }

  /**
   * Apply trimmed items
   * @param trimmed - trimmed items
   * @param type
   */
  setTrimmed(
    trimmed: Trimmed,
    type: MultiDimensionType,
    rowOrder?: readonly number[],
  ) {
    const allTrimmed = gatherTrimmedItems(trimmed);
    const dimStoreType = this.stores[type];
    dimStoreType.applyTrim(allTrimmed, rowOrder);
    this.setViewPortCoordinate({
      type,
      force: true,
    });
  }

  /**
   * Sets dimension data and viewport coordinate
   * @param itemCount
   * @param type - dimension type
   * @param noVirtual - disable virtual data
   */
  setData(itemCount: number, type: MultiDimensionType, noVirtual = false) {
    this.setItemCount(itemCount, type);

    // Virtualization will get disabled
    if (noVirtual) {
      const dimension = this.stores[type].getCurrentState();
      this.viewports.stores[type].setViewport({
        virtualSize: dimension.realSize,
      });
    }
    this.setViewPortCoordinate({
      type,
    });
  }

  /**
   * Applies new columns to the dimension provider
   * @param columns - new columns data
   * @param disableVirtualX - disable virtual data for X axis
   * @param virtualX - column dimensions that should use virtual data
   */
  applyNewColumns(
    columns: Record<DimensionCols, ColumnRegular[]>,
    disableVirtualX: boolean,
    keepOld = false,
    virtualX: readonly DimensionCols[] = DEFAULT_VIRTUAL_X,
  ) {
    // Apply new columns to dimension provider
    for (let type of columnTypes) {
      if (!keepOld) {
        // Clear existing data in the dimension provider
        this.stores[type].drop();
      }

      // Get the new columns for the current type
      const items = columns[type];

      // Determine if virtual data should be disabled for the current type
      const noVirtual = !isVirtualXDimension(type, disableVirtualX, virtualX);

      // Set the items count in the dimension provider
      this.stores[type].setStore({ count: items.length });

      // Set the custom sizes for the columns
      const newSizes = getColumnSizes(items);
      this.stores[type].setDimensionSize(newSizes);

      // Update the viewport with new data
      const vpUpdate: Partial<ViewportState> = {
        // This triggers drop on realCount change
        realCount: items.length,
      };

      // If virtual data is disabled, set the virtual size to the real size
      if (noVirtual) {
        vpUpdate.virtualSize = this.stores[type].getCurrentState().realSize;
      }

      // Update the viewport
      this.viewports.stores[type].setViewport(vpUpdate);
      this.setViewPortCoordinate({
        type,
      });
    }
  }

  /**
   * Gets the full size of the grid by summing up the sizes of all dimensions
   * Goes through all dimensions columnTypes (x) and rowTypes (y) and sums up their sizes
   */

  getFullSize(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (let type of columnTypes) {
      x += this.stores[type]?.store.get('realSize') || 0;
    }
    for (let type of rowTypes) {
      y += this.stores[type]?.store.get('realSize') || 0;
    }
    return { y, x };
  }

  setViewPortCoordinate({
    type,
    coordinate = this.viewports.stores[type].lastCoordinate,
    force = false,
  }: {
    coordinate?: number;
    type: MultiDimensionType;
    force?: boolean;
  }) {
    const dimension = this.stores[type].getCurrentState();
    const viewport = this.viewports.stores[type].store;
    const clientSize = viewport.get('clientSize');
    const viewportSize = viewport.get('virtualSize');
    const scrollDimension = getScrollDimension({
      contentSize: dimension.realSize,
      clientSize,
      virtualSize: viewportSize,
    });
    // Render offset must use the true logical scroll coordinate
    // It is the logical scroll position that should be used for compressed-scroll offset math.
    const renderCoordinate = Math.min(
      Math.max(0, coordinate), // prevents negative scroll positions
      scrollDimension.logicalScrollSize,
    ); // prevents positions past the logical end

    /**
     * If viewport sizing is initialized (clientSize and viewportSize are truthy), calculate the offset needed for compressed scroll.
     * Otherwise keep renderOffset at 0, because there is not enough measurement data yet.
     *
     * In normal scrolling, logical and physical coordinates are the same, so offset is 0.
     */
    const renderOffset =
      clientSize && viewportSize
        ? scrollDimension.getRenderOffset(renderCoordinate)
        : 0;
    this.stores[type].setStore({ renderOffset });
    this.viewports.stores[type].setViewport({ renderOffset });
    this.viewports.stores[type].setViewPortCoordinate(
      coordinate,
      dimension,
      force,
    );
  }

  getViewPortPos(e: ViewPortScrollEvent): number {
    const dimension = this.stores[e.dimension].getCurrentState();
    const item = getItemByIndex(dimension, e.coordinate);

    return item.start;
  }

  setSettings(
    data: Partial<DimensionSettingsState>,
    dimensionType: DimensionType,
  ) {
    let stores: MultiDimensionType[] = [];
    switch (dimensionType) {
      case 'rgCol':
        stores = columnTypes;
        break;
      case 'rgRow':
        stores = rowTypes;
        break;
    }
    for (let s of stores) {
      this.stores[s].setStore(data);
    }
  }

  updateSizesPositionByNewDataIndexes(
    type: MultiDimensionType,
    newItemsOrder: number[],
    prevItemsOrder: number[] = [],
    fullRowOrder = false,
  ) {
    // Move custom sizes to new order
    const dimension = this.stores[type];
    if (!fullRowOrder && isRowType(type) && this.readRowOrder) {
      dimension.updateVisibleRowOrder(
        newItemsOrder,
        prevItemsOrder,
        this.readRowOrder(type),
      );
    } else {
      dimension.updateSizesPositionByIndexes(
        newItemsOrder,
        prevItemsOrder,
        fullRowOrder,
      );
    }
    this.setViewPortCoordinate({
      type,
      force: true,
    });
  }
}
