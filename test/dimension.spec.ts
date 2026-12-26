import {
  calculateDimensionData,
  getItemByPosition,
  getItemByIndex,
} from '../src/store/dimension/dimension.helpers';
import { DimensionStore } from '../src/store/dimension/dimension.store';
import { RowPositions } from '../src/store/dimension/row.positions';
import DimensionProvider, {
  isVirtualXDimension,
} from '../src/services/dimension.provider';
import ViewportProvider from '../src/services/viewport.provider';

const ITEM_SIZE = 30;

describe('isVirtualXDimension', () => {
  it('keeps regular columns virtual by default and requires pinned columns to opt in', () => {
    expect(isVirtualXDimension('rgCol')).toBe(true);
    expect(isVirtualXDimension('colPinStart')).toBe(false);
    expect(isVirtualXDimension('colPinEnd')).toBe(false);
    expect(
      isVirtualXDimension('colPinEnd', false, ['rgCol', 'colPinEnd']),
    ).toBe(true);
  });

  it('lets disableVirtualX override configured virtual column dimensions', () => {
    expect(isVirtualXDimension('rgCol', true, ['rgCol', 'colPinEnd'])).toBe(
      false,
    );
    expect(isVirtualXDimension('colPinEnd', true, ['rgCol', 'colPinEnd'])).toBe(
      false,
    );
  });
});

describe('row definition ownership', () => {
  it('distinguishes component synchronization from provider updates', () => {
    const rowDefinitionsChanged = jest.fn();
    const provider = new DimensionProvider(new ViewportProvider(), {
      realSizeChanged: jest.fn(),
      rowDefinitionsChanged,
    });
    const initial = [{ type: 'rgRow' as const, index: 1, size: 40 }];
    provider.syncRowDefinitions(initial);

    expect(provider.getRowDefinitions()).toBe(initial);
    expect(rowDefinitionsChanged).not.toHaveBeenCalled();

    const updated = [{ type: 'rgRow' as const, index: 1, size: 52 }];
    provider.setRowDefinitions(updated);
    provider.setRowDefinitions(updated);

    expect(provider.getRowDefinitions()).toBe(updated);
    expect(rowDefinitionsChanged).toHaveBeenCalledTimes(1);
    expect(rowDefinitionsChanged).toHaveBeenCalledWith(updated);
  });
});

/** Build a position-lookup dimension from a custom-sizes map. */
function makePosDimension(sizes: Record<number, number>) {
  const { indexes, positionIndexes, positionIndexToItem } =
    calculateDimensionData(ITEM_SIZE, sizes);
  return {
    indexes,
    positionIndexes,
    positionIndexToItem,
    originItemSize: ITEM_SIZE,
  };
}

/** Build an index-lookup dimension from a custom-sizes map. */
function makeIdxDimension(sizes: Record<number, number>) {
  const { indexes, indexToItem } = calculateDimensionData(ITEM_SIZE, sizes);
  return { indexes, indexToItem, originItemSize: ITEM_SIZE };
}

// ---------------------------------------------------------------------------
// calculateDimensionData
// ---------------------------------------------------------------------------
describe('calculateDimensionData', () => {
  it('originItemSize=30, sizes={} → all maps empty (no custom sizes)', () => {
    const result = calculateDimensionData(ITEM_SIZE, {});
    expect(result.indexes).toEqual([]);
    expect(result.positionIndexes).toEqual([]);
    expect(result.indexToItem).toEqual({});
    expect(result.positionIndexToItem).toEqual({});
  });

  it('originItemSize=30, sizes={2:60} → item[2]: start=60 (2×30), end=120 (60+60)', () => {
    const result = calculateDimensionData(ITEM_SIZE, { 2: 60 });
    expect(result.indexes).toEqual([2]);
    expect(result.indexToItem[2]).toEqual({
      itemIndex: 2,
      start: 60,
      end: 120,
    });
  });

  it('originItemSize=30, sizes={1:50,3:40} → item[1]: start=30,end=80; item[3]: start=110,end=150 (1 gap item × 30 between them)', () => {
    const result = calculateDimensionData(ITEM_SIZE, { 1: 50, 3: 40 });
    expect(result.indexes).toEqual([1, 3]);
    expect(result.indexToItem[1]).toEqual({ itemIndex: 1, start: 30, end: 80 });
    expect(result.indexToItem[3]).toEqual({
      itemIndex: 3,
      start: 110,
      end: 150,
    });
  });

  it('sizes={1:50,3:40} and sizes={3:40,1:50} produce identical output (input key order does not matter)', () => {
    expect(calculateDimensionData(ITEM_SIZE, { 1: 50, 3: 40 })).toEqual(
      calculateDimensionData(ITEM_SIZE, { 3: 40, 1: 50 }),
    );
  });
});

// ---------------------------------------------------------------------------
// getItemByPosition
// ---------------------------------------------------------------------------
describe('getItemByPosition', () => {
  const emptyDimension = {
    indexes: [],
    positionIndexes: [],
    positionIndexToItem: {},
    originItemSize: ITEM_SIZE,
  };

  it.each([
    [{ 2: 60 }, 2, 120],
    [{ 2: 0, 3: 0, 4: 45 }, 4, 105],
    [{ 2: 0, 3: 0 }, 4, 90],
  ] as const)(
    'resolves position 60 to the nonempty item in sizes %j',
    (sizes, itemIndex, end) => {
      expect(getItemByPosition(makePosDimension(sizes), 60)).toEqual({
        itemIndex,
        start: 60,
        end,
      });
    },
  );

  it('uniform grid (itemSize=30): pos=0→item0{0,30}, pos=30→item1{30,60}, pos=35→item1{30,60}', () => {
    expect(getItemByPosition(emptyDimension, 0)).toEqual({
      itemIndex: 0,
      start: 0,
      end: 30,
    });
    expect(getItemByPosition(emptyDimension, 30)).toEqual({
      itemIndex: 1,
      start: 30,
      end: 60,
    });
    expect(getItemByPosition(emptyDimension, 35)).toEqual({
      itemIndex: 1,
      start: 30,
      end: 60,
    });
  });

  describe('with sizes={2:60} (item2 spans 60px from position 60 to 120)', () => {
    const dimension = makePosDimension({ 2: 60 });

    it('pos=70 and pos=119 both resolve to item2{start:60,end:120} (inside the custom-sized item)', () => {
      expect(getItemByPosition(dimension, 70)).toEqual({
        itemIndex: 2,
        start: 60,
        end: 120,
      });
      expect(getItemByPosition(dimension, 119)).toEqual({
        itemIndex: 2,
        start: 60,
        end: 120,
      });
    });

    it('pos=130 → item3{start:120,end:150} (uniform sizing resumes after the custom item ends at 120)', () => {
      expect(getItemByPosition(dimension, 130)).toEqual({
        itemIndex: 3,
        start: 120,
        end: 150,
      });
    });
  });
});

// ---------------------------------------------------------------------------
// getItemByIndex
// ---------------------------------------------------------------------------
describe('getItemByIndex', () => {
  const emptyDimension = {
    indexes: [],
    indexToItem: {},
    originItemSize: ITEM_SIZE,
  };

  it('uniform grid (itemSize=30): index=0→{0,30}, index=5→{150,180} (start=5×30)', () => {
    expect(getItemByIndex(emptyDimension, 0)).toEqual({
      itemIndex: 0,
      start: 0,
      end: 30,
    });
    expect(getItemByIndex(emptyDimension, 5)).toEqual({
      itemIndex: 5,
      start: 150,
      end: 180,
    });
  });

  it('sizes={2:60}: index=2 → {start:60,end:120} (returns stored custom item directly)', () => {
    expect(getItemByIndex(makeIdxDimension({ 2: 60 }), 2)).toEqual({
      itemIndex: 2,
      start: 60,
      end: 120,
    });
  });

  it('sizes={1:50}: index=2 → {start:80,end:110} (item1 ends at 80; item2 immediately follows with default size 30)', () => {
    expect(getItemByIndex(makeIdxDimension({ 1: 50 }), 2)).toEqual({
      itemIndex: 2,
      start: 80,
      end: 110,
    });
  });
});

describe('DimensionStore realSize recalculation', () => {
  it('calculates large uniform dimensions without per-item size entries', () => {
    const store = new DimensionStore('rgRow');

    store.setStore({
      originItemSize: ITEM_SIZE,
      count: 1_000_000,
    });

    expect(store.store.get('realSize')).toBe(30_000_000);
  });

  it('applies custom-size deltas on top of uniform real size', () => {
    const store = new DimensionStore('rgRow');
    store.setStore({
      originItemSize: ITEM_SIZE,
      count: 1_000_000,
    });

    store.setDimensionSize({
      2: 60,
      999_999: 10,
    });

    expect(store.store.get('realSize')).toBe(30_000_010);
  });

  it('ignores non-finite custom sizes while retaining valid zero sizes', () => {
    const store = new DimensionStore('rgRow');
    store.setStore({
      originItemSize: ITEM_SIZE,
      count: 3,
    });

    store.setDimensionSize({
      0: Number.NaN,
      1: Number.POSITIVE_INFINITY,
      2: 0,
    });

    expect(store.store.get('sizes')).toEqual({ 2: 0 });
    expect(store.store.get('indexes')).toEqual([2]);
    expect(store.store.get('realSize')).toBe(60);
  });

  it('ignores stale custom-size entries outside the active item count', () => {
    const store = new DimensionStore('rgRow');
    store.setStore({
      originItemSize: ITEM_SIZE,
      count: 3,
    });

    store.setDimensionSize({
      1: 50,
      10: 100,
    });

    expect(store.store.get('realSize')).toBe(110);
  });
});

describe('DimensionStore trim size restoration', () => {
  it('retains custom heights for explicit false entries after expanding a group', () => {
    const dimension = new DimensionStore('rgRow');
    dimension.setDimensionSize({ 1: 45, 3: 65 });
    dimension.store.set('trimmed', { 0: true, 1: false, 2: false });
    expect(dimension.store.get('sizes')).toEqual({ 0: 45, 2: 65 });
    dimension.store.set('trimmed', { 0: false, 1: false, 2: false });
    expect(dimension.store.get('sizes')).toEqual({ 1: 45, 3: 65 });
    dimension.dispose();
  });

  it('restores detail/custom heights before removing hidden detail slots', () => {
    const dimension = new DimensionStore('rgRow');
    dimension.setDimensionSize({ 1: 180, 3: 180, 4: 65 });
    dimension.store.set('trimmed', { 0: 1 });
    expect(dimension.store.get('sizes')).toEqual({ 0: 180, 2: 180, 3: 65 });
    dimension.store.set('trimmed', {});
    expect(dimension.store.get('sizes')).toEqual({ 1: 180, 3: 180, 4: 65 });
    dimension.setDimensionSize({ 2: 65 });
    dimension.store.set('trimmed', { 0: 1 });
    expect(dimension.store.get('sizes')).toEqual({ 1: 65 });
    dimension.store.set('trimmed', {});
    expect(dimension.store.get('sizes')).toEqual({ 2: 65 });
    dimension.dispose();
  });

  it('filters invalid sizes and restores zero heights through repeated trim changes', () => {
    const dimension = new DimensionStore('rgRow');
    dimension.setDimensionSize({ 0: NaN, 1: 0, 2: 65, 3: Infinity });
    for (let cycle = 0; cycle < 2; cycle++) {
      dimension.store.set('trimmed', { 1: 1 });
      expect(dimension.store.get('sizes')).toEqual({ 1: 65 });
      dimension.store.set('trimmed', {});
      expect(dimension.store.get('sizes')).toEqual({ 1: 0, 2: 65 });
    }
    dimension.dispose();
  });
});

describe('custom size input ownership', () => {
  it('copies caller sizes before calculating positions and real size', () => {
    const dimension = new DimensionStore('rgRow');
    dimension.setStore({ originItemSize: 30, count: 3 });
    const sizes = { 1: 65 };
    dimension.setDimensionSize(sizes);
    sizes[1] = 999;
    expect(dimension.store.get('sizes')).toEqual({ 1: 65 });
    expect(dimension.store.get('indexToItem')[1]).toEqual({
      itemIndex: 1,
      start: 30,
      end: 95,
    });
    expect(dimension.store.get('realSize')).toBe(125);
    dimension.store.set('trimmed', { 0: 1 });
    dimension.store.set('trimmed', {});
    expect(dimension.store.get('sizes')).toEqual({ 1: 65 });
    dimension.dispose();
  });

  it('copies maps passed through DimensionProvider.setCustomSizes', () => {
    const provider = new DimensionProvider(new ViewportProvider(), {
      realSizeChanged: jest.fn(),
    });
    const dimension = provider.stores.rgRow;
    dimension.setStore({ originItemSize: 30, count: 3 });
    const sizes = { 1: 65 };
    provider.setCustomSizes('rgRow', sizes);
    sizes[1] = 999;
    expect(dimension.store.get('sizes')).toEqual({ 1: 65 });
    expect(dimension.store.get('realSize')).toBe(125);
    dimension.dispose();
  });
});

describe('RowPositions', () => {
  const positionsOf = (positions: RowPositions, item: number) => {
    const found: number[] = [];
    positions.forEach(item, (position) => found.push(position));
    return found;
  };

  it('finds every position of repeated rows', () => {
    const positions = new RowPositions([2, 0, 2, 1]);
    expect(positionsOf(positions, 2)).toEqual([0, 2]);
    expect(positionsOf(positions, 0)).toEqual([1]);
    expect(positionsOf(positions, 1)).toEqual([3]);
    expect(positionsOf(positions, 3)).toEqual([]);
  });

  it('finds negative, fractional and very sparse indexes', () => {
    const positions = new RowPositions([3, -2, 1e7, 1.5, 3]);
    expect(positionsOf(positions, 3)).toEqual([0, 4]);
    expect(positionsOf(positions, -2)).toEqual([1]);
    expect(positionsOf(positions, 1e7)).toEqual([2]);
    expect(positionsOf(positions, 1.5)).toEqual([3]);
    expect(positionsOf(positions, 0)).toEqual([]);
  });
});

describe('DimensionStore.applyRowDefinitions', () => {
  // The full-order scan the indexed lookup replaced.
  function scanOrder(
    order: number[],
    sizes: Record<number, number>,
    definitions: Record<number, number>,
    previous: Record<number, number>,
  ) {
    const next = { ...sizes };
    order.forEach((physicalIndex, index) => {
      if (next[index] === previous[physicalIndex]) delete next[index];
      const size = definitions[physicalIndex];
      if (Number.isFinite(size)) next[index] = size;
    });
    return next;
  }

  it('matches a full-order scan for shuffled orders with repeated rows', () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let round = 0; round < 200; round++) {
      const count = 3 + random(30);
      const order = Array.from({ length: count }, (_, i) => i);
      for (let i = count - 1; i > 0; i--) {
        const j = random(i + 1);
        [order[i], order[j]] = [order[j], order[i]];
      }
      for (let k = random(4); k > 0; k--) {
        order.splice(random(order.length + 1), 0, random(count));
      }
      // Small size range so manual sizes often equal a previous definition.
      const pick = () => {
        const sizes: Record<number, number> = {};
        for (let k = random(8); k > 0; k--) {
          sizes[random(count + 3)] = 20 + random(4);
        }
        if (!random(4)) sizes[random(count)] = NaN;
        return sizes;
      };
      const previous = pick();
      const definitions = pick();

      const dimension = new DimensionStore('rgRow');
      dimension.resetRowOrder(order, null, []);
      dimension.applyRowDefinitions(previous, {});
      const applied = scanOrder(order, {}, previous, {});
      expect(dimension.store.get('sizes')).toEqual(applied);

      const start = { ...applied, [random(order.length)]: 20 + random(4) };
      dimension.setDimensionSize(start);
      dimension.applyRowDefinitions(definitions, previous);
      expect(dimension.store.get('sizes')).toEqual(
        scanOrder(order, start, definitions, previous),
      );
      dimension.dispose();
    }
  });

  it('ignores definition keys the old scan could not match', () => {
    const dimension = new DimensionStore('rgRow');
    dimension.resetRowOrder([0, 1, 2], null, []);
    dimension.applyRowDefinitions({ '': 50, '01': 60, 2: 70 } as never, {});
    expect(dimension.store.get('sizes')).toEqual({ 2: 70 });
    dimension.dispose();
  });

  it('resizes every frame without walking the row order', () => {
    const count = 200_000;
    const dimension = new DimensionStore('rgRow');
    dimension.resetRowOrder(
      Array.from({ length: count }, (_, i) => i),
      null,
      [],
    );
    dimension.setStore({ count: count - 1, originItemSize: 30 });
    dimension.setTrimmed({ filter: { 0: true } });
    dimension.setDimensionSize({ [count - 10]: 30 });
    const start = performance.now();
    for (let i = 0; i < 50; i++) {
      dimension.setDimensionSize({
        ...dimension.store.get('sizes'),
        [count - 10]: 31 + i,
      });
    }
    // A full-order walk per frame took ~5 ms each here; reuse costs far less.
    expect(performance.now() - start).toBeLessThan(100);
    expect(dimension.store.get('sizes')).toEqual({ [count - 10]: 80 });
    dimension.dispose();
  });

  it('rebuilds row positions when the order changes', () => {
    const dimension = new DimensionStore('rgRow');
    dimension.resetRowOrder([0, 1, 2], null, []);
    dimension.applyRowDefinitions({ 2: 50 }, {});
    expect(dimension.store.get('sizes')).toEqual({ 2: 50 });
    dimension.commitRowOrder([2, 0, 1], 'reorder');
    dimension.applyRowDefinitions({ 1: 60 }, { 2: 50 });
    expect(dimension.store.get('sizes')).toEqual({ 2: 60 });
    dimension.dispose();
  });
});
