import { WCAGPlugin } from '../src/plugins/wcag';
import { createStore } from '@stencil/store';
import ColumnDataProvider from '../src/services/column.data.provider';

describe('WCAGPlugin', () => {
  it('counts represented pinned rows in global indices and tracks item replacements', () => {
    const revogrid = document.createElement('div') as HTMLRevoGridElement;
    const stores = {
      rowPinStart: { store: createStore({ source: [{}, {}], items: [0, 1] }) },
      rgRow: { store: createStore({ source: [{}, {}, {}], items: [0, 1, 2] }) },
      rowPinEnd: { store: createStore({ source: [{}], items: [0] }) },
    };
    const columnProvider = new ColumnDataProvider();
    columnProvider.stores.colPinStart.updateData([{ prop: 'id' }]);
    const plugin = new WCAGPlugin(revogrid, {
      data: { stores },
      column: columnProvider,
    } as never);
    expect(plugin.treegridAttributes).toMatchObject({
      'aria-rowcount': 7,
      'aria-colcount': 1,
    });
    const sourceReads = Object.values(stores).map(({ store }) =>
      jest.spyOn(store, 'get'),
    );

    const column: Record<string, any> = {};
    revogrid.dispatchEvent(
      new CustomEvent('beforecolumnsset', {
        detail: {
          columns: { colPinStart: [], rgCol: [column], colPinEnd: [] },
        },
      }),
    );
    for (const [type, index] of [
      ['rowPinStart', '2'],
      ['rgRow', '4'],
      ['rowPinEnd', '7'],
    ]) {
      expect(
        column.cellProperties({ type, rowIndex: 0 })['aria-rowindex'],
      ).toBe(index);
      const node = { $attrs$: {} };
      revogrid.dispatchEvent(
        new CustomEvent('beforerowrender', {
          detail: { node, rowType: type, item: { itemIndex: 0 } },
        }),
      );
      expect(node.$attrs$).toMatchObject({ 'aria-rowindex': index });
    }

    for (const sourceRead of sourceReads) {
      expect(sourceRead).not.toHaveBeenCalled();
    }
    stores.rgRow.store.set('source', [{ edited: true }, {}, {}, {}]);
    expect(plugin.treegridAttributes['aria-rowcount']).toBe(7);

    stores.rowPinStart.store.set('items', [0]);
    expect(plugin.treegridAttributes['aria-rowcount']).toBe(6);
    expect(
      column.cellProperties({ type: 'rgRow', rowIndex: 0 })['aria-rowindex'],
    ).toBe('3');
    plugin.destroy();
    const disposedRowCount = plugin.treegridAttributes['aria-rowcount'];
    stores.rgRow.store.set('items', [0, 1]);
    expect(plugin.treegridAttributes['aria-rowcount']).toBe(disposedRowCount);
  });

  it('uses one-based ARIA indices for headers, rows, and data cells', () => {
    const revogrid = document.createElement('div') as HTMLRevoGridElement;
    const firstColumn: Record<string, any> = {};
    const secondColumn: Record<string, any> = {};
    const store = {
      get: () => [],
      onChange: () => () => {},
    };
    const columnProvider = new ColumnDataProvider();
    const plugin = new WCAGPlugin(revogrid, {
      column: columnProvider,
      data: {
        stores: {
          rowPinStart: { store },
          rgRow: { store },
          rowPinEnd: { store },
        },
      },
    } as never);

    revogrid.dispatchEvent(
      new CustomEvent('beforecolumnsset', {
        detail: {
          columns: {
            colPinStart: [],
            rgCol: [firstColumn, secondColumn],
            colPinEnd: [],
          },
        },
      }),
    );

    // The real renderer calls properties with current viewport coordinates,
    // after the column provider applies the beforecolumnsset payload.
    columnProvider.stores.rgCol.updateData([
      firstColumn,
      secondColumn,
    ] as never);
    expect(plugin.treegridAttributes['aria-colcount']).toBe(2);
    expect(firstColumn.columnProperties({ index: 0 })).toMatchObject({
      role: 'columnheader',
      'aria-colindex': '1',
    });
    expect(secondColumn.columnProperties({ index: 1 })).toMatchObject({
      'aria-colindex': '2',
    });

    const firstCellProperties = firstColumn.cellProperties({
      type: 'rgRow',
      rowIndex: 0,
      colType: 'rgCol',
      colIndex: 0,
    });

    expect(firstCellProperties).toMatchObject({
      role: 'gridcell',
      'aria-colindex': '1',
      'aria-rowindex': '2',
    });
    expect(
      secondColumn.cellProperties({
        type: 'rgRow',
        rowIndex: 4,
        colType: 'rgCol',
        colIndex: 1,
      }),
    ).toMatchObject({
      'aria-colindex': '2',
      'aria-rowindex': '6',
    });

    const node = { $attrs$: {} };
    revogrid.dispatchEvent(
      new CustomEvent('beforerowrender', {
        detail: {
          node,
          item: { itemIndex: 4 },
          rowType: 'rgRow',
        },
      }),
    );

    expect(node.$attrs$).toMatchObject({
      role: 'row',
      'aria-rowindex': '6',
    });
    // Reorder only the visible order (as the native drag plugin does).
    columnProvider.stores.rgCol.store.set('items', [1, 0]);
    expect(secondColumn.columnProperties({ index: 0 })['aria-colindex']).toBe(
      '1',
    );
    expect(
      firstColumn.cellProperties({
        type: 'rgRow',
        rowIndex: 0,
        colType: 'rgCol',
        colIndex: 1,
      })['aria-colindex'],
    ).toBe('2');
    // Preserve logical slots of hidden columns rather than compressing the count.
    columnProvider.stores.rgCol.store.set('proxyItems', [1, 0]);
    columnProvider.stores.rgCol.addTrimmed({ test: { 1: true } });
    expect(firstColumn.columnProperties({ index: 0 })['aria-colindex']).toBe(
      '2',
    );
    expect(plugin.treegridAttributes['aria-colcount']).toBe(2);
    plugin.destroy();
  });
});
