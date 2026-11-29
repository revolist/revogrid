import { DataProvider } from '../src/services/data.provider';
import DimensionProvider from '../src/services/dimension.provider';
import ViewportProvider from '../src/services/viewport.provider';
import { rowTypes } from '../src/store';
import type { DataType } from '../src';
import { gatherGroupingProjection } from '../src/plugins/groupingRow/grouping.projection';

describe('DataProvider.refresh', () => {
  const createProvider = () =>
    new DataProvider(
      new DimensionProvider(new ViewportProvider(), {
        realSizeChanged: jest.fn(),
      }),
    );

  it('refreshes only the requested row type', () => {
    const provider = createProvider();
    const refreshItems = jest
      .spyOn(provider, 'refreshItems')
      .mockImplementation(() => undefined);

    provider.refresh('rowPinStart');

    expect(refreshItems.mock.calls).toEqual([['rowPinStart']]);
  });

  it('refreshes each row type once when refreshing all data', () => {
    const provider = createProvider();
    const refreshItems = jest
      .spyOn(provider, 'refreshItems')
      .mockImplementation(() => undefined);

    provider.refresh('all');

    expect(refreshItems.mock.calls).toEqual(rowTypes.map(type => [type]));
  });
});

describe('DataProvider edit targets', () => {
  const createProvider = () =>
    new DataProvider(
      new DimensionProvider(new ViewportProvider(), {
        realSizeChanged: jest.fn(),
      }),
    );

  const setup = () => {
    const provider = createProvider();
    const dataStore = provider.stores.rgRow;
    const shared = { team: 'A', value: 1 };
    const source: DataType[] = [shared, { team: 'B', value: 2 }, shared];
    dataStore.updateData(source);
    const projection = gatherGroupingProjection(source, [0, 1, 2], ['team'], {
      expandedAll: true,
    });
    dataStore.setRowProjection(
      projection.proxyItems,
      new Map(projection.syntheticRows),
      { grouping: projection.trimmed },
      projection.depth,
    );
    const cell = (rowIndex: number) => ({
      type: 'rgRow' as const,
      rowIndex,
      prop: 'value',
      val: 9,
      model: provider.getModel(rowIndex, 'rgRow'),
    });
    const range = () => ({
      type: 'rgRow' as const,
      data: { 1: { value: 7 }, 2: { value: 8 } },
      models: { 1: provider.getModel(1), 2: provider.getModel(2) },
    });
    return { provider, dataStore, store: dataStore.store, source, cell, range };
  };

  it('commits a valid cell edit to only the selected occurrence and refreshes its model', () => {
    const { provider, store, source, cell } = setup();
    const detail = cell(2);
    const target = provider.captureEditTarget(detail.type, detail.rowIndex);
    const original = detail.model;
    expect(provider.applyCellEdit(detail, target)).toBe(true);
    expect(store.get('source').map(row => row.value)).toEqual([1, 2, 9]);
    expect(source[0].value).toBe(1);
    expect(detail.model).toBe(provider.getModel(2));
    expect(detail.model).not.toBe(original);
  });

  it('rejects a delayed cell edit when identical object references swap physical slots', () => {
    const { provider, dataStore, store, cell } = setup();
    const detail = cell(1);
    const target = provider.captureEditTarget(detail.type, detail.rowIndex);
    dataStore.setData({ proxyItems: [-2, 2, 0, -3, 1] });
    expect(provider.getModel(1)).toBe(detail.model);
    expect(provider.applyCellEdit(detail, target)).toBe(false);
    expect(store.get('source').map(row => row.value)).toEqual([1, 2, 1]);
  });

  it('rejects an edit after source replacement even with the same row references', () => {
    const { provider, store, cell } = setup();
    const detail = cell(1);
    const target = provider.captureEditTarget(detail.type, detail.rowIndex);
    store.set('source', [...store.get('source')]);
    expect(provider.applyCellEdit(detail, target)).toBe(false);
  });

  it('rejects stale group header IDs after the synthetic collection is replaced', () => {
    const { provider, store, cell } = setup();
    const detail = cell(0);
    const target = provider.captureEditTarget(detail.type, detail.rowIndex);
    store.set('syntheticRows', new Map(store.get('syntheticRows')));
    expect(provider.getModel(0)).toBe(detail.model);
    expect(provider.applyCellEdit(detail, target)).toBe(false);
  });

  it('accepts a cell edit if another group changes but its data slot remains current', () => {
    const { provider, store, cell } = setup();
    const detail = cell(2);
    const target = provider.captureEditTarget(detail.type, detail.rowIndex);
    store.set('syntheticRows', new Map(store.get('syntheticRows')));
    expect(provider.applyCellEdit(detail, target)).toBe(true);
    expect(store.get('source').map(row => row.value)).toEqual([1, 2, 9]);
  });

  it('commits a current range and refreshes both edited models', () => {
    const { provider, store, range } = setup();
    const detail = range();
    const target = provider.captureEditTarget(detail.type);
    expect(provider.applyRangeEdit(detail, target)).toBe(true);
    expect(store.get('source').map(row => row.value)).toEqual([7, 2, 8]);
    expect(detail.models[1]).toBe(provider.getModel(1));
    expect(detail.models[2]).toBe(provider.getModel(2));
  });

  it.each(['cell', 'range'])('preserves sparse array rows and named properties during a %s edit', edit => {
    const provider = createProvider();
    const shared = Object.assign(new Array(3), { 0: 'Alice', 1: 1, team: 'A' });
    const source = [shared, shared];
    provider.stores.rgRow.updateData(source);
    const projection = gatherGroupingProjection(source, [0, 1], ['team'], {
      expandedAll: true,
    });
    provider.setRowProjection(projection, { grouping: projection.trimmed });

    if (edit === 'cell') {
      provider.setCellData({ type: 'rgRow', rowIndex: 2, prop: 1, val: 9 });
    } else {
      provider.setRangeData({ 2: { 1: 9 } }, 'rgRow');
    }

    const edited = provider.getModel(2);
    expect(Array.isArray(edited)).toBe(true);
    expect(edited.length).toBe(3);
    expect(Object.hasOwn(edited, 2)).toBe(false);
    expect(edited[1]).toBe(9);
    expect(edited.team).toBe('A');
    expect(edited).not.toBe(shared);
    expect(provider.getModel(1)).toBe(shared);
    expect(shared[1]).toBe(1);

    const regrouped = gatherGroupingProjection(
      provider.stores.rgRow.store.get('source'), [0, 1], ['team'],
    );
    expect(regrouped.syntheticRows.size).toBe(1);
  });

  it('rejects a stale range as a whole after the visible order changes', () => {
    const { provider, dataStore, store, range } = setup();
    const detail = range();
    const target = provider.captureEditTarget(detail.type);
    dataStore.setData({ proxyItems: [-2, 2, 0, -3, 1] });
    expect(provider.applyRangeEdit(detail, target)).toBe(false);
    expect(store.get('source').map(row => row.value)).toEqual([1, 2, 1]);
  });

  it('rejects a range when a target row was replaced without refreshing the store', () => {
    const { provider, dataStore, store, range } = setup();
    const detail = range();
    const target = provider.captureEditTarget(detail.type);
    const replacement = { team: 'A', value: 3 };
    dataStore.setSourceData({ 2: replacement }, false);

    expect(provider.applyRangeEdit(detail, target)).toBe(false);
    expect(store.get('source').map(row => row.value)).toEqual([1, 2, 3]);
    expect(store.get('source')[2]).toBe(replacement);
  });

  it('rejects a range when grouping is enabled during its edit event', () => {
    const provider = createProvider();
    const source = [{ team: 'A', value: 1 }, { team: 'B', value: 2 }];
    provider.stores.rgRow.updateData(source);
    const detail = {
      type: 'rgRow' as const,
      data: { 0: { value: 7 }, 1: { value: 8 } },
      models: { 0: source[0], 1: source[1] },
    };
    const target = provider.captureEditTarget(detail.type);
    const projection = gatherGroupingProjection(source, [0, 1], ['team'], {
      expandedAll: true,
    });
    provider.setRowProjection(projection, { grouping: projection.trimmed });

    expect(provider.applyRangeEdit(detail, target)).toBe(false);
    expect(source.map(row => row.value)).toEqual([1, 2]);
  });

  it('rejects a range when a synthetic header was replaced during its edit event', () => {
    const { provider, dataStore, store } = setup();
    const detail = {
      type: 'rgRow' as const,
      data: { 0: { value: 7 }, 1: { value: 8 } },
      models: { 0: provider.getModel(0), 1: provider.getModel(1) },
    };
    const target = provider.captureEditTarget(detail.type);
    const replacement = { ...detail.models[0], value: 3 };
    dataStore.setSourceData({ 0: replacement }, false);

    expect(provider.applyRangeEdit(detail, target)).toBe(false);
    expect(provider.getModel(0)).toBe(replacement);
    expect(provider.getModel(0).value).toBe(3);
    expect(store.get('source').map(row => row.value)).toEqual([1, 2, 1]);
  });

  it('rejects grouped edits when the original target is unavailable', () => {
    const { provider, store, cell } = setup();
    expect(provider.applyCellEdit(cell(1))).toBe(false);
    expect(store.get('source').map(row => row.value)).toEqual([1, 2, 1]);
  });

  it('keeps ordinary ungrouped edits unchanged', () => {
    const provider = createProvider();
    const source = [{ value: 1 }];
    provider.stores.rgRow.updateData(source);
    const detail = {
      type: 'rgRow' as const,
      rowIndex: 0,
      prop: 'value',
      val: 9,
      model: source[0],
    };
    const target = provider.captureEditTarget(detail.type, detail.rowIndex);
    expect(provider.applyCellEdit(detail, target)).toBe(true);
    expect(source[0].value).toBe(9);
    expect(detail.model).toBe(source[0]);
  });
});
