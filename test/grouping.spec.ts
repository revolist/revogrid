import type { DataType } from '../src';
import {
  GROUP_EXPAND_EVENT,
  GROUP_DEPTH,
  GROUP_EXPANDED,
  GROUP_ORIGINAL_INDEX,
  PSEUDO_GROUP_ITEM_ID,
  PSEUDO_GROUP_ITEM,
  PSEUDO_GROUP_ITEM_VALUE,
} from '../src/plugins/groupingRow/grouping.const';
import {
  doCollapse,
  doExpand,
} from '../src/plugins/groupingRow/grouping.row.expand.service';
import { GroupingRowPlugin } from '../src/plugins/groupingRow/grouping.row.plugin';
import { FILTER_TRIMMED_TYPE } from '../src/plugins/filter/filter.plugin';
import {
  gatherGrouping,
  getSource,
  isGrouping,
  measureEqualDepth,
} from '../src/plugins/groupingRow/grouping.service';
import { gatherGroupedRowIndexes } from '../src/plugins/groupingRow/grouping.sorting.service';
import {
  filterOutEmptyGroupRows,
  filterOutEmptyGroups,
  processDoubleConversionTrimmed,
  TRIMMED_GROUPING,
} from '../src/plugins/groupingRow/grouping.trimmed.service';

function groupRow(
  name: string,
  depth: number,
  expanded = false,
  path: string[] = [name],
): DataType {
  return {
    [PSEUDO_GROUP_ITEM]: name,
    [GROUP_DEPTH]: depth,
    [GROUP_EXPANDED]: expanded,
    [PSEUDO_GROUP_ITEM_ID]: JSON.stringify(path),
    [PSEUDO_GROUP_ITEM_VALUE]: path.join(','),
  };
}

describe('row grouping', () => {
  function createGroupingPlugin(source: DataType[]) {
    const state = {
      source,
      proxyItems: source.map((_, index) => index),
      items: source.map((_, index) => index),
      trimmed: {} as Record<string, Record<number, boolean>>,
      groupingDepth: 0,
      groups: {},
      groupingCustomRenderer: undefined,
      groupingCellRenderer: undefined,
      rowDefinitions: [] as Array<{
        type: 'rgRow';
        index: number;
        size: number;
      }>,
    };
    const store = {
      get: (key: keyof typeof state) => state[key],
      set: (key: keyof typeof state, value: any) => {
        (state as any)[key] = value;
      },
    };
    const revogrid = Object.assign(document.createElement('revo-grid'), {
      disableVirtualY: false,
      source,
      grouping: {
        props: ['team'],
        expandedAll: true,
      },
      addTrimmed: jest.fn((trimmed: Record<number, boolean>, type: string) => {
        state.trimmed = {
          ...state.trimmed,
          [type]: trimmed,
        };
        state.items = state.proxyItems.filter(index => {
          return !Object.values(state.trimmed).some(trim => trim?.[index]);
        });
      }),
      clearFocus: jest.fn(),
    }) as unknown as HTMLRevoGridElement;
    const providers = {
      data: {
        stores: {
          rgRow: { store },
        },
        setData: jest.fn((nextSource: DataType[]) => {
          state.source = nextSource;
          state.proxyItems = nextSource.map((_, index) => index);
          state.items = [...state.proxyItems];
        }),
        setGrouping: jest.fn(
          ({
          depth,
          customRenderer,
          cellRenderer,
        }: {
          depth: number;
          customRenderer?: (...args: any[]) => any;
          cellRenderer?: (...args: any[]) => any;
        }) => {
          state.groupingDepth = depth;
          state.groupingCustomRenderer = customRenderer;
          state.groupingCellRenderer = cellRenderer;
          },
        ),
      },
      column: {
        getColumns: jest.fn(() => [{ prop: 'name' }, { prop: 'team' }]),
        refreshByType: jest.fn(),
      },
      plugins: {
        getByClass: jest.fn(() => undefined),
      },
      dimension: {
        getRowDefinitions: jest.fn(() => state.rowDefinitions),
        setRowDefinitions: jest.fn(definitions => {
          state.rowDefinitions = definitions;
        }),
      },
    };

    return {
      plugin: new GroupingRowPlugin(revogrid, providers as any),
      providers,
      revogrid,
      state,
    };
  }

  describe('original source occurrences', () => {
    it('preserves physical indexes through reordered duplicate rows and regrouping', () => {
      const duplicate = { team: 'A', bucket: 'all' };
      const source = [duplicate, { team: 'B', bucket: 'all' }, duplicate];
      const { plugin, state, revogrid } = createGroupingPlugin(source);
      state.proxyItems = [2, 1, 0];
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      plugin.setGrouping({ props: ['bucket'], expandedAll: true });
      const rows = state.source.flatMap((row, index) =>
        isGrouping(row) ? [] : [{ row, index }],
      );
      expect(
        rows.map(({ row, index }) => plugin.getGroupedSourceIndex(row, index)),
      ).toEqual([2, 0, 1]);
      expect(rows.map(({ row }) => row[GROUP_ORIGINAL_INDEX])).toEqual([
        2, 0, 1,
      ]);
      Object.assign(rows[0].row, rows[2].row);
      expect(plugin.getGroupedSourceIndex(rows[0].row, rows[0].index)).toBe(2);
      expect(
        source.every(row => Object.getOwnPropertySymbols(row).length === 0),
      ).toBe(true);
      plugin.setGrouping({ props: [] });
      expect(
        state.source.map((row, index) =>
          plugin.getGroupedSourceIndex(row, index),
        ),
      ).toEqual([2, 0, 1]);
      revogrid.source = [...source];
      expect(plugin.getGroupedSourceIndex(state.source[0], 0)).toBeUndefined();
      revogrid.dispatchEvent(
        new CustomEvent('beforesourceset', {
          detail: { type: 'rgRow', source: revogrid.source },
        }),
      );
      expect((plugin as any).sourceIdentity.hasOrigin(source)).toBe(false);
    });

    it('keeps regrouping remaps local while publishing stable authored indexes', () => {
      const rows = [
        { team: 'A', bucket: 'all' },
        { team: 'A', bucket: 'all' },
        { team: 'B', bucket: 'all' },
      ];
      const grouped = gatherGrouping(
        rows,
        ['bucket'],
        { expandedAll: true },
        [0, 2, 1],
      );
      expect(grouped.oldNewIndexMap).toEqual({ 0: 1, 1: 2, 2: 3 });
      expect(grouped.sourceWithGroups.slice(1).map(
        row => row[GROUP_ORIGINAL_INDEX],
      )).toEqual([0, 2, 1]);
      expect(grouped.sourceOccurrences).toEqual([-1, 0, 2, 1]);
    });

    it('withholds identity for a source with custom filter ordering', () => {
      const source = [{ team: 'A' }, { team: 'B' }];
      const { plugin, state, revogrid } = createGroupingPlugin(source);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      const replacement = [{ team: 'A' }, { team: 'B' }];
      Object.defineProperty(replacement, 'filter', {
        value: () => [...replacement].reverse(),
      });
      revogrid.source = replacement;
      const event = { source: replacement };
      (plugin as any).onDataSet(event);
      state.source = event.source;
      const index = state.source.findIndex(row => !isGrouping(row));
      expect(
        plugin.getGroupedSourceIndex(state.source[index], index),
      ).toBeUndefined();
    });

    it('does not invoke a source slot getter while resolving provenance', () => {
      const record = { team: 'A' };
      const source = [record];
      let reads = 0;
      Object.defineProperty(source, 0, {
        configurable: true,
        get: () => {
          reads++;
          return record;
        },
      });
      const { plugin, state } = createGroupingPlugin(source);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      const index = state.source.findIndex(row => !isGrouping(row));
      const before = reads;
      expect(
        plugin.getGroupedSourceIndex(state.source[index], index),
      ).toBeNull();
      expect(reads).toBe(before);
    });

    it('does not trust mutated original and previously retained store arrays', () => {
      const source = [{ team: 'A' }, { team: 'B' }];
      const { plugin, state } = createGroupingPlugin(source);
      state.source = [...source];
      const retained = state.source;
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      const position = state.source.findIndex(
        row => !isGrouping(row) && row.team === 'A',
      );
      const replacement = { team: 'C' };
      source[0] = replacement;
      retained[0] = replacement;
      expect(
        plugin.getGroupedSourceIndex(state.source[position], position),
      ).toBeNull();
    });

    it('releases prior provenance when grouped source becomes empty', () => {
      const source = [{ team: 'A' }];
      const { plugin, revogrid } = createGroupingPlugin(source);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      expect((plugin as any).sourceIdentity.hasOrigin(source)).toBe(true);
      revogrid.source = [];
      revogrid.dispatchEvent(
        new CustomEvent('beforesourceset', {
          detail: { type: 'rgRow', source: [] },
        }),
      );
      expect((plugin as any).sourceIdentity.hasOrigin(source)).toBe(false);
    });

    it('does not associate old rows with a source replaced by a grouping callback', () => {
      const source = [{ team: 'A' }, { team: 'B' }];
      const { plugin, state, revogrid } = createGroupingPlugin(source);
      const replacement = [{ team: 'C' }, { team: 'D' }];
      plugin.setGrouping({
        props: ['team'],
        expandedAll: true,
        getGroupValue: (row, prop) => {
          revogrid.source = replacement;
          return row[prop];
        },
      });
      const index = state.source.findIndex(row => !isGrouping(row));
      expect(
        plugin.getGroupedSourceIndex(state.source[index], index),
      ).toBeUndefined();
    });

    it('restarts identity when a grouped clone is supplied as a new source', () => {
      const source = [{ team: 'A' }, { team: 'B' }];
      const { plugin, state, revogrid } = createGroupingPlugin(source);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      const oldClone = state.source.find(
        row => !isGrouping(row) && row.team === 'B',
      )!;
      const replacement = [oldClone, { team: 'C' }];
      revogrid.source = replacement;
      const event = { source: replacement };
      (plugin as any).onDataSet(event);
      state.source = event.source;
      const cloneIndex = state.source.findIndex(
        row => !isGrouping(row) && row.team === 'B',
      );
      expect(
        plugin.getGroupedSourceIndex(state.source[cloneIndex], cloneIndex),
      ).toBe(0);
    });

    it('withholds identity if a later source event handler rearranges grouped models', () => {
      const source = [{ team: 'A' }, { team: 'B' }];
      const { plugin, state, revogrid } = createGroupingPlugin(source);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      const replacement = [{ team: 'A' }, { team: 'B' }];
      revogrid.source = replacement;
      const event = { source: replacement };
      (plugin as any).onDataSet(event);
      const indexes = event.source.flatMap((row, index) =>
        isGrouping(row) ? [] : [index],
      );
      [event.source[indexes[0]], event.source[indexes[1]]] = [
        event.source[indexes[1]],
        event.source[indexes[0]],
      ];
      state.source = event.source;
      expect(
        plugin.getGroupedSourceIndex(state.source[indexes[0]], indexes[0]),
      ).toBeNull();
      expect(
        plugin.getGroupedSourceIndex(state.source[indexes[1]], indexes[1]),
      ).toBeNull();
    });
  });

  describe('large groups and bulk expansion', () => {
    const count = 220000;
    it('flattens a large leaf without exceeding the argument limit', () => {
      const rows = Array.from({ length: count }, (_, id) => ({ id, team: 'North' }));
      const result = gatherGrouping(rows, ['team'], { expandedAll: false });
      expect(result.sourceWithGroups).toHaveLength(count + 1);
      expect(result.sourceWithGroups[count].id).toBe(count - 1);
      expect(result.oldNewIndexMap[count - 1]).toBe(count);
      expect(result.trimmed[count]).toBe(true);
      expect(rows[0]).toEqual({ id: 0, team: 'North' });
    });
    it('flattens a large nested subtree and preserves its index mapping', () => {
      const rows = Array.from({ length: count }, (_, id) => ({ id, team: 'North', bucket: id % 10 }));
      const result = gatherGrouping(rows, ['team', 'bucket'], { expandedAll: true });
      expect(result.sourceWithGroups).toHaveLength(count + 11);
      expect(result.sourceWithGroups[result.oldNewIndexMap[count - 1]].id).toBe(count - 1);
      expect(result.trimmed).toEqual({});
    });
    it('expands a large group and restores sorted data indexes without argument spreading', () => {
      const source = [groupRow('North', 0), ...Array.from({ length: count }, (_, id) => ({ id }))];
      const items = Array.from({ length: count + 1 }, (_, index) => index);
      expect(doExpand(0, source, [0]).items).toEqual(items);
      const sorted = gatherGroupedRowIndexes(source, items.slice(1).reverse());
      expect(sorted).toHaveLength(count + 1);
      expect(sorted?.slice(0, 3)).toEqual([0, count, count - 1]);
    });
    it('toggles all groups without rebuilding source, proxy order or row definitions', () => {
      const { plugin, providers, revogrid, state } = createGroupingPlugin([
        { name: 'Alice', team: 'North', role: 'Dev' },
        { name: 'Ben', team: 'North', role: 'QA' },
        { name: 'Cara', team: 'South', role: 'Dev' },
      ]);
      plugin.setGrouping({ props: ['team', 'role'], expandedAll: true });
      const source = state.source;
      state.proxyItems = [5, 6, 7, 0, 3, 4, 1, 2];
      const proxy = state.proxyItems;
      state.trimmed.filter = { 2: true };
      state.trimmed.custom = { 4: true };
      state.rowDefinitions = [{ type: 'rgRow', index: 1, size: 48 }];
      const definitions = state.rowDefinitions;
      providers.data.setData.mockClear();
      providers.dimension.setRowDefinitions.mockClear();
      plugin.setAllGroupsExpanded(false);
      expect(state.source).toBe(source);
      expect(state.proxyItems).toBe(proxy);
      expect(state.items).toEqual([5, 0]);
      expect(state.source.filter(isGrouping).every(row => !row[GROUP_EXPANDED])).toBe(true);
      plugin.setAllGroupsExpanded(true);
      expect(state.items).toEqual(proxy.filter(index => index !== 2 && index !== 4));
      expect(state.source.filter(isGrouping).every(row => row[GROUP_EXPANDED])).toBe(true);
      expect(state.rowDefinitions).toBe(definitions);
      expect(providers.data.setData).not.toHaveBeenCalled();
      expect(providers.dimension.setRowDefinitions).not.toHaveBeenCalled();
      expect(revogrid.clearFocus).toHaveBeenCalledTimes(1);
      plugin.setAllGroupsExpanded(false);
      const detail = { type: 'rgRow', source: [{ name: 'New', team: 'West', role: 'Dev' }] };
      revogrid.dispatchEvent(new CustomEvent('beforesourceset', { detail }));
      expect(detail.source.filter(isGrouping).every(row => !row[GROUP_EXPANDED])).toBe(true);
      expect(state.trimmed.grouping[1]).toBe(true);
      expect(state.trimmed.grouping[2]).toBe(true);
    });
    it('ignores bulk expansion on an ungrouped source', () => {
      const { plugin, providers, revogrid, state } = createGroupingPlugin([{ name: 'Alice' }]);
      const source = state.source;
      plugin.setAllGroupsExpanded(false);
      expect(state.source).toBe(source);
      expect(revogrid.addTrimmed).not.toHaveBeenCalled();
      expect(providers.data.setData).not.toHaveBeenCalled();
    });
  });

  describe('gatherGrouping', () => {
    it('keeps defined falsy group keys and renders nullish keys as empty labels', () => {
      const { sourceWithGroups } = gatherGrouping(
        [
          { id: 1 },
          { id: 2, key: null },
          { id: 3, key: 0 },
          { id: 4, key: false },
        ],
        ['key'],
        { expandedAll: true },
      );
      const groupRows = sourceWithGroups.filter(isGrouping);

      expect(groupRows.map(row => row[PSEUDO_GROUP_ITEM])).toEqual([
        '',
        0,
        false,
      ]);
      expect(groupRows.map(row => row.key)).toEqual(['', 0, false]);
    });

    it('uses the configured empty group value for nullish keys', () => {
      const { sourceWithGroups } = gatherGrouping(
        [
          { id: 1 },
          { id: 2, key: null },
          { id: 3, key: 0 },
          { id: 4, key: false },
        ],
        ['key'],
        {
          expandedAll: true,
          emptyGroupValue: '(empty)',
        },
      );
      const groupRows = sourceWithGroups.filter(isGrouping);

      expect(groupRows.map(row => row[PSEUDO_GROUP_ITEM])).toEqual([
        '(empty)',
        0,
        false,
      ]);
      expect(groupRows.map(row => row.key)).toEqual(['(empty)', 0, false]);
    });

    it('keeps custom group value resolution ahead of the empty value fallback', () => {
      const { sourceWithGroups } = gatherGrouping(
        [{ id: 1 }],
        ['key'],
        {
          expandedAll: true,
          emptyGroupValue: '(empty)',
          getGroupValue: () => 'custom',
        },
      );
      const groupRows = sourceWithGroups.filter(isGrouping);

      expect(groupRows.map(row => row[PSEUDO_GROUP_ITEM])).toEqual(['custom']);
      expect(groupRows.map(row => row.key)).toEqual(['custom']);
    });

    it('creates collapsed groups and trims child data rows', () => {
      const { sourceWithGroups, trimmed, depth } = gatherGrouping(
        [
          { name: 'Alice', team: 'North' },
          { name: 'Ben', team: 'North' },
          { name: 'Cara', team: 'South' },
        ],
        ['team'],
        { expandedAll: false },
      );

      expect(depth).toBe(1);
      expect(sourceWithGroups.map(row => row[PSEUDO_GROUP_ITEM] ?? row.name)).toEqual([
        'North',
        'Alice',
        'Ben',
        'South',
        'Cara',
      ]);
      expect(sourceWithGroups[0][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[3][GROUP_EXPANDED]).toBe(false);
      expect(trimmed).toEqual({
        1: true,
        2: true,
        4: true,
      });
    });

    it('creates nested expanded groups with original-to-grouped row indexes', () => {
      const { sourceWithGroups, trimmed, oldNewIndexMap, depth } = gatherGrouping(
        [
          { name: 'Alice', region: 'Europe', team: 'North' },
          { name: 'Ben', region: 'Europe', team: 'North' },
          { name: 'Cara', region: 'Europe', team: 'South' },
          { name: 'Dan', region: 'Asia', team: 'East' },
        ],
        ['region', 'team'],
        { expandedAll: true },
      );

      expect(depth).toBe(2);
      expect(sourceWithGroups.map(row => row[PSEUDO_GROUP_ITEM] ?? row.name)).toEqual([
        'Europe',
        'North',
        'Alice',
        'Ben',
        'South',
        'Cara',
        'Asia',
        'East',
        'Dan',
      ]);
      expect(sourceWithGroups.map(row => row[GROUP_DEPTH]).filter(depth => typeof depth === 'number')).toEqual([
        0,
        1,
        1,
        0,
        1,
      ]);
      expect(sourceWithGroups[1][PSEUDO_GROUP_ITEM_VALUE]).toBe('Europe,North');
      expect(sourceWithGroups[7][PSEUDO_GROUP_ITEM_ID]).toBe(JSON.stringify(['Asia', 'East']));
      expect(trimmed).toEqual({});
      expect(oldNewIndexMap).toEqual({
        0: 2,
        1: 3,
        2: 5,
        3: 8,
      });
    });

    it('uses previous expanded paths when regrouping', () => {
      const { sourceWithGroups, trimmed } = gatherGrouping(
        [
          { name: 'Alice', region: 'Europe', team: 'North' },
          { name: 'Ben', region: 'Europe', team: 'South' },
          { name: 'Cara', region: 'Asia', team: 'East' },
        ],
        ['region', 'team'],
        {
          expandedAll: false,
          prevExpanded: {
            Europe: true,
            'Europe,North': true,
          },
        },
      );

      expect(sourceWithGroups.map(row => row[PSEUDO_GROUP_ITEM] ?? row.name)).toEqual([
        'Europe',
        'North',
        'Alice',
        'South',
        'Ben',
        'Asia',
        'East',
        'Cara',
      ]);
      expect(sourceWithGroups[0][GROUP_EXPANDED]).toBe(true);
      expect(sourceWithGroups[1][GROUP_EXPANDED]).toBe(true);
      expect(sourceWithGroups[3][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[5][GROUP_EXPANDED]).toBe(false);
      expect(trimmed).toEqual({
        4: true,
        6: true,
        7: true,
      });
    });

    it('skips unloaded nullish rows while grouping loaded rows', () => {
      const { sourceWithGroups, oldNewIndexMap, depth } = gatherGrouping(
        [
          { name: 'Alice', team: 'North' },
          undefined as unknown as DataType,
          { name: 'Ben', team: 'South' },
          null as unknown as DataType,
        ],
        ['team'],
        { expandedAll: true },
      );

      expect(depth).toBe(1);
      expect(sourceWithGroups.map(row => row[PSEUDO_GROUP_ITEM] ?? row.name)).toEqual([
        'North',
        'Alice',
        'South',
        'Ben',
      ]);
      expect(oldNewIndexMap).toEqual({
        0: 1,
        2: 3,
      });
    });
  });

  describe('getSource', () => {
    it('removes group rows and preserves expanded paths with physical-to-data indexes', () => {
      const source = [
        groupRow('North', 0, true),
        { name: 'Alice' },
        { name: 'Ben' },
        groupRow('South', 0, false),
        { name: 'Cara' },
      ];

      const result = getSource(source, [0, 1, 2, 3, 4], true);

      expect(result.source).toEqual([
        { name: 'Alice' },
        { name: 'Ben' },
        { name: 'Cara' },
      ]);
      expect(result.prevExpanded).toEqual({
        North: true,
      });
      expect(result.oldNewIndexes).toEqual({
        1: 0,
        2: 1,
        4: 2,
      });
    });

    it('keeps proxy item order when grouping is not stripped', () => {
      const source = [
        groupRow('North', 0, true),
        { name: 'Alice' },
        { name: 'Ben' },
      ];

      const result = getSource(source, [2, 0], false);

      expect(result.source).toEqual([
        { name: 'Ben' },
        source[0],
      ]);
      expect(result.prevExpanded).toEqual({});
      expect(result.oldNewIndexes).toEqual({});
    });

    it('skips unloaded nullish rows when stripping grouping rows', () => {
      const source = [
        groupRow('North', 0, true),
        { name: 'Alice' },
        undefined as unknown as DataType,
        { name: 'Ben' },
        null as unknown as DataType,
      ];

      const result = getSource(source, [0, 1, 2, 3, 4], true);

      expect(result.source).toEqual([
        { name: 'Alice' },
        { name: 'Ben' },
      ]);
      expect(result.prevExpanded).toEqual({
        North: true,
      });
      expect(result.oldNewIndexes).toEqual({
        1: 0,
        3: 1,
      });
    });
  });

  describe('gatherGroupedRowIndexes', () => {
    it('places sorted rows under their existing group headers', () => {
      const { sourceWithGroups } = gatherGrouping(
        [
          { name: 'Charlie', team: 'North' },
          { name: 'Alice', team: 'North' },
          { name: 'Dan', team: 'South' },
          { name: 'Ben', team: 'South' },
        ],
        ['team'],
        { expandedAll: true },
      );

      expect(gatherGroupedRowIndexes(sourceWithGroups, [2, 5, 1, 4])).toEqual([
        0,
        2,
        1,
        3,
        5,
        4,
      ]);
      expect(gatherGroupedRowIndexes(sourceWithGroups, [4, 1, 5, 2])).toEqual([
        3,
        4,
        5,
        0,
        1,
        2,
      ]);
    });

    it('keeps nested group headers attached to sorted descendants', () => {
      const { sourceWithGroups } = gatherGrouping(
        [
          { name: 'Alice', region: 'Europe', team: 'North' },
          { name: 'Ben', region: 'Europe', team: 'North' },
          { name: 'Cara', region: 'Europe', team: 'South' },
          { name: 'Dan', region: 'Asia', team: 'East' },
        ],
        ['region', 'team'],
        { expandedAll: true },
      );

      expect(gatherGroupedRowIndexes(sourceWithGroups, [8, 5, 3, 2])).toEqual([
        6,
        7,
        8,
        0,
        4,
        5,
        1,
        3,
        2,
      ]);
    });
  });

  describe('processDoubleConversionTrimmed', () => {
    it('remaps converted trims and drops unmapped group row indexes', () => {
      const trimmed = processDoubleConversionTrimmed(
        {
          filter: {
            0: true,
            1: true,
            5: true,
          },
          external: {
            2: false,
            3: true,
          },
          [TRIMMED_GROUPING]: {
            4: true,
          },
        },
        {
          1: 10,
          3: 30,
        },
      );

      expect(trimmed).toEqual({
        filter: {
          10: true,
        },
        external: {
          30: true,
        },
      });
    });

    it('applies two-level conversion when rows are ungrouped and regrouped', () => {
      const trimmed = processDoubleConversionTrimmed(
        {
          filter: {
            2: true,
            5: true,
            6: true,
            7: true,
          },
        },
        {
          2: 0,
          5: 2,
          7: 3,
        },
        {
          0: 1,
          2: 4,
        },
      );

      expect(trimmed).toEqual({
        filter: {
          1: true,
          4: true,
        },
      });
    });

    it('uses the second map directly and clears stale trim types when the first map has no match', () => {
      const trimmed = processDoubleConversionTrimmed(
        {
          filter: {
            0: true,
            1: true,
            2: true,
            4: true,
          },
          external: {
            0: true,
          },
        },
        {},
        {
          1: 0,
          2: 1,
          4: 2,
        },
      );

      expect(trimmed).toEqual({
        filter: {
          0: true,
          1: true,
          2: true,
        },
        external: {},
      });
    });
  });

  describe('filterOutEmptyGroupRows', () => {
    it('hides collapsed group rows without matching child data rows', () => {
      const trimmed = filterOutEmptyGroupRows(
        [
          groupRow('North', 0),
          { name: 'Alice' },
          { name: 'Ben' },
          groupRow('South', 0),
          { name: 'Cara' },
        ],
        {
          1: true,
          2: true,
        },
      );

      expect(trimmed).toEqual({
        0: true,
        1: true,
        2: true,
      });
    });

    it('keeps parent groups visible when a nested branch has matching data rows', () => {
      const trimmed = filterOutEmptyGroupRows(
        [
          groupRow('Europe', 0),
          groupRow('North', 1),
          { name: 'Alice' },
          groupRow('South', 1),
          { name: 'Cara' },
        ],
        {
          2: true,
        },
      );

      expect(trimmed).toEqual({
        2: true,
        1: true,
      });
    });

    it('removes stale group-row trims when a group has a visible child again', () => {
      const trimmed = filterOutEmptyGroupRows(
        [
          groupRow('North', 0),
          { name: 'Alice' },
          groupRow('South', 0),
          { name: 'Cara' },
        ],
        {
          0: true,
          1: true,
          2: true,
        },
      );

      expect(trimmed).toEqual({
        0: true,
        1: true,
      });
    });

    it('keeps malformed group rows hidden when group depth is missing', () => {
      const trimmed = filterOutEmptyGroupRows(
        [
          {
            [PSEUDO_GROUP_ITEM]: 'North',
          },
          { name: 'Alice' },
        ],
        {
          0: true,
        },
      );

      expect(trimmed).toEqual({
        0: true,
      });
    });
  });

  describe('filterOutEmptyGroups', () => {
    it('hides groups when all mapped children are trimmed', () => {
      const trimmed = filterOutEmptyGroups(
        {
          filter: {
            1: true,
            2: true,
          },
          external: {
            4: true,
          },
        },
        {
          0: [1, 2],
          3: [4, 5],
        },
      );

      expect(trimmed).toEqual({
        0: true,
      });
    });

    it('keeps groups visible when each group has at least one untrimmed child', () => {
      const trimmed = filterOutEmptyGroups(
        {
          filter: {
            1: true,
            4: true,
          },
          external: {
            2: false,
            5: false,
          },
        },
        {
          0: [1, 2],
          3: [4, 5],
        },
      );

      expect(trimmed).toEqual({});
    });

    it('keeps a group visible when a child is explicitly untrimmed in another trim map', () => {
      const trimmed = filterOutEmptyGroups(
        {
          filter: {
            1: true,
          },
          external: {
            1: false,
            2: false,
          },
        },
        {
          0: [1, 2],
        },
      );

      expect(trimmed).toEqual({});
    });
  });

  describe('expand and collapse helpers', () => {
    it('collapses only the selected group branch and marks descendants trimmed', () => {
      const { sourceWithGroups } = gatherGrouping(
        [
          { name: 'Alice', region: 'Europe', team: 'North' },
          { name: 'Ben', region: 'Europe', team: 'North' },
          { name: 'Cara', region: 'Europe', team: 'South' },
          { name: 'Dan', region: 'Asia', team: 'East' },
        ],
        ['region', 'team'],
        { expandedAll: true },
      );

      const { trimmed } = doCollapse(0, sourceWithGroups);

      expect(trimmed).toEqual({
        1: true,
        2: true,
        3: true,
        4: true,
        5: true,
      });
      expect(sourceWithGroups[0][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[1][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[4][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[6][GROUP_EXPANDED]).toBe(true);
    });

    it('expands a collapsed nested branch and inserts visible row indexes after the group', () => {
      const { sourceWithGroups } = gatherGrouping(
        [
          { name: 'Alice', region: 'Europe', team: 'North' },
          { name: 'Ben', region: 'Europe', team: 'North' },
          { name: 'Cara', region: 'Europe', team: 'South' },
        ],
        ['region', 'team'],
        {
          expandedAll: false,
          prevExpanded: {
            Europe: true,
          },
        },
      );

      const { trimmed, items } = doExpand(1, sourceWithGroups, [0, 1, 4]);

      expect(trimmed).toEqual({
        2: false,
        3: false,
      });
      expect(items).toEqual([0, 1, 2, 3, 4]);
      expect(sourceWithGroups[1][GROUP_EXPANDED]).toBe(true);
    });
  });

  describe('sorting integration', () => {
    it('remaps group-header and child row definitions by their identities', () => {
      const { plugin, state } = createGroupingPlugin([
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'North' },
        { name: 'Cara', team: 'South' },
      ]);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      state.rowDefinitions = [
        { type: 'rgRow', index: 0, size: 48 },
        { type: 'rgRow', index: 1, size: 60 },
      ];

      plugin.setGrouping({ props: ['team'], expandedAll: true });

      expect(state.rowDefinitions).toEqual([
        { type: 'rgRow', index: 0, size: 48 },
        { type: 'rgRow', index: 1, size: 60 },
      ]);
    });
    it('builds grouping from physical order when the current proxy is sorted', () => {
      const { plugin, providers, state } = createGroupingPlugin([
        { name: 'Charlie', team: 'North' },
        { name: 'Alice', team: 'North' },
        { name: 'Dan', team: 'South' },
        { name: 'Ben', team: 'South' },
      ]);
      state.proxyItems = [2, 0, 3, 1];
      providers.plugins.getByClass.mockReturnValue({
        sorting: { name: 'asc' },
        sortingPromise: null,
        reapplySorting: jest.fn(),
      });

      plugin.setGrouping({ props: ['team'], expandedAll: true });

      expect(
        state.source.filter(row => !isGrouping(row)).map(row => row.name),
      ).toEqual(['Charlie', 'Alice', 'Dan', 'Ben']);
    });

    it('reapplies active sorting after rebuilding the grouped source', () => {
      const { plugin, providers, state } = createGroupingPlugin([
        { name: 'Charlie', team: 'North' },
        { name: 'Alice', team: 'North' },
      ]);
      state.proxyItems = [1, 0];
      const sortingPlugin = {
        sorting: { name: 'asc' },
        sortingPromise: null,
        reapplySorting: jest.fn(),
      };
      providers.plugins.getByClass.mockReturnValue(sortingPlugin);

      plugin.setGrouping({ props: ['team'], expandedAll: true });

      expect(sortingPlugin.reapplySorting).toHaveBeenCalledTimes(1);
    });

    it('uses physical order while clearing sorting is still pending', () => {
      const { plugin, providers, state } = createGroupingPlugin([
        { name: 'Charlie', team: 'North' },
        { name: 'Alice', team: 'North' },
      ]);
      state.proxyItems = [1, 0];
      providers.plugins.getByClass.mockReturnValue({
        sorting: undefined,
        sortingPromise: jest.fn(),
      });

      plugin.setGrouping({ props: ['team'], expandedAll: true });

      expect(
        state.source.filter(row => !isGrouping(row)).map(row => row.name),
      ).toEqual(['Charlie', 'Alice']);
    });

    it('builds grouping from drag-adjusted proxy order when sorting is inactive', () => {
      const { plugin, state } = createGroupingPlugin([
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'North' },
        { name: 'Cara', team: 'South' },
      ]);
      state.proxyItems = [1, 0, 2];

      plugin.setGrouping({ props: ['team'], expandedAll: true });

      expect(
        state.source.filter(row => !isGrouping(row)).map(row => row.name),
      ).toEqual(['Ben', 'Alice', 'Cara']);
    });

    it('does not rebuild the physical grouped source after sorting', () => {
      const { plugin, providers, revogrid, state } = createGroupingPlugin([
        { name: 'Charlie', team: 'North' },
        { name: 'Alice', team: 'North' },
        { name: 'Dan', team: 'South' },
        { name: 'Ben', team: 'South' },
      ]);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      const groupedSource = state.source;

      state.proxyItems = [0, 4, 1, 3, 5, 2];
      revogrid.dispatchEvent(new CustomEvent('aftersortingapply'));

      expect(state.source).toBe(groupedSource);
      expect(state.proxyItems).toEqual([0, 4, 1, 3, 5, 2]);
      expect(providers.data.setData).toHaveBeenCalledTimes(1);
    });

    it('expands a group in sorted proxy order without moving the physical source', () => {
      const { plugin, revogrid, state } = createGroupingPlugin([
        { name: 'Charlie', team: 'North' },
        { name: 'Alice', team: 'North' },
        { name: 'Dan', team: 'South' },
        { name: 'Ben', team: 'South' },
      ]);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      const groupedSource = state.source;
      const { trimmed } = doCollapse(0, state.source);
      state.trimmed = { [TRIMMED_GROUPING]: trimmed };
      state.proxyItems = [3, 5, 4, 0, 2, 1];
      state.items = state.proxyItems.filter(index => !trimmed[index]);

      revogrid.dispatchEvent(
        new CustomEvent(GROUP_EXPAND_EVENT, {
          detail: { virtualIndex: 3 },
        }),
      );

      expect(state.source).toBe(groupedSource);
      expect(
        state.items.map(index => state.source[index].name).filter(Boolean),
      ).toEqual(['Ben', 'Dan', 'Alice', 'Charlie']);
    });

    it('keeps collapsed groups closed while the proxy order changes', () => {
      const { plugin, revogrid, state } = createGroupingPlugin([
        { name: 'Charlie', team: 'North' },
        { name: 'Alice', team: 'North' },
        { name: 'Dan', team: 'South' },
        { name: 'Ben', team: 'South' },
      ]);
      plugin.setGrouping({
        props: ['team'],
        expandedAll: true,
        prevExpanded: {
          North: true,
          South: true,
        },
      });

      const { trimmed } = doCollapse(0, state.source);
      state.trimmed = {
        [TRIMMED_GROUPING]: trimmed,
      };
      state.proxyItems = [0, 2, 1, 3, 5, 4];
      state.items = state.proxyItems.filter(index => !trimmed[index]);

      revogrid.dispatchEvent(new CustomEvent('aftersortingapply'));

      const northGroup = state.source.find(row => row[PSEUDO_GROUP_ITEM] === 'North');
      const southGroup = state.source.find(row => row[PSEUDO_GROUP_ITEM] === 'South');
      expect(northGroup?.[GROUP_EXPANDED]).toBe(false);
      expect(southGroup?.[GROUP_EXPANDED]).toBe(true);
      expect(state.items.map(index => state.source[index].name).filter(Boolean)).toEqual([
        'Ben',
        'Dan',
      ]);
    });
  });

  describe('group renderers', () => {
    it('does not remap stale filter trims while preparing an incoming source', () => {
      const { plugin, revogrid, state } = createGroupingPlugin([]);
      plugin.setGrouping({ props: ['team'], expandedAll: false });
      state.trimmed = {
        [FILTER_TRIMMED_TYPE]: { 0: true },
        custom: { 1: true },
      };

      revogrid.dispatchEvent(
        new CustomEvent('beforesourceset', {
          detail: {
            type: 'rgRow',
            source: [
              { name: 'Alice', team: 'North' },
              { name: 'Cara', team: 'South' },
            ],
          },
        }),
      );

      expect(revogrid.addTrimmed).not.toHaveBeenCalledWith(
        expect.anything(),
        FILTER_TRIMMED_TYPE,
      );
      expect(revogrid.addTrimmed).toHaveBeenCalledWith({ 3: true }, 'custom');
      expect(revogrid.addTrimmed).toHaveBeenCalledWith(
        { 1: true, 3: true },
        TRIMMED_GROUPING,
      );
    });

    it('stores both legacy row and virtual cell renderers during initial source grouping', () => {
      const { plugin, providers, revogrid, state } = createGroupingPlugin([]);
      const groupLabelTemplate = jest.fn();
      const groupCellTemplate = jest.fn();

      plugin.setGrouping({
        props: ['team'],
        groupLabelTemplate,
        groupCellTemplate,
      });
      revogrid.dispatchEvent(
        new CustomEvent('beforesourceset', {
          detail: {
            type: 'rgRow',
            source: [
              { name: 'Alice', team: 'North' },
              { name: 'Ben', team: 'South' },
            ],
          },
        }),
      );

      expect(providers.data.setGrouping).toHaveBeenCalledWith({
        depth: 1,
        customRenderer: groupLabelTemplate,
        cellRenderer: groupCellTemplate,
      });
      expect(state.groupingCustomRenderer).toBe(groupLabelTemplate);
      expect(state.groupingCellRenderer).toBe(groupCellTemplate);
    });

    it('passes both renderers through regrouping metadata', () => {
      const { plugin, providers } = createGroupingPlugin([
        { name: 'Alice', team: 'North' },
      ]);
      const groupLabelTemplate = jest.fn();
      const groupCellTemplate = jest.fn();

      plugin.setGrouping({
        props: ['team'],
        groupLabelTemplate,
        groupCellTemplate,
      });

      expect(providers.data.setData).toHaveBeenCalledWith(
        expect.any(Array),
        'rgRow',
        false,
        {
          depth: 1,
          customRenderer: groupLabelTemplate,
          cellRenderer: groupCellTemplate,
        },
        true,
      );
    });
  });

  describe('grouping type helpers', () => {
    it('detects grouping rows and equal group depth', () => {
      expect(isGrouping(groupRow('North', 0))).toBe(true);
      expect(isGrouping({ name: 'Alice' })).toBe(false);
      expect(measureEqualDepth(['Europe', 'North'], ['Europe', 'South'])).toBe(1);
      expect(measureEqualDepth(['Europe', 'North'], ['Europe', 'North', 'A'])).toBe(2);
    });
  });
});
