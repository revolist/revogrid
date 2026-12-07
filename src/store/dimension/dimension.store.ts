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

  /** Apply source-indexed row definitions in the full row order before trimming. */
  applyRowDefinitions(
    definitions: ViewSettingSizeProp,
    previousDefinitions: ViewSettingSizeProp,
  ) {
    const order = this.trim.getOrder() ?? [];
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
    order: readonly number[],
    trimmed: TrimmedEntity | null,
    definitions: readonly RowDefinition[],
  ) {
    const previousOrder = this.trim.getOrder() ?? [];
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

  /** Reconcile heights with the committed proxy order, regardless of active trims. */
  commitRowOrder(
    order: number[],
    change: 'reorder' | 'projection' | 'reindex',
  ) {
    const previousOrder = this.trim.getOrder();
    if (order === previousOrder) return;
    const sizes = this.trim.getUntrimmedSizes();
    this.trim.setOrder(order);
    if (change === 'reindex' || !previousOrder || !Object.keys(sizes).length)
      return;

    const remapped =
      remapSizes(sizes, previousOrder, order, 'discard') ?? sizes;
    if (change === 'projection') {
      // Plugins that supply both item lists can shift visible sizes themselves.
      // Keep that visible snapshot available until their next size write.
      this.trim.cacheUntrimmedSizes(remapped);
    } else {
      this.trim.setUntrimmedSizes(remapped);
    }
  }

  previewRowOrder(
    order: number[],
    previousOrder: readonly number[],
    visibleOrder: readonly number[],
  ) {
    const sizes = this.store.get('sizes');
    if (!Object.keys(sizes).length) return;
    // A caller can use the legacy API on either side of the proxy commit.
    if (
      order.length === visibleOrder.length &&
      order.every((item, index) => item === visibleOrder[index])
    )
      return;

    const remapped = remapSizes(sizes, previousOrder, order);
    if (remapped) this.trim.previewVisibleSizes(remapped);
  }

  updateSizesPositionByIndexes(
    order: readonly number[],
    previousOrder: readonly number[] = [],
  ) {
    const remapped = remapSizes(this.store.get('sizes'), previousOrder, order);
    if (remapped) this.setDimensionSize(remapped);
  }
}

function remapSizes(
  sizes: ViewSettingSizeProp,
  previousOrder: readonly number[],
  order: readonly number[],
  missing: 'retain' | 'discard' = 'retain',
): ViewSettingSizeProp | undefined {
  const remaining = { ...sizes };
  // Track occurrences only for physical indexes with a custom size.
  const positionsByItem = new Map<
    number,
    { indexes: number[]; next: number }
  >();
  for (const index in sizes) {
    const item = previousOrder[Number(index)];
    if (item === undefined) continue;
    if (!positionsByItem.has(item)) {
      positionsByItem.set(item, { indexes: [], next: 0 });
    }
    if (missing === 'discard') delete remaining[index];
  }
  if (!positionsByItem.size) return;
  previousOrder.forEach((item, index) =>
    positionsByItem.get(item)?.indexes.push(index),
  );

  const mapped: ViewSettingSizeProp = {};
  order.forEach((item, index) => {
    const positions = positionsByItem.get(item);
    if (!positions) return;
    const previousIndex = positions.indexes[positions.next++];
    if (
      previousIndex !== undefined &&
      (missing === 'discard' || previousIndex !== index) &&
      typeof sizes[previousIndex] === 'number'
    ) {
      mapped[index] = sizes[previousIndex];
      delete remaining[previousIndex];
    }
  });
  return missing === 'discard' || Object.keys(mapped).length
    ? { ...remaining, ...mapped }
    : undefined;
}
