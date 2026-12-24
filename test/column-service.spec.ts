import ColumnService from '../src/components/data/column.service';
import { DataStore } from '../src/store/dataSource/data.store';
import type { ColumnRegular, DataType } from '../src';

function createColumnService(
  rows: DataType[],
  columns: ColumnRegular[],
): ColumnService {
  const rowStore = new DataStore('rgRow');
  rowStore.updateData(rows);

  const columnStore = new DataStore('rgCol');
  columnStore.updateData(columns);

  return new ColumnService(rowStore.store, columnStore.store);
}

describe('ColumnService drag autofill', () => {
  it('tiles the source pattern in a reverse drag and omits readonly targets', () => {
    const columns: ColumnRegular[] = [
      { prop: 'left', readonly: ({ model }) => model.locked },
      { prop: 'first' },
      { prop: 'second' },
    ];
    const service = createColumnService(
      [
        { left: 'original', first: 'keep-first', second: 'keep-second' },
        {
          left: 'locked',
          first: 'keep-first',
          second: 'keep-second',
          locked: true,
        },
        { left: 'original', first: 'A', second: 'B' },
        { left: 'original', first: 'C', second: 'D' },
      ],
      columns,
    );

    const result = service.getRangeData(
      {
        type: 'rgRow',
        colType: 'rgCol',
        oldRange: { x: 1, y: 2, x1: 2, y1: 3 },
        newRange: { x: 0, y: 0, x1: 2, y1: 3 },
        mapping: {},
        newData: {},
      },
      columns,
    );

    expect(result.changed).toEqual({
      0: { left: 'A', first: 'B', second: 'A' },
      1: { first: 'D', second: 'C' },
      2: { left: 'A' },
      3: { left: 'C' },
    });
    expect(result.mapping).toEqual({
      0: {
        left: { rowIndex: 2, colIndex: 1, colProp: 'first' },
        first: { rowIndex: 2, colIndex: 2, colProp: 'second' },
        second: { rowIndex: 2, colIndex: 1, colProp: 'first' },
      },
      1: {
        first: { rowIndex: 3, colIndex: 2, colProp: 'second' },
        second: { rowIndex: 3, colIndex: 1, colProp: 'first' },
      },
      2: { left: { rowIndex: 2, colIndex: 1, colProp: 'first' } },
      3: { left: { rowIndex: 3, colIndex: 1, colProp: 'first' } },
    });
  });
});

describe('ColumnService clipboard paste transform', () => {
  it('applies pasted data from the focused cell by default', () => {
    const service = createColumnService(
      [
        { name: 'Alice', role: 'Engineer' },
        { name: 'Ben', role: 'Designer' },
      ],
      [{ prop: 'name' }, { prop: 'role' }],
    );

    const result = service.getTransformedDataToApply({
      start: { x: 0, y: 0 },
      data: [['Alpha']],
    });

    expect(result).toEqual({
      changed: {
        0: { name: 'Alpha' },
      },
      range: { x: 0, y: 0, x1: 0, y1: 0 },
    });
  });

  it('fills the provided target range from a single clipboard cell', () => {
    const service = createColumnService(
      [
        { name: 'Alice', role: 'Engineer' },
        { name: 'Ben', role: 'Designer' },
      ],
      [{ prop: 'name' }, { prop: 'role' }],
    );

    const result = service.getTransformedDataToApply({
      start: { x: 0, y: 0 },
      data: [['Alpha']],
      targetRange: { x: 0, y: 0, x1: 1, y1: 1 },
    });

    expect(result).toEqual({
      changed: {
        0: { name: 'Alpha', role: 'Alpha' },
        1: { name: 'Alpha', role: 'Alpha' },
      },
      range: { x: 0, y: 0, x1: 1, y1: 1 },
    });
  });

  it('skips readonly cells inside the target range', () => {
    const service = createColumnService(
      [
        { name: 'Alice', role: 'Engineer' },
        { name: 'Ben', role: 'Designer' },
      ],
      [{ prop: 'name' }, { prop: 'role', readonly: true }],
    );

    const result = service.getTransformedDataToApply({
      start: { x: 0, y: 0 },
      data: [['Alpha']],
      targetRange: { x: 0, y: 0, x1: 1, y1: 1 },
    });

    expect(result).toEqual({
      changed: {
        0: { name: 'Alpha' },
        1: { name: 'Alpha' },
      },
      range: { x: 0, y: 0, x1: 1, y1: 1 },
    });
  });

  it('returns an empty result for empty clipboard data', () => {
    const service = createColumnService(
      [{ name: 'Alice' }],
      [{ prop: 'name' }],
    );

    const result = service.getTransformedDataToApply({
      start: { x: 0, y: 0 },
      data: [],
      targetRange: { x: 0, y: 0, x1: 0, y1: 0 },
    });

    expect(result).toEqual({
      changed: {},
      range: null,
    });
  });
});

describe('ColumnService cell models', () => {
  it('reads one column per cell instead of copying the column list', () => {
    const service = createColumnService(
      [{ name: 'Alice', role: 'Engineer' }],
      [{ prop: 'name' }, { prop: 'role', readonly: true }],
    );
    const getter = jest.spyOn(service, 'columns', 'get');

    const model = service.rowDataModel(0, 1);
    const props = service.mergeProperties(0, 1, {}, model);

    expect(model.prop).toBe('role');
    expect(model.value).toBe('Engineer');
    expect(props.class).toMatchObject({ disabled: true });
    expect(getter).not.toHaveBeenCalled();
  });
});
