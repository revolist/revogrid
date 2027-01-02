import {
  gatherGroup,
  getColumns,
  type ColumnData,
  type ColumnGrouping,
  type ColumnRegular,
} from '../src';

function groupIndexesByName(columns: ColumnData) {
  return getColumns(columns).columnGrouping.rgCol.reduce<
    Record<string, number[]>
  >((result, group) => {
    result[String(group.name)] = group.indexes;
    return result;
  }, {});
}

function leafGroups(count: number, leavesPerGroup: number): ColumnGrouping[] {
  return Array.from({ length: count }, (_, g) => ({
    name: `G${g}`,
    children: Array.from({ length: leavesPerGroup }, (_, c) => ({
      prop: `g${g}c${c}`,
    })),
  }));
}

describe('column grouping', () => {
  it('rebases nested group indexes for later sibling branches', () => {
    const columns: ColumnData = [
      {
        name: 'Parent',
        children: [
          {
            name: 'Child A',
            children: [
              {
                name: 'Leaf A',
                children: [{ prop: 'a1' }, { prop: 'a2' }],
              },
            ],
          },
          {
            name: 'Child B',
            children: [
              {
                name: 'Leaf B',
                children: [{ prop: 'b1' }, { prop: 'b2' }],
              },
            ],
          },
        ],
      },
    ];

    const groupIndexes = groupIndexesByName(columns);

    expect(groupIndexes.Parent).toEqual([0, 1, 2, 3]);
    expect(groupIndexes['Child A']).toEqual([0, 1]);
    expect(groupIndexes['Leaf A']).toEqual([0, 1]);
    expect(groupIndexes['Child B']).toEqual([2, 3]);
    expect(groupIndexes['Leaf B']).toEqual([2, 3]);
  });

  it('offsets groups by the columns declared before them at every depth', () => {
    const groupIndexes = groupIndexesByName([
      { prop: 'root' },
      {
        name: 'L0',
        children: [
          { prop: 'l0' },
          {
            name: 'L1',
            children: [
              { prop: 'l1' },
              {
                name: 'L2',
                children: [
                  { prop: 'l2' },
                  { name: 'L3', children: [{ prop: 'l3' }] },
                ],
              },
            ],
          },
        ],
      },
      { name: 'After', children: [{ prop: 'after' }] },
    ]);

    expect(groupIndexes).toEqual({
      L0: [1, 2, 3, 4],
      L1: [2, 3, 4],
      L2: [3, 4],
      L3: [4],
      After: [5],
    });
  });

  it('indexes pinned group children within their own pinned viewport', () => {
    const collection = getColumns([
      { prop: 'start', pin: 'colPinStart' },
      {
        name: 'Mixed',
        children: [
          { prop: 'pinned', pin: 'colPinStart' },
          { prop: 'scrolling' },
        ],
      },
    ]);

    expect(collection.columns.colPinStart.map((c) => c.prop)).toEqual([
      'start',
      'pinned',
    ]);
    expect(collection.columnGrouping.colPinStart[0].indexes).toEqual([1]);
    expect(collection.columnGrouping.rgCol[0].indexes).toEqual([0]);
  });

  describe('columnByProp', () => {
    const ownerOf = (columns: ColumnRegular[] | undefined) =>
      columns?.map((column) => column.name);

    it('keeps duplicate props from separate grouped branches in declaration order', () => {
      const collection = getColumns([
        { name: 'A', children: [{ prop: 'value', name: 'a' }] },
        { name: 'B', children: [{ prop: 'value', name: 'b' }] },
        {
          name: 'C',
          children: [{ name: 'C1', children: [{ prop: 'value', name: 'c' }] }],
        },
      ]);

      expect(ownerOf(collection.columnByProp.value)).toEqual(['a', 'b', 'c']);
    });

    it('keeps duplicate props shared by plain and grouped columns', () => {
      const collection = getColumns([
        { prop: 'value', name: 'plain-before' },
        { name: 'Group', children: [{ prop: 'value', name: 'grouped' }] },
        { prop: 'value', name: 'plain-after' },
      ]);

      expect(ownerOf(collection.columnByProp.value)).toEqual([
        'plain-before',
        'grouped',
        'plain-after',
      ]);
    });

    it('merges into res without aliasing the child collection', () => {
      const res = getColumns([{ prop: 'value', name: 'plain' }]);
      const child = getColumns([{ prop: 'value', name: 'grouped' }], 1);
      const resIndex = res.columnByProp;

      const merged = gatherGroup(res, { name: 'G', children: [] }, child);

      expect(merged).toBe(res);
      expect(merged.columnByProp).toBe(resIndex);
      expect(ownerOf(merged.columnByProp.value)).toEqual(['plain', 'grouped']);
      expect(merged.columnByProp.value).not.toBe(child.columnByProp.value);
      expect(ownerOf(child.columnByProp.value)).toEqual(['grouped']);
    });

    it('merges a collection into itself once, as a spread merge did', () => {
      const collection = getColumns([
        { prop: 'a', name: 'a' },
        { prop: 'b', name: 'b', order: 'asc' },
      ]);

      gatherGroup(collection, { name: 'G', children: [] }, collection);

      expect(collection.columns.rgCol.map((c) => c.prop)).toEqual([
        'a',
        'b',
        'a',
        'b',
      ]);
      expect(ownerOf(collection.columnByProp.a)).toEqual(['a', 'a']);
      expect(Object.keys(collection.sort)).toEqual(['b']);
    });

    it('tolerates a child collection without sort or prop index', () => {
      const res = getColumns([{ prop: 'a', name: 'a' }]);
      const child = getColumns([{ prop: 'b', name: 'b' }], 1);
      const partial = { ...child, sort: undefined, columnByProp: undefined };

      expect(() =>
        gatherGroup(
          res,
          { name: 'G', children: [] },
          partial as unknown as typeof child,
        ),
      ).not.toThrow();
      expect(res.columns.rgCol.map((c) => c.prop)).toEqual(['a', 'b']);
      expect(Object.keys(res.columnByProp)).toEqual(['a']);
    });

    it.each(['constructor', 'toString', 'hasOwnProperty', '__proto__'])(
      'indexes and sorts columns whose prop is the inherited key %s',
      (prop) => {
        const collection = getColumns([
          { prop, name: 'plain', order: 'asc' },
          { name: 'G', children: [{ prop, name: 'grouped', order: 'desc' }] },
          { prop, name: 'plain-again' },
        ]);

        expect(Object.getPrototypeOf(collection.columnByProp)).toBe(
          Object.prototype,
        );
        expect(Object.getPrototypeOf(collection.sort)).toBe(Object.prototype);
        expect(Object.keys(collection.columnByProp)).toEqual([prop]);
        expect(ownerOf(collection.columnByProp[prop])).toEqual([
          'plain',
          'grouped',
          'plain-again',
        ]);
        expect(Object.keys(collection.sort)).toEqual([prop]);
        expect(collection.sort[prop].name).toBe('grouped');
      },
    );
  });

  it('ignores keys enumerable on Object.prototype', () => {
    const polluted = Object.prototype as Record<string, unknown>;
    polluted.injected = [{ prop: 'injected', name: 'injected' }];
    try {
      const collection = getColumns([
        { name: 'G', children: [{ prop: 'value', order: 'asc' }] },
      ]);

      expect(Object.keys(collection.columnByProp)).toEqual(['value']);
      expect(Object.keys(collection.sort)).toEqual(['value']);
    } finally {
      delete polluted.injected;
    }
  });

  it('collects sorted grouped columns; the last declared duplicate wins', () => {
    const collection = getColumns([
      { name: 'A', children: [{ prop: 'value', name: 'a', order: 'asc' }] },
      { name: 'B', children: [{ prop: 'value', name: 'b', order: 'desc' }] },
      { name: 'C', children: [{ prop: 'other', name: 'c', order: 'asc' }] },
    ]);

    expect(Object.keys(collection.sort)).toEqual(['value', 'other']);
    expect(collection.sort.value.name).toBe('b');
  });

  it('gathers a group wider than the engine argument limit', () => {
    const leaves = 150_000;
    let collection: ReturnType<typeof getColumns> | undefined;

    expect(() => {
      collection = getColumns(leafGroups(1, leaves));
    }).not.toThrow();
    expect(collection?.columns.rgCol).toHaveLength(leaves);
    expect(collection?.columnGrouping.rgCol[0].indexes.at(-1)).toBe(leaves - 1);
  });

  it('merges more nested groups than the engine argument limit', () => {
    const groups = 150_000;
    let collection: ReturnType<typeof getColumns> | undefined;

    expect(() => {
      collection = getColumns([
        { name: 'Parent', children: leafGroups(groups, 1) },
      ]);
    }).not.toThrow();
    // The parent plus every nested group.
    expect(collection?.columnGrouping.rgCol).toHaveLength(groups + 1);
  });

  it('gathers many groups in linear time', () => {
    const groups = 10_000;
    const started = performance.now();
    const collection = getColumns(leafGroups(groups, 2));
    const elapsed = performance.now() - started;

    expect(collection.columns.rgCol).toHaveLength(groups * 2);
    expect(Object.keys(collection.columnByProp)).toHaveLength(groups * 2);
    expect(collection.columnGrouping.rgCol.at(-1)?.indexes).toEqual([
      groups * 2 - 2,
      groups * 2 - 1,
    ]);
    // Quadratic merging took several seconds at this size; linear takes ms.
    expect(elapsed).toBeLessThan(2000);
  });
});
