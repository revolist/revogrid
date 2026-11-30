import { RevoGridComponent } from '../src/components/revoGrid/revo-grid';

describe('plugin lookup', () => {
  it('returns a promise for name, constructor and missing lookups', async () => {
    const grid = new RevoGridComponent();
    class Plugin {
      readonly name = 'Example';
    }
    const plugin = new Plugin();
    grid.pluginService.add(plugin);

    await expect(grid.getPlugin(Plugin)).resolves.toBe(plugin);
    await expect(grid.getPlugin('EXAMPLE')).resolves.toBe(plugin);
    await expect(grid.getPlugin('missing')).resolves.toBeUndefined();

    grid.pluginService.remove(plugin);
    await expect(grid.getPlugin(Plugin)).resolves.toBeUndefined();
    await expect(grid.getPlugin('example')).resolves.toBeUndefined();
  });
});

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

  it('persists updates in unmounted regions and waits for mounted redraws', async () => {
    const grid = new RevoGridComponent() as any;
    const rows = { rgRow: [{ name: 'old' }], rowPinStart: [{ name: 'top' }] };
    let finishRedraw!: () => void;
    const redraw = new Promise<void>(resolve => {
      finishRedraw = resolve;
    });
    const updateCell = jest.fn(() => redraw);
    const querySelector = jest.fn((selector: string) =>
      selector.includes('type="rgRow"') ? { updateCell } : null,
    );
    Object.defineProperty(grid, 'element', { value: { querySelector } });
    grid.columnProvider = { getColumn: (col: number) => col === 0 ? { prop: 'name' } : undefined };
    grid.dataProvider = {
      getModel: (row: number, type: keyof typeof rows) => rows[type]?.[row],
      setCellData: ({ type, rowIndex, prop, val }: any) => {
        rows[type as keyof typeof rows][rowIndex][prop] = val;
      },
    };

    let completed = false;
    const completion = grid.setDataAtCells([
      { row: 0, col: 0, val: 'changed' },
      { row: 0, col: 0, rowType: 'rowPinStart', val: 'pinned' },
    ]).then(() => {
      completed = true;
    });

    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(completed).toBe(false);
    expect(rows.rgRow[0].name).toBe('changed');
    expect(rows.rowPinStart[0].name).toBe('pinned');
    expect(updateCell).toHaveBeenCalledTimes(1);
    expect(updateCell).toHaveBeenCalledWith({ row: 0, col: 0 });
    expect(querySelector).toHaveBeenCalledTimes(2);

    finishRedraw();
    await completion;
    expect(completed).toBe(true);
  });
});
