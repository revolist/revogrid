import { RevoGridComponent } from '../src/components/revoGrid/revo-grid';
import ColumnDataProvider from '../src/services/column.data.provider';
import { DataProvider } from '../src/services/data.provider';
import DimensionProvider from '../src/services/dimension.provider';
import ViewportProvider from '../src/services/viewport.provider';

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
  it('updates virtual rows in place and waits for subscribers after the full batch', async () => {
    const grid = new RevoGridComponent();
    const columns = new ColumnDataProvider();
    const dimensions = new DimensionProvider(new ViewportProvider(), { realSizeChanged: jest.fn() });
    const data = new DataProvider(dimensions);
    grid.columnProvider = columns;
    grid.dataProvider = data;
    columns.dataSources.rgCol.updateData([{ prop: 'name' }]);
    columns.dataSources.colPinEnd.updateData([{ prop: 0 }]);

    const body = data.stores.rgRow;
    const top = data.stores.rowPinStart;
    const rows = [{ name: 'trimmed' }, { name: 'old' }, { name: 'offscreen' }];
    const pinned = [{ 0: 'top' }];
    body.updateData(rows);
    top.updateData(pinned);
    body.addTrimmed({ manual: { 0: true } });
    const items = body.store.get('items');
    const sourceChanged = jest.fn();
    body.store.onChange('source', sourceChanged);

    let finishRedraw!: () => void;
    const redraw = new Promise<void>(resolve => { finishRedraw = resolve; });
    const onUpdates = jest.fn(() => {
      expect(rows).toEqual([{ name: 'trimmed' }, { name: 'last' }, { name: 'retained' }]);
      expect(pinned).toEqual([{ 0: 'pinned' }]);
      return redraw;
    });
    const unsubscribe = body.onCellUpdates(onUpdates);
    const completed = jest.fn();
    const completion = grid.setDataAtCells([
      { row: 0, col: 0, val: 'first' },
      { row: 0, col: 0, val: 'last' },
      { row: 1, col: 0, val: 'retained' },
      { row: 0, col: 0, rowType: 'rowPinStart', colType: 'colPinEnd', val: 'pinned' },
      { row: 9, col: 0, val: 'ignored' },
      { row: 0, col: 9, val: 'ignored' },
    ]).then(completed);

    await Promise.resolve();
    expect(completed).not.toHaveBeenCalled();
    expect(onUpdates).toHaveBeenCalledTimes(1);
    expect(onUpdates).toHaveBeenCalledWith(new Map([[0, new Set(['name'])], [1, new Set(['name'])]]));
    expect(body.store.get('source')).toBe(rows);
    expect(body.store.get('items')).toBe(items);
    expect(sourceChanged).not.toHaveBeenCalled();

    finishRedraw();
    await completion;
    expect(completed).toHaveBeenCalledTimes(1);
    unsubscribe();
    await grid.setDataAtCells([{ row: 0, col: 0, val: undefined }]);
    expect(rows[1].name).toBeUndefined();
    expect(onUpdates).toHaveBeenCalledTimes(1);
  });

  it('notifies subscribers of completed writes when a later row rejects the update', async () => {
    const dimensions = new DimensionProvider(new ViewportProvider(), { realSizeChanged: jest.fn() });
    const data = new DataProvider(dimensions);
    const body = data.stores.rgRow;
    body.updateData([{ name: 'before' }, Object.freeze({ name: 'frozen' })]);
    const columns = new ColumnDataProvider();
    columns.dataSources.rgCol.updateData([{ prop: 'name' }]);
    const onUpdates = jest.fn();
    body.onCellUpdates(onUpdates);

    await expect(data.setDataAtCells([
      { row: 0, col: 0, val: 'after' },
      { row: 1, col: 0, val: 'rejected' },
    ], columns)).rejects.toThrow(TypeError);

    expect(data.getModel(0).name).toBe('after');
    expect(data.getModel(1).name).toBe('frozen');
    expect(onUpdates).toHaveBeenCalledTimes(1);
    expect(onUpdates).toHaveBeenCalledWith(new Map([[0, new Set(['name'])]]));
  });
});
