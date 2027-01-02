import type { DataType } from '../src';
import {
  BEFORE_GROUPING_APPLY_EVENT,
  GROUP_EXPAND_EVENT,
  GROUP_DEPTH,
  GROUP_EXPANDED,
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
      syntheticRows: undefined as Map<number, DataType> | undefined,
      groupingOrder: undefined as number[] | undefined,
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
      grouping: {
        props: ['team'],
        expandedAll: true,
      },
      addTrimmed: jest.fn((trimmed: Record<number, boolean>, type: string) => {
        state.trimmed = {
          ...state.trimmed,
          [type]: trimmed,
        };
        state.items = state.proxyItems.filter((index) => {
          return !Object.values(state.trimmed).some((trim) => trim?.[index]);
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
        syncRowProjectionDimensions: jest.fn(),
        setRowProjection: jest.fn((projection, trimmed, options, _disableVirtual, replacement) => {
          if (replacement !== undefined) state.source = replacement;
          state.syntheticRows = projection.depth ? new Map(projection.syntheticRows) : undefined;
          state.groupingOrder = projection.depth ? [...projection.proxyItems] : undefined;
          state.proxyItems = [...projection.proxyItems];
          state.trimmed = trimmed;
          state.items = state.proxyItems.filter(index => !Object.values(state.trimmed).some(trim => trim[index]));
          state.groupingDepth = projection.depth;
          state.groupingCustomRenderer = options.customRenderer;
          state.groupingCellRenderer = options.cellRenderer;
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
        setRowDefinitions: jest.fn((definitions) => {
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

  describe('grouping lifecycle', () => {
    it('allows a callback to clear grouping before the first projection is published', () => {
      const { plugin, revogrid, state } = createGroupingPlugin([
        { name: 'Alice', team: 'North' },
      ]);
      revogrid.addEventListener(BEFORE_GROUPING_APPLY_EVENT, () => plugin.clearGrouping());

      plugin.setGrouping({ props: ['team'], expandedAll: true });

      expect(state.syntheticRows).toBeUndefined();
      expect(state.groupingOrder).toBeUndefined();
      expect(state.items).toEqual([0]);
      expect(Object.keys(plugin.subscriptions)).toEqual([]);
    });

    it('replaces subscriptions when a callback changes grouping during a rebuild', () => {
      const { plugin, revogrid, state } = createGroupingPlugin([
        { name: 'Alice', team: 'North', role: 'Developer' },
        { name: 'Ben', team: 'South', role: 'Reviewer' },
      ]);
      const regroup = () => {
        revogrid.removeEventListener(BEFORE_GROUPING_APPLY_EVENT, regroup);
        plugin.setGrouping({ props: ['role'], expandedAll: true });
      };
      revogrid.addEventListener(BEFORE_GROUPING_APPLY_EVENT, regroup);

      plugin.setGrouping({ props: ['team'], expandedAll: true });
      revogrid.dispatchEvent(new CustomEvent(GROUP_EXPAND_EVENT, {
        detail: { virtualIndex: 0 },
      }));

      expect(state.syntheticRows?.get(-2)?.[PSEUDO_GROUP_ITEM]).toBe('Developer');
      expect(state.syntheticRows?.get(-2)?.[GROUP_EXPANDED]).toBe(false);
      expect(revogrid.addTrimmed).toHaveBeenCalledTimes(1);
    });

    it('keeps an incoming source when a callback clears grouping', () => {
      const { plugin, revogrid, state } = createGroupingPlugin([
        { name: 'Old', team: 'North' },
      ]);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      const incoming = [{ name: 'New', team: 'South' }];
      const clear = () => {
        revogrid.removeEventListener(BEFORE_GROUPING_APPLY_EVENT, clear);
        plugin.clearGrouping();
      };
      revogrid.addEventListener(BEFORE_GROUPING_APPLY_EVENT, clear);

      expect(plugin.applySource(incoming)).toBe(true);

      expect(state.source).toBe(incoming);
      expect(state.syntheticRows).toBeUndefined();
      expect(state.groupingOrder).toBeUndefined();
      expect(state.items).toEqual([0]);
    });

    it('groups an incoming source with options selected by a callback', () => {
      const { plugin, revogrid, state } = createGroupingPlugin([
        { name: 'Old', team: 'North', role: 'Old role' },
      ]);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      const incoming = [{ name: 'New', team: 'South', role: 'New role' }];
      const regroup = () => {
        revogrid.removeEventListener(BEFORE_GROUPING_APPLY_EVENT, regroup);
        plugin.setGrouping({ props: ['role'], expandedAll: true });
      };
      revogrid.addEventListener(BEFORE_GROUPING_APPLY_EVENT, regroup);

      plugin.applySource(incoming);

      expect(state.source).toBe(incoming);
      expect(state.syntheticRows?.get(-2)?.[PSEUDO_GROUP_ITEM]).toBe('New role');
      expect(state.items).toEqual([-2, 0]);
    });

    it.each(['clearGrouping', 'setGrouping'])(
      'does not restart clearing through %s in a callback',
      method => {
        const { plugin, revogrid, state } = createGroupingPlugin([
          { name: 'Old', team: 'North' },
        ]);
        plugin.setGrouping({ props: ['team'], expandedAll: true });
        const incoming = [{ name: 'New', team: 'South' }];
        const clear = () => method === 'clearGrouping'
          ? plugin.clearGrouping()
          : plugin.setGrouping({});
        const onApply = jest.fn().mockImplementationOnce(clear).mockImplementationOnce(clear);
        revogrid.addEventListener(BEFORE_GROUPING_APPLY_EVENT, onApply);

        plugin.applySource(incoming);

        expect(onApply).toHaveBeenCalledTimes(2);
        expect(state.source).toBe(incoming);
        expect(state.groupingOrder).toBeUndefined();
        expect(state.items).toEqual([0]);
      },
    );

    it('lets a nested source assignment supersede the in-flight source', () => {
      const { plugin, revogrid, state } = createGroupingPlugin([
        { name: 'Old', team: 'North' },
      ]);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      const latest = [{ name: 'Latest', team: 'West' }];
      const replace = () => {
        revogrid.removeEventListener(BEFORE_GROUPING_APPLY_EVENT, replace);
        plugin.applySource(latest);
      };
      revogrid.addEventListener(BEFORE_GROUPING_APPLY_EVENT, replace);

      plugin.applySource([{ name: 'Intermediate', team: 'South' }]);

      expect(state.source).toBe(latest);
      expect(state.syntheticRows?.get(-2)?.[PSEUDO_GROUP_ITEM]).toBe('West');
      expect(state.items).toEqual([-2, 0]);
    });
  });

  describe('expansion across source updates', () => {
    it.each([true, false])('applies an explicitly changed expandedAll=%s default', expandedAll => {
      const { plugin, state } = createGroupingPlugin([
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'South' },
      ]);
      plugin.setGrouping({ props: ['team'], expandedAll: !expandedAll });

      plugin.setGrouping({ props: ['team'], expandedAll });

      expect([...state.syntheticRows!.values()].map(row => row[GROUP_EXPANDED]))
        .toEqual([expandedAll, expandedAll]);
      expect(state.items).toEqual(expandedAll ? [-2, 0, -3, 1] : [-2, -3]);
    });

    it('retains explicit group expansion when the default changes', () => {
      const { plugin, state } = createGroupingPlugin([
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'South' },
      ]);
      plugin.setGrouping({ props: ['team'], expandedAll: false });

      plugin.setGrouping({ props: ['team'], expandedAll: true, prevExpanded: { North: false } });

      expect([...state.syntheticRows!.values()].map(row => row[GROUP_EXPANDED]))
        .toEqual([false, true]);
      expect(state.items).toEqual([-2, -3, 1]);
    });

    it('preserves collapsed groups when regrouping with an unchanged default', () => {
      const { plugin, revogrid, state } = createGroupingPlugin([
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'South' },
      ]);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      revogrid.dispatchEvent(new CustomEvent(GROUP_EXPAND_EVENT, {
        detail: { virtualIndex: 0 },
      }));

      plugin.setGrouping({ props: ['team'], expandedAll: true });

      expect([...state.syntheticRows!.values()].map(row => row[GROUP_EXPANDED]))
        .toEqual([false, true]);
      expect(state.items).toEqual([-2, -3, 1]);
    });

    it('preserves collapsed groups while new groups use the expansion default', () => {
      const { plugin, revogrid, state } = createGroupingPlugin([
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'South' },
      ]);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      revogrid.dispatchEvent(new CustomEvent(GROUP_EXPAND_EVENT, {
        detail: { virtualIndex: 0 },
      }));

      plugin.applySource([
        { name: 'New South', team: 'South' },
        { name: 'New North', team: 'North' },
        { name: 'New East', team: 'East' },
      ]);

      expect([...state.syntheticRows!.values()].map(row => [
        row[PSEUDO_GROUP_ITEM], row[GROUP_EXPANDED],
      ])).toEqual([
        ['South', true],
        ['North', false],
        ['East', true],
      ]);
      expect(state.items).toEqual([-2, 0, -3, -4, 2]);
    });

    it.each([true, false])(
      'resets existing and new groups to expandedAll=%s when preservation is disabled',
      expandedAll => {
        const { plugin, revogrid, state } = createGroupingPlugin([
          { name: 'Alice', team: 'North' },
        ]);
        plugin.setGrouping({ props: ['team'], expandedAll, preserveGroupingOnUpdate: false });
        revogrid.dispatchEvent(new CustomEvent(GROUP_EXPAND_EVENT, {
          detail: { virtualIndex: 0 },
        }));

        plugin.applySource([
          { name: 'New North', team: 'North' },
          { name: 'New East', team: 'East' },
        ]);

        expect([...state.syntheticRows!.values()].map(row => row[GROUP_EXPANDED]))
          .toEqual([expandedAll, expandedAll]);
        expect(state.items).toEqual(expandedAll ? [-2, 0, -3, 1] : [-2, -3]);
      },
    );
  });

  describe('dragging grouped rows', () => {
    function groupedRows() {
      const context = createGroupingPlugin([
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'North' },
        { name: 'Cara', team: 'South' },
      ]);
      context.plugin.setGrouping({ props: ['team'], expandedAll: true });
      return context;
    }

    it.each([
      { from: 2, to: 3 },
      { from: 3, to: 2 },
    ])('prevents dragging across a header at either end: %o', detail => {
      const { revogrid } = groupedRows();
      const event = new CustomEvent('roworderchanged', { detail, cancelable: true });

      revogrid.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
    });

    it('prevents crossing a group boundary whose header is hidden', () => {
      const { revogrid, state } = groupedRows();
      state.items = [-2, 0, 1, 2];
      const event = new CustomEvent('roworderchanged', {
        detail: { from: 2, to: 3 },
        cancelable: true,
      });

      revogrid.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
    });

    it.each([
      { from: 1, to: 2 },
      { from: 2, to: 1 },
      { from: 0, to: 1, rowType: 'rowPinStart' },
    ])('allows moves within a group and unrelated pinned rows: %o', detail => {
      const { revogrid } = groupedRows();
      const event = new CustomEvent('roworderchanged', { detail, cancelable: true });

      revogrid.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
    });
  });

  describe('large groups and bulk expansion', () => {
    const count = 220000;
    it('flattens a large leaf without exceeding the argument limit', () => {
      const rows = Array.from({ length: count }, (_, id) => ({
        id,
        team: 'North',
      }));
      const result = gatherGrouping(rows, ['team'], { expandedAll: false });
      expect(result.sourceWithGroups).toHaveLength(count + 1);
      expect(result.sourceWithGroups[count].id).toBe(count - 1);
      expect(result.oldNewIndexMap[count - 1]).toBe(count);
      expect(result.trimmed[count]).toBe(true);
      expect(rows[0]).toEqual({ id: 0, team: 'North' });
    });
    it('flattens a large nested subtree and preserves its index mapping', () => {
      const rows = Array.from({ length: count }, (_, id) => ({
        id,
        team: 'North',
        bucket: id % 10,
      }));
      const result = gatherGrouping(rows, ['team', 'bucket'], {
        expandedAll: true,
      });
      expect(result.sourceWithGroups).toHaveLength(count + 11);
      expect(result.sourceWithGroups[result.oldNewIndexMap[count - 1]].id).toBe(
        count - 1,
      );
      expect(result.trimmed).toEqual({});
    });
    it('expands a large group and restores sorted data indexes without argument spreading', () => {
      const source = [
        groupRow('North', 0),
        ...Array.from({ length: count }, (_, id) => ({ id })),
      ];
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
      state.proxyItems = [-5, -6, 2, -2, -4, 1, -3, 0];
      const proxy = state.proxyItems;
      state.trimmed.filter = { 2: true };
      state.trimmed.custom = { 1: true };
      state.rowDefinitions = [{ type: 'rgRow', index: 1, size: 48 }];
      const definitions = state.rowDefinitions;
      providers.data.setData.mockClear();
      providers.dimension.setRowDefinitions.mockClear();
      plugin.setAllGroupsExpanded(false);
      expect(state.source).toBe(source);
      expect(state.proxyItems).toBe(proxy);
      expect(state.items).toEqual([-5, -2]);
      expect([...state.syntheticRows!.values()].every(row => !row[GROUP_EXPANDED])).toBe(true);
      plugin.setAllGroupsExpanded(true);
      expect(state.items).toEqual(proxy.filter(index => index !== 2 && index !== 1));
      expect([...state.syntheticRows!.values()].every(row => row[GROUP_EXPANDED])).toBe(true);
      expect(state.rowDefinitions).toBe(definitions);
      expect(providers.data.setData).not.toHaveBeenCalled();
      expect(providers.dimension.setRowDefinitions).not.toHaveBeenCalled();
      expect(revogrid.clearFocus).toHaveBeenCalledTimes(1);
      plugin.setAllGroupsExpanded(false);
      const detail = { type: 'rgRow', source: [{ name: 'New', team: 'West', role: 'Dev' }] };
      plugin.applySource(detail.source);
      expect([...state.syntheticRows!.values()].every(row => !row[GROUP_EXPANDED])).toBe(true);
      expect(state.trimmed.grouping[-3]).toBe(true);
      expect(state.trimmed.grouping[0]).toBe(true);
    });
    it('ignores bulk expansion on an ungrouped source', () => {
      const { plugin, providers, revogrid, state } = createGroupingPlugin([
        { name: 'Alice' },
      ]);
      const source = state.source;
      plugin.setAllGroupsExpanded(false);
      expect(state.source).toBe(source);
      expect(revogrid.addTrimmed).not.toHaveBeenCalled();
      expect(providers.data.setData).not.toHaveBeenCalled();
    });

    it('toggles a nested group after bulk collapse without mutating earlier trim snapshots', () => {
      const { plugin, revogrid, state } = createGroupingPlugin([
        { name: 'Alice', team: 'North', role: 'Dev' },
        { name: 'Ben', team: 'North', role: 'QA' },
        { name: 'Cara', team: 'South', role: 'Dev' },
      ]);
      plugin.setGrouping({ props: ['team', 'role'], expandedAll: true });
      const [north, dev, alice, qa, , south] = state.proxyItems;
      plugin.setAllGroupsExpanded(false);
      state.trimmed.filter = { [alice]: true };
      const collapsed = Object.freeze(state.trimmed.grouping);
      revogrid.dispatchEvent(
        new CustomEvent(GROUP_EXPAND_EVENT, { detail: { virtualIndex: 0 } }),
      );
      expect(state.items).toEqual([north, dev, qa, south]);
      expect(collapsed[dev]).toBe(true);
      expect(collapsed[qa]).toBe(true);
      const expanded = Object.freeze(state.trimmed.grouping);
      revogrid.dispatchEvent(
        new CustomEvent(GROUP_EXPAND_EVENT, { detail: { virtualIndex: 1 } }),
      );
      expect(state.items).toEqual([north, dev, qa, south]);
      expect(state.trimmed.filter).toEqual({ [alice]: true });
      expect(expanded[alice]).toBe(true);
      expect(state.trimmed.grouping[alice]).toBeUndefined();
      revogrid.dispatchEvent(
        new CustomEvent(GROUP_EXPAND_EVENT, { detail: { virtualIndex: 0 } }),
      );
      expect(state.items).toEqual([north, south]);
      expect(expanded[dev]).toBeUndefined();
      expect(state.trimmed.grouping[dev]).toBe(true);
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

      expect(groupRows.map((row) => row[PSEUDO_GROUP_ITEM])).toEqual([
        '',
        0,
        false,
      ]);
      expect(groupRows.map((row) => row.key)).toEqual(['', 0, false]);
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

      expect(groupRows.map((row) => row[PSEUDO_GROUP_ITEM])).toEqual([
        '(empty)',
        0,
        false,
      ]);
      expect(groupRows.map((row) => row.key)).toEqual(['(empty)', 0, false]);
    });

    it('keeps custom group value resolution ahead of the empty value fallback', () => {
      const { sourceWithGroups } = gatherGrouping([{ id: 1 }], ['key'], {
        expandedAll: true,
        emptyGroupValue: '(empty)',
        getGroupValue: () => 'custom',
      });
      const groupRows = sourceWithGroups.filter(isGrouping);

      expect(groupRows.map((row) => row[PSEUDO_GROUP_ITEM])).toEqual([
        'custom',
      ]);
      expect(groupRows.map((row) => row.key)).toEqual(['custom']);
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
      expect(
        sourceWithGroups.map((row) => row[PSEUDO_GROUP_ITEM] ?? row.name),
      ).toEqual(['North', 'Alice', 'Ben', 'South', 'Cara']);
      expect(sourceWithGroups[0][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[3][GROUP_EXPANDED]).toBe(false);
      expect(trimmed).toEqual({
        1: true,
        2: true,
        4: true,
      });
    });

    it('creates nested expanded groups with original-to-grouped row indexes', () => {
      const { sourceWithGroups, trimmed, oldNewIndexMap, depth } =
        gatherGrouping(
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
      expect(
        sourceWithGroups.map((row) => row[PSEUDO_GROUP_ITEM] ?? row.name),
      ).toEqual([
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
      expect(
        sourceWithGroups
          .map((row) => row[GROUP_DEPTH])
          .filter((depth) => typeof depth === 'number'),
      ).toEqual([0, 1, 1, 0, 1]);
      expect(sourceWithGroups[1][PSEUDO_GROUP_ITEM_VALUE]).toBe('Europe,North');
      expect(sourceWithGroups[7][PSEUDO_GROUP_ITEM_ID]).toBe(
        JSON.stringify(['Asia', 'East']),
      );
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

      expect(
        sourceWithGroups.map((row) => row[PSEUDO_GROUP_ITEM] ?? row.name),
      ).toEqual([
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
      expect(
        sourceWithGroups.map((row) => row[PSEUDO_GROUP_ITEM] ?? row.name),
      ).toEqual(['North', 'Alice', 'South', 'Ben']);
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

      expect(result.source).toEqual([{ name: 'Ben' }, source[0]]);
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

      expect(result.source).toEqual([{ name: 'Alice' }, { name: 'Ben' }]);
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
        0, 2, 1, 3, 5, 4,
      ]);
      expect(gatherGroupedRowIndexes(sourceWithGroups, [4, 1, 5, 2])).toEqual([
        3, 4, 5, 0, 1, 2,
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
        6, 7, 8, 0, 4, 5, 1, 3, 2,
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

    it('does not collapse a following sibling group whose value starts with a comma-separated prefix', () => {
      const { sourceWithGroups } = gatherGrouping(
        [
          { name: 'Alice', company: 'Acme', team: 'North' },
          { name: 'Ben', company: 'Acme, Inc.', team: 'South' },
        ],
        ['company', 'team'],
        { expandedAll: true },
      );

      // 0: company='Acme'
      // 1: team='North'
      // 2: Alice
      // 3: company='Acme, Inc.'
      // 4: team='South'
      // 5: Ben
      const { trimmed } = doCollapse(0, sourceWithGroups);

      expect(trimmed).toEqual({
        1: true,
        2: true,
      });
      expect(sourceWithGroups[0][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[1][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[3][GROUP_EXPANDED]).toBe(true);
      expect(sourceWithGroups[4][GROUP_EXPANDED]).toBe(true);
    });

    it('collapses descendants when the parent group key is an object', () => {
      const { sourceWithGroups } = gatherGrouping(
        [
          { name: 'Alice', company: { name: 'Acme' }, team: 'North' },
          { name: 'Ben', company: { name: 'Beta' }, team: 'South' },
        ],
        ['company', 'team'],
        { expandedAll: true },
      );

      // 0: company={ name: 'Acme' }
      // 1: team='North'
      // 2: Alice
      // 3: company={ name: 'Beta' }
      // 4: team='South'
      // 5: Ben
      const { trimmed } = doCollapse(0, sourceWithGroups);

      expect(trimmed).toEqual({
        1: true,
        2: true,
      });
      expect(sourceWithGroups[0][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[1][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[3][GROUP_EXPANDED]).toBe(true);
      expect(sourceWithGroups[4][GROUP_EXPANDED]).toBe(true);
    });

    it('does not collapse a following sibling group when keys are Infinity and -Infinity', () => {
      const { sourceWithGroups } = gatherGrouping(
        [
          { name: 'Alice', score: Infinity, team: 'North' },
          { name: 'Ben', score: -Infinity, team: 'South' },
        ],
        ['score', 'team'],
        { expandedAll: true },
      );

      // 0: score=Infinity
      // 1: team='North'
      // 2: Alice
      // 3: score=-Infinity
      // 4: team='South'
      // 5: Ben
      const { trimmed } = doCollapse(0, sourceWithGroups);

      expect(trimmed).toEqual({
        1: true,
        2: true,
      });
      expect(sourceWithGroups[0][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[1][GROUP_EXPANDED]).toBe(false);
      expect(sourceWithGroups[3][GROUP_EXPANDED]).toBe(true);
      expect(sourceWithGroups[4][GROUP_EXPANDED]).toBe(true);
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
    it('normalizes projected indexes once before grouping, without dropping distinct source occurrences', () => {
      const shared = { name: 'Alice', team: 'North' };
      const { plugin, state } = createGroupingPlugin([
        shared,
        { name: 'Ben', team: 'South' },
        shared,
      ]);
      state.proxyItems = [-1, -2, 2, 2, 0.5, NaN, 99, 1, 0];

      plugin.setGrouping({ props: ['team'], expandedAll: true });

      expect(state.proxyItems.filter(index => index >= 0)).toEqual([2, 0, 1]);
      expect(state.source[0]).toBe(state.source[2]);
      expect(state.source).toHaveLength(3);
      expect(state.syntheticRows?.size).toBe(2);
    });

    it('remaps group-header and child row definitions by their identities', () => {
      const { plugin, state } = createGroupingPlugin([
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'North' },
        { name: 'Cara', team: 'South' },
      ]);
      plugin.setGrouping({ props: ['team'], expandedAll: true });
      state.rowDefinitions = [
        { type: 'rgRow', index: -2, size: 48 },
        { type: 'rgRow', index: 0, size: 60 },
      ];

      plugin.setGrouping({ props: ['team'], expandedAll: true });

      expect(state.rowDefinitions).toEqual([
        { type: 'rgRow', index: -2, size: 48 },
        { type: 'rgRow', index: 0, size: 60 },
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
        state.proxyItems.filter(index => index >= 0).map(index => state.source[index].name),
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
        state.proxyItems.filter(index => index >= 0).map(index => state.source[index].name),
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
        state.proxyItems.filter(index => index >= 0).map(index => state.source[index].name),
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

      state.proxyItems = [-2, 1, 0, -3, 3, 2];
      revogrid.dispatchEvent(new CustomEvent('aftersortingapply'));

      expect(state.source).toBe(groupedSource);
      expect(state.proxyItems).toEqual([-2, 1, 0, -3, 3, 2]);
      expect(providers.data.setRowProjection).toHaveBeenCalledTimes(1);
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
      revogrid.dispatchEvent(new CustomEvent(GROUP_EXPAND_EVENT, { detail: { virtualIndex: 0 } }));
      const trimmed = state.trimmed[TRIMMED_GROUPING];
      state.proxyItems = [-3, 3, 2, -2, 1, 0];
      state.items = state.proxyItems.filter(index => !trimmed[index]);

      revogrid.dispatchEvent(
        new CustomEvent(GROUP_EXPAND_EVENT, {
          detail: { virtualIndex: 3 },
        }),
      );

      expect(state.source).toBe(groupedSource);
      expect(
        state.items.filter(index => index >= 0).map(index => state.source[index].name),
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

      revogrid.dispatchEvent(new CustomEvent(GROUP_EXPAND_EVENT, { detail: { virtualIndex: 0 } }));
      const trimmed = state.trimmed[TRIMMED_GROUPING];
      state.proxyItems = [-2, 1, 0, -3, 3, 2];
      state.items = state.proxyItems.filter(index => !trimmed[index]);

      revogrid.dispatchEvent(new CustomEvent('aftersortingapply'));

      const northGroup = [...state.syntheticRows!.values()].find(row => row[PSEUDO_GROUP_ITEM] === 'North');
      const southGroup = [...state.syntheticRows!.values()].find(row => row[PSEUDO_GROUP_ITEM] === 'South');
      expect(northGroup?.[GROUP_EXPANDED]).toBe(false);
      expect(southGroup?.[GROUP_EXPANDED]).toBe(true);
      expect(state.items.filter(index => index >= 0).map(index => state.source[index].name)).toEqual([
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

      plugin.applySource([
        { name: 'Alice', team: 'North' },
        { name: 'Cara', team: 'South' },
      ]);

      expect(revogrid.addTrimmed).not.toHaveBeenCalledWith(
        expect.anything(),
        FILTER_TRIMMED_TYPE,
      );
      expect(state.trimmed.custom).toEqual({ 1: true });
      expect(state.trimmed.grouping).toEqual({ 0: true, 1: true });
      expect(state.trimmed[FILTER_TRIMMED_TYPE]).toBeUndefined();
    });

    it('stores both legacy row and virtual cell renderers during initial source grouping', () => {
      const { plugin, providers, state } = createGroupingPlugin([]);
      const groupLabelTemplate = jest.fn();
      const groupCellTemplate = jest.fn();

      plugin.setGrouping({
        props: ['team'],
        groupLabelTemplate,
        groupCellTemplate,
      });
      plugin.applySource([
        { name: 'Alice', team: 'North' },
        { name: 'Ben', team: 'South' },
      ]);

      expect(providers.data.setRowProjection).toHaveBeenLastCalledWith(
        expect.objectContaining({ depth: 1 }),
        expect.any(Object),
        { customRenderer: groupLabelTemplate, cellRenderer: groupCellTemplate },
        false,
        expect.any(Array),
      );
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

      expect(providers.data.setRowProjection).toHaveBeenCalledWith(
        expect.objectContaining({ depth: 1 }),
        expect.any(Object),
        { customRenderer: groupLabelTemplate, cellRenderer: groupCellTemplate },
        false,
        undefined,
      );
    });
  });

  describe('grouping type helpers', () => {
    it('detects grouping rows and equal group depth', () => {
      expect(isGrouping(groupRow('North', 0))).toBe(true);
      expect(isGrouping({ name: 'Alice' })).toBe(false);
      expect(measureEqualDepth(['Europe', 'North'], ['Europe', 'South'])).toBe(
        1,
      );
      expect(
        measureEqualDepth(['Europe', 'North'], ['Europe', 'North', 'A']),
      ).toBe(2);
    });
  });
});
