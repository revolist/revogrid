import {
  DimensionDataViewport,
  addMissingItems,
  getFirstItem,
  getLastItem,
  getUpdatedItemsByPosition,
  clampViewportCoordinate,
  isActiveRange,
  setItemSizes,
  updateMissingAndRange,
  isActiveRangeOutsideLastItem,
  ItemsToUpdate,
} from './viewport.helpers';
import { createStore } from '@stencil/store';
import { type Observable, setStore } from '../../utils';
import type {
  VirtualPositionItem,
  ViewportState,
  MultiDimensionType,
} from '@type';

/**
 * Viewport store
 * Used for virtualization (process of rendering only visible part of data)
 * Redraws viewport based on position and dimension
 */
function initialState(): ViewportState {
  return {
    // virtual item information per rendered item
    items: [],
    // virtual dom item order to render
    start: 0,
    end: 0,

    // size of virtual viewport in px
    virtualSize: 0,

    // total number of items
    realCount: 0,

    // size of viewport in px
    clientSize: 0,

    // logical-to-physical render offset used when scroll space is compressed
    renderOffset: 0,
  };
}

/**
 * Viewport store class
 */
export class ViewportStore {
  readonly store: Observable<ViewportState>;

  // last coordinate for store position restore
  private lastKnownScroll = 0;
  private scrollPosition = 0;
  private frameOffset = 1;

  get lastCoordinate() {
    return this.lastKnownScroll;
  }
  set lastCoordinate(value: number) {
    this.lastKnownScroll = value;
  }
  constructor(readonly type: MultiDimensionType) {
    this.store = createStore(initialState());
  }

  /** Logical scroll position, before the end-of-viewport adjustment. */
  get logicalCoordinate() {
    return this.scrollPosition;
  }

  setFrameSize(size: number, dimension: DimensionDataViewport, virtual = true) {
    if (!virtual) {
      this.frameOffset = 1;
      return;
    }
    const next = Number.isFinite(size) ? Math.max(0, size) : 1;
    // Disabling virtualization replaces the measured window with the full size.
    // Re-enabling it need not trigger another resize event.
    const clientSize = this.store.get('clientSize');
    if (clientSize && clientSize !== this.store.get('virtualSize')) {
      this.store.set('virtualSize', clientSize);
    } else if (next === this.frameOffset) {
      return;
    }
    this.frameOffset = next;
    this.setViewPortCoordinate(this.scrollPosition, dimension, true);
  }

  /**
   * Render viewport based on coordinate
   * It's the main method for draw
   * Use force if you want to re-render viewport
   */
  setViewPortCoordinate(
    position: number | undefined,
    dimension: DimensionDataViewport,
    force = false,
  ) {
    const viewportSize = this.store.get('virtualSize');
    // no visible data to calculate
    if (!viewportSize) {
      return;
    }

    // Preserve the actual scroll position even while rendering the entire axis.
    this.scrollPosition = clampViewportCoordinate(
      position ?? this.scrollPosition,
      dimension,
      this.store.get('clientSize') || viewportSize,
      0,
    );
    // Resize and row-resize anchoring must not depend on the overscan budget.
    this.lastCoordinate = clampViewportCoordinate(
      position ?? this.lastCoordinate,
      dimension,
      viewportSize,
    );

    const offset = dimension.originItemSize * this.frameOffset;
    const virtualSize = viewportSize + 2 * offset;
    const pos = Math.max(
      0,
      clampViewportCoordinate(
        this.scrollPosition,
        dimension,
        viewportSize,
        this.frameOffset,
      ) - offset,
    );

    let allItems: ItemsToUpdate;
    // if force clear all items and start from 0
    if (force) {
      allItems = {
        items: [],
        start: 0,
        end: 0,
      };
    } else {
      allItems = this.getItems();
    }

    const firstItem: VirtualPositionItem | undefined = getFirstItem(allItems);
    const lastItem: VirtualPositionItem | undefined = getLastItem(allItems);

    let toUpdate: Partial<ViewportState> = {};

    // left position changed
    // verify if new position is in range of previously rendered first item
    if (!isActiveRange(pos, dimension.realSize, firstItem, lastItem)) {
      toUpdate = {
        ...toUpdate,
        ...getUpdatedItemsByPosition(
          pos,
          allItems,
          this.store.get('realCount'),
          virtualSize,
          dimension,
        ),
      };
      this.setViewport({ ...toUpdate });
      // verify is render area is outside of last item
    } else if (
      isActiveRangeOutsideLastItem(pos, virtualSize, firstItem, lastItem)
    ) {
      const items = [...allItems.items];
      // check is any item missing for fulfill content
      const missing = addMissingItems(
        firstItem,
        this.store.get('realCount'),
        virtualSize + pos - firstItem.start,
        allItems,
        {
          sizes: dimension.sizes,
          originItemSize: dimension.originItemSize,
        },
      );

      // update missing items
      if (missing.length) {
        const range = {
          start: this.store.get('start'),
          end: this.store.get('end'),
        };
        updateMissingAndRange(items, missing, range);
        toUpdate = {
          ...toUpdate,
          items: [...items],
          ...range,
        };
        this.setViewport({ ...toUpdate });
      }
    }
  }

  /**
   * Set sizes for existing items
   */
  setOriginalSizes(size: number) {
    const items = this.store.get('items');
    const count = items.length;
    // viewport not inited
    if (!count) {
      return;
    }

    setStore(this.store, {
      items: setItemSizes(
        items,
        this.store.get('start'),
        size,
        this.lastCoordinate,
      ),
    });
  }

  getItems(): ItemsToUpdate {
    return {
      items: this.store.get('items'),
      start: this.store.get('start'),
      end: this.store.get('end'),
    };
  }

  setViewport(data: Partial<ViewportState>) {
    // drop items on virtual size change, require a new item set
    // drop items on real size change, require a new item set
    if (
      typeof data.realCount === 'number' ||
      typeof data.virtualSize === 'number'
    ) {
      data = { ...data, items: data.items || [] };
    }
    setStore(this.store, data);
  }
}
