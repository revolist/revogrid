import type { ColumnProp, DataType } from '../src';
import { DataStore, getSourceItem, getSourceItemByPhysicalIndex, getVisibleSourceItem } from '../src/store/dataSource/data.store';
import { resolvePhysicalItem } from '../src/store/dataSource/physical-row-resolver';
import { getVisibleItems } from '../src/store/dataSource/trimmed.plugin';
import { GROUP_ORIGINAL_INDEX } from '../src/plugins/groupingRow/grouping.const';
import { gatherGroupingProjection } from '../src/plugins/groupingRow/grouping.projection';
import { gatherGrouping, isGrouping } from '../src/plugins/groupingRow/grouping.service';
import { gatherGroupedRowIndexes } from '../src/plugins/groupingRow/grouping.sorting.service';
import type { ExpandedOptions } from '../src/plugins/groupingRow/grouping.row.types';

describe('physical model resolution', () => {
  it('preserves existing model identity and order through sorting and trimming', () => {
    const store = new DataStore('rgRow');
    const source = [{ id: 0 }, { id: 1 }, { id: 2 }];
    store.updateData(source);
    store.setData({ proxyItems: [2, 0, 1] });
    store.addTrimmed({ custom: { 0: true } });

    expect(getSourceItemByPhysicalIndex(store.store, 0)).toBe(source[0]);
    expect(getSourceItem(store.store, 0)).toBe(source[2]);
    expect(getSourceItem(store.store, 1)).toBe(source[1]);
    expect(getVisibleSourceItem(store.store)).toEqual([source[2], source[1]]);
    expect(getSourceItem(store.store, 2)).toBeUndefined();
    expect(getSourceItemByPhysicalIndex(store.store, -1)).toBeUndefined();
  });

  it('keeps existing column resolution unchanged', () => {
    const store = new DataStore('rgCol');
    const columns = [{ prop: 'a' }, { prop: 'b' }];
    store.updateData(columns);
    store.setData({ proxyItems: [1, 0] });
    expect(getSourceItem(store.store, 0)).toBe(columns[1]);
    expect(getSourceItemByPhysicalIndex(store.store, 0)).toBe(columns[0]);
  });
});

describe('grouping projection planning', () => {
  it('recognizes and sorts headers whose custom group value is undefined', () => {
    const source = [{ name: 'Alice' }, { name: 'Ben', team: 'B' }];
    const projection = gatherGroupingProjection(source, [0, 1], ['team'], {
      expandedAll: true,
      getGroupValue: (model, prop) => model[prop],
    });

    expect(isGrouping(projection.syntheticRows.get(-2))).toBe(true);
    expect(isGrouping(source[0])).toBe(false);
    expect(isGrouping()).toBe(false);
    expect(gatherGroupedRowIndexes(
      source, [1, 0], projection.proxyItems, projection.syntheticRows,
    )).toEqual([-3, 1, -2, 0]);
  });

  it('retains source slots and repeated references without writing metadata', () => {
    const duplicate = Object.freeze({ team: 'A', value: 1 });
    const source = Object.freeze<DataType[]>([duplicate, { team: 'B', value: 1 }, duplicate]);
    const projection = gatherGroupingProjection(source, [2, 1, 0], ['team'], {
      expandedAll: true,
    });
    expect(projection.proxyItems).toEqual([-2, 2, 0, -3, 1]);
    expect(projection.syntheticRows.size).toBe(2);
    expect(projection.trimmed).toEqual({});
    expect(resolvePhysicalItem(source, 2, projection.syntheticRows)).toBe(duplicate);
    expect(resolvePhysicalItem(source, 0, projection.syntheticRows)).toBe(duplicate);
    expect(isGrouping(resolvePhysicalItem(source, -2, projection.syntheticRows))).toBe(true);
    expect(resolvePhysicalItem(source, -1, projection.syntheticRows)).toBeUndefined();
    expect(resolvePhysicalItem(source, -99, projection.syntheticRows)).toBeUndefined();
    expect(source).toEqual([duplicate, { team: 'B', value: 1 }, duplicate]);
    expect(Object.hasOwn(duplicate, GROUP_ORIGINAL_INDEX)).toBe(false);
  });

  const cases: { props: ColumnProp[]; options: ExpandedOptions }[] = [
    { props: ['team'], options: { expandedAll: true } },
    { props: ['team'], options: { expandedAll: false } },
    { props: ['team', 'role'], options: { prevExpanded: { A: true, 'A,Dev': true } } },
    { props: ['team', 'role'], options: { expandedAll: true, emptyGroupValue: 'Missing' } },
    {
      props: ['team', 'role'],
      options: {
        expandedAll: true,
        getGroupValue: (model, prop) => String(model[prop] ?? '').toUpperCase(),
      },
    },
    {
      props: ['team', 'role'],
      options: {
        expandedAll: true,
        emptyGroupValue: 'Default resolver only',
        getGroupValue: (model, prop) => model[prop],
      },
    },
  ];

  it.each(cases)('matches legacy group models, ordering and expansion: %j', ({ props, options }) => {
    const source: DataType[] = [
      { team: 'A', role: 'Dev', value: 1 },
      { team: 'B', role: 'QA', value: 2 },
      { team: 'A', role: 'QA', value: 3 },
      { team: null, role: 'Dev', value: 4 },
      { team: 'A', role: 'Dev', value: 1 },
    ];
    const order = [4, 1, 3, 2, 0];
    const legacy = gatherGrouping(order.map(index => source[index]), props, options);
    const projection = gatherGroupingProjection(source, order, props, options);

    const withoutLegacyIndex = (model: DataType) => {
      const copy = { ...model };
      delete copy[GROUP_ORIGINAL_INDEX];
      return copy;
    };

    expect(projection.depth).toBe(legacy.depth);
    expect(projection.proxyItems.map(index => resolvePhysicalItem(source, index, projection.syntheticRows)))
      .toEqual(legacy.sourceWithGroups.map(withoutLegacyIndex));
    expect(projection.proxyItems.map(index => !!projection.trimmed[index]))
      .toEqual(legacy.sourceWithGroups.map((_, index) => !!legacy.trimmed[index]));
    expect(projection.proxyItems.filter(index => index >= 0).sort((a, b) => a - b))
      .toEqual([0, 1, 2, 3, 4]);
  });

  it('matches legacy grouping across deterministic randomized source orders', () => {
    let seed = 0xa3c7c28b;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const pick = <T>(values: readonly T[]): T =>
      values[Math.floor(random() * values.length)];
    const keys = ['A', 'B', 'C', null, '', 0, 1, false, 'A,B'];

    for (let iteration = 0; iteration < 200; iteration++) {
      const source: DataType[] = Array.from(
        { length: Math.floor(random() * 80) },
        (_, id) => ({
          id,
          team: pick(keys),
          role: pick(keys),
          bucket: pick(keys),
        }),
      );
      if (source.length > 3) source[3] = source[0];
      source.forEach(row => Object.freeze(row));
      Object.freeze(source);
      const order = source.map((_, index) => index);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const props = pick<ColumnProp[]>([
        ['team'],
        ['team', 'role'],
        ['team', 'role', 'bucket'],
      ]);
      const options: ExpandedOptions = {
        expandedAll: random() > 0.5,
        prevExpanded: { A: true, 'A,B': true, 'B,C': true },
        emptyGroupValue: 'Missing',
      };
      if (iteration % 3 === 0) {
        options.getGroupValue = (row, prop) =>
          String(row[prop] ?? '').toUpperCase();
      }

      const legacy = gatherGrouping(order.map(index => source[index]), props, options);
      const projection = gatherGroupingProjection(source, order, props, options);
      const legacyModels = legacy.sourceWithGroups.map(row => {
        const copy = { ...row };
        delete copy[GROUP_ORIGINAL_INDEX];
        return copy;
      });

      expect(projection.proxyItems.map(index =>
        resolvePhysicalItem(source, index, projection.syntheticRows),
      )).toEqual(legacyModels);
      expect(projection.proxyItems.map(index => !!projection.trimmed[index]))
        .toEqual(legacy.sourceWithGroups.map((_, index) => !!legacy.trimmed[index]));
      expect(projection.proxyItems.filter(index => index >= 0).sort((a, b) => a - b))
        .toEqual(source.map((_, index) => index));
      expect(new Set(projection.proxyItems).size).toBe(projection.proxyItems.length);
      expect(projection.proxyItems).not.toContain(-1);
    }
  });

  it('combines group and custom trim layers without changing physical source indexes', () => {
    const source = [{ team: 'A' }, { team: 'B' }, { team: 'A' }];
    const projection = gatherGroupingProjection(source, [0, 1, 2], ['team'], {
      prevExpanded: { B: true },
    });
    expect(getVisibleItems(projection.proxyItems, { grouping: projection.trimmed }))
      .toEqual([-2, -3, 1]);
    expect(getVisibleItems(projection.proxyItems, {
      grouping: projection.trimmed,
      custom: { 1: true },
    })).toEqual([-2, -3]);
  });

  it('returns a flat projection when grouping is cleared and handles empty sources', () => {
    const source = [{ team: 'A' }, { team: 'B' }];
    const flat = gatherGroupingProjection(source, [1, 0], []);
    expect(flat.proxyItems).toEqual([1, 0]);
    expect(flat.syntheticRows.size).toBe(0);
    const empty = gatherGroupingProjection([], [], ['team']);
    expect(empty.proxyItems).toEqual([]);
    expect(empty.syntheticRows.size).toBe(0);
  });

  it('plans a large group without cloning leaf models or spreading leaf arrays', () => {
    const count = 150000;
    const source = Array.from({ length: count }, (_, id) => ({ team: 'A', id }));
    const projection = gatherGroupingProjection(source, source.map((_, index) => index), ['team'], {
      expandedAll: true,
    });
    expect(projection.syntheticRows.size).toBe(1);
    expect(projection.proxyItems).toHaveLength(count + 1);
    expect(projection.proxyItems[count]).toBe(count - 1);
    expect(resolvePhysicalItem(source, count - 1, projection.syntheticRows)).toBe(source[count - 1]);
  });
});
