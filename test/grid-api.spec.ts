import { RevoGridComponent } from '../src/components/revoGrid/revo-grid';

describe('targeted cell updates', () => {
  it('writes all regions before redrawing each changed cell once', async () => {
    const grid = new RevoGridComponent() as any;
    const rows = { rgRow: [{ name: 'old' }], rowPinStart: [{ name: 'top' }] };
    const updateCell = jest.fn(async () => {
      expect(rows.rgRow[0].name).toBe('last');
      expect(rows.rowPinStart[0].name).toBe('pinned');
    });
    Object.defineProperty(grid, 'element', { value: { querySelector: jest.fn(() => ({ updateCell })) } });
    grid.columnProvider = { getColumn: (col: number) => col === 0 ? { prop: 'name' } : undefined };
    grid.dataProvider = {
      getModel: (row: number, type: keyof typeof rows) => rows[type]?.[row],
      setCellData: ({ type, rowIndex, prop, val }: any, mutate: boolean) => {
        expect(mutate).toBe(false);
        rows[type as keyof typeof rows][rowIndex][prop] = val;
      },
    };
    await grid.setDataAtCells([
      { row: 0, col: 0, val: 'first' },
      { row: 0, col: 0, val: 'last' },
      { row: 0, col: 0, val: 'pinned', rowType: 'rowPinStart' },
      { row: 9, col: 0, val: 'ignored' },
      { row: 0, col: 9, val: 'ignored' },
    ]);
    expect(updateCell).toHaveBeenCalledTimes(2);
    expect(grid.element.querySelector).toHaveBeenCalledTimes(2);
  });
});
