/**
 * Storing pre-calculated
 * Dimension information and sizes
 */
import reduce from 'lodash/reduce';
import { createStore } from '@stencil/store';

import { setStore, Observable } from '../../utils';
import { calculateDimensionData } from './dimension.helpers';
import {
  DimensionCalc,
  DimensionSettingsState,
  ViewSettingSizeProp,
  MultiDimensionType,
  RowDefinition,
} from '@type';
import { recalculateRealSizePlugin } from './dimension.recalculate.plugin';
import { trimmedPlugin } from './dimension.trim.plugin';
import type { TrimmedEntity } from '../dataSource';

export type DimensionStoreCollection = {
  [T in MultiDimensionType]: DimensionStore;
};

type Item = keyof DimensionSettingsState;

function initialBase(): DimensionCalc {
  return {
    indexes: [],
    count: 0,

    // hidden items
    trimmed: null,

    // virtual item index to size
    sizes: {},
    // order in indexes[] to coordinate
    positionIndexToItem: {},
    // initial element to coordinate ^
    indexToItem: {},
    positionIndexes: [],
  };
}

function initialState(): DimensionSettingsState {
  return {
    ...initialBase(),
    // size which all items can take
    realSize: 0,

    // initial item size if it wasn't changed
    originItemSize: 0,

    // logical-to-physical render offset used when scroll space is compressed
    renderOffset: 0,
  };
}

export class DimensionStore {
  readonly store: Observable<DimensionSettingsState>;
  private readonly trim: ReturnType<typeof trimmedPlugin>;
  private awaitingRowOrder?: number[];
  constructor(public readonly type: MultiDimensionType) {
    this.store = createStore(initialState());
    this.trim = trimmedPlugin({
      store: this.store,
      // Trim projections are already normalized and own their map identity.
      setSizes: (sizes) => this.applyDimensionSize(sizes),
    });
    this.store.use(this.trim.subscription);
    this.store.use(
      recalculateRealSizePlugin({
        store: this.store,
        setStore: this.setStore.bind(this),
      }),
    );
  }

  getCurrentState(): DimensionSettingsState {
    const state = initialState();
    const keys = Object.keys(state);
    return reduce(
      keys,
      (r: DimensionSettingsState, k: Item) => {
        const data = this.store.get(k);
        r[k] = data as never;
        return r;
      },
      state,
    );
  }

  dispose() {
    setStore(this.store, initialState());
  }

  setStore<T extends Record<string, any>>(data: Partial<T>) {
    setStore(this.store, data);
  }

  drop() {
    setStore(this.store, {
      ...initialBase(),
      renderOffset: 0,
    });
  }

  /**
   * Set custom dimension sizes and overwrite old
   * Generates new indexes based on sizes
   * @param sizes - sizes to set
   */
  setDimensionSize(sizes: ViewSettingSizeProp = {}) {
    const finiteSizes = Object.fromEntries(
      Object.entries(sizes).filter(([, size]) => Number.isFinite(size)),
    );
    this.trim.setVisibleSizes(finiteSizes);
  }

  applyTrim(trimmed: TrimmedEntity, rowOrder?: readonly number[]) {
    this.trim.setOrder(rowOrder);
    this.setStore({ trimmed });
  }

  /** Apply source-indexed row definitions in the full row order before trimming. */
  applyRowDefinitions(
    order: readonly number[],
    definitions: ViewSettingSizeProp,
    previousDefinitions: ViewSettingSizeProp,
  ) {
    const sizes = { ...this.trim.getUntrimmedSizes() };
    if (
      Object.keys(definitions).length ||
      Object.keys(previousDefinitions).length
    ) {
      order.forEach((physicalIndex, index) => {
        if (sizes[index] === previousDefinitions[physicalIndex]) {
          delete sizes[index];
        }
        const size = definitions[physicalIndex];
        if (Number.isFinite(size)) {
          sizes[index] = size;
        }
      });
    }
    this.trim.setOrder(order);
    this.trim.setUntrimmedSizes(sizes);
  }

  private applyDimensionSize(sizes: ViewSettingSizeProp) {
    const dimensionData = calculateDimensionData(
      this.store.get('originItemSize'),
      sizes,
    );
    setStore(this.store, {
      ...dimensionData,
      sizes,
    });
  }

  /** Source replacement restores physical index order, including hidden sizes. */
  resetRowOrder(
    previousOrder: readonly number[],
    order: readonly number[],
    trimmed: TrimmedEntity | null,
    definitions: readonly RowDefinition[],
  ) {
    this.awaitingRowOrder = undefined;
    const sizes = this.trim.getUntrimmedSizes();
    const reordered: ViewSettingSizeProp = {};
    for (const index in sizes) {
      const physicalIndex = previousOrder[Number(index)] ?? Number(index);
      if (physicalIndex < order.length) reordered[physicalIndex] = sizes[index];
    }
    for (const { type, index, size } of definitions) {
      if (
        type === this.type &&
        index >= previousOrder.length &&
        index < order.length &&
        Number.isFinite(size)
      ) {
        reordered[index] = size;
      }
    }
    this.trim.setOrder(order);
    if (this.store.get('trimmed') !== trimmed) {
      this.trim.cacheUntrimmedSizes(reordered);
      this.setStore({ trimmed });
    } else if (Object.keys(sizes).length || Object.keys(reordered).length) {
      this.trim.setUntrimmedSizes(reordered);
    }
  }

  updateVisibleRowOrder(
    newItems: number[],
    previousItems: number[],
    order: number[],
  ) {
    const previousOrder = this.trim.getOrder();
    if (previousOrder && order !== previousOrder) {
      this.updateSizesPositionByIndexes(order, previousOrder, true);
      return;
    }
    // Plugins can update the visible dimensions before committing their row
    // order. Keep the full snapshot until the row store supplies the new order.
    if (previousOrder) {
      this.awaitingRowOrder = newItems;
      this.trim.cacheUntrimmedSizes(this.trim.getUntrimmedSizes());
    }
    this.updateSizesPositionByIndexes(
      newItems,
      previousItems,
      false,
      !!previousOrder,
    );
  }

  syncRowOrder(order: number[], items: number[]) {
    const expected = this.awaitingRowOrder;
    this.awaitingRowOrder = undefined;
    if (
      !expected ||
      expected.length !== items.length ||
      expected.some((item, index) => item !== items[index])
    )
      return;
    const previousOrder = this.trim.getOrder();
    if (previousOrder)
      this.updateSizesPositionByIndexes(order, previousOrder, true);
  }

  updateSizesPositionByIndexes(
    newItemsOrder: number[],
    prevItemsOrder: readonly number[] = [],
    rowOrder = false,
    preserveBaseline = false,
  ) {
    if (rowOrder) this.awaitingRowOrder = undefined;
    // Move custom sizes to new order
    const customSizes = {
      ...(rowOrder ? this.trim.getUntrimmedSizes() : this.store.get('sizes')),
    };
    if (!Object.keys(customSizes).length) {
      if (rowOrder) this.trim.setOrder(newItemsOrder);
      return;
    }
    const remapped = remapSizes(customSizes, prevItemsOrder, newItemsOrder);
    if (rowOrder) {
      this.trim.setOrder(newItemsOrder);
      this.trim.setUntrimmedSizes(remapped ?? customSizes);
    } else if (remapped && preserveBaseline) {
      this.trim.publishVisibleSizes(remapped);
    } else if (remapped) {
      this.setDimensionSize(remapped);
    }
  }
}

function remapSizes(
  sizes: ViewSettingSizeProp,
  previousOrder: readonly number[],
  order: readonly number[],
): ViewSettingSizeProp | undefined {
  // Track duplicate occurrences only for rows that have a custom size.
  const positionsByRow = new Map<number, { indexes: number[]; next: number }>();
  for (const index in sizes) {
    const row = previousOrder[Number(index)];
    if (row !== undefined && !positionsByRow.has(row)) {
      positionsByRow.set(row, { indexes: [], next: 0 });
    }
  }
  previousOrder.forEach((row, index) =>
    positionsByRow.get(row)?.indexes.push(index),
  );

  const moved: ViewSettingSizeProp = {};
  order.forEach((row, index) => {
    const positions = positionsByRow.get(row);
    if (!positions) return;
    const previousIndex = positions.indexes[positions.next++];
    if (
      previousIndex !== undefined &&
      previousIndex !== index &&
      typeof sizes[previousIndex] === 'number'
    ) {
      moved[index] = sizes[previousIndex];
      delete sizes[previousIndex];
    }
  });
  return Object.keys(moved).length ? { ...sizes, ...moved } : undefined;
}
