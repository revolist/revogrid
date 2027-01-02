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

    expect(refreshItems.mock.calls).toEqual(rowTypes.map((type) => [type]));
  });
});

describe('DataProvider trim dimensions', () => {
  const setup = (count: number) => {
    const dimensions = new DimensionProvider(new ViewportProvider(), {
      realSizeChanged: jest.fn(),
    });
    const provider = new DataProvider(dimensions);
    provider.setData(Array.from({ length: count }, (_, id) => ({ id })));
    const rows = provider.stores.rgRow;
    const sizes = () => dimensions.stores.rgRow.store.get('sizes');
    return { dimensions, provider, rows, sizes };
  };

  it('keeps a RowMaster detail height on the duplicate row after an active trim clears', () => {
    const { dimensions, provider, rows, sizes } = setup(3);
    dimensions.setCustomSizes('rgRow', { 1: 55, 2: 65 });
    provider.setTrimmed({ filter: { 1: true } });
    rows.setData({ items: [0, 0, 2], proxyItems: [0, 0, 1, 2] });
    // Row Master shifts the old visible sizes after writing the projection.
    expect(sizes()).toEqual({ 1: 65 });
    dimensions.setCustomSizes('rgRow', { 1: 180, 2: sizes()[1] });
    provider.setTrimmed({ filter: {} });
    expect(rows.store.get('items')).toEqual([0, 0, 1, 2]);
    expect(sizes()).toEqual({ 1: 180, 2: 55, 3: 65 });

    provider.setTrimmed({ filter: { 1: true } });
    rows.setData({ items: [0, 2], proxyItems: [0, 1, 2] });
    expect(sizes()).toEqual({ 1: 180, 2: 65 });
    dimensions.setCustomSizes('rgRow', { 1: sizes()[2] });
    provider.setTrimmed({ filter: {} });
    expect(sizes()).toEqual({ 1: 55, 2: 65 });
  });

  it('keeps the visible height after a filter change between staging and committing a reorder', () => {
    const { dimensions, provider, rows, sizes } = setup(4);
    dimensions.setCustomSizes('rgRow', { 0: 46, 2: 70 });
    provider.setTrimmed({ filter: { 0: true } });
    dimensions.updateSizesPositionByNewDataIndexes(
      'rgRow',
      [2, 1, 3],
      [1, 2, 3],
    );
    provider.setTrimmed({ filter: { 0: true, 3: true } });
    rows.setData({ proxyItems: [2, 0, 1, 3] });
    provider.setTrimmed({ filter: {} });
    expect(rows.store.get('items')).toEqual([2, 0, 1, 3]);
    expect(sizes()).toEqual({ 0: 70, 1: 46 });
  });

  it('preserves visible-order plugin calls before and after the proxy reorder', () => {
    const { dimensions, provider, rows, sizes } = setup(4);
    dimensions.setCustomSizes('rgRow', { 0: 46, 2: 70 });
    provider.setTrimmed({ filter: { 0: true } });

    dimensions.updateSizesPositionByNewDataIndexes(
      'rgRow',
      [2, 1, 3],
      [1, 2, 3],
    );
    expect(sizes()).toEqual({ 0: 70 });
    rows.setData({ proxyItems: [2, 0, 1, 3] });
    provider.setTrimmed({ filter: {} });
    expect(sizes()).toEqual({ 0: 70, 1: 46 });

    provider.setTrimmed({ filter: { 0: true } });
    rows.setData({ proxyItems: [0, 1, 2, 3] });
    dimensions.updateSizesPositionByNewDataIndexes(
      'rgRow',
      [1, 2, 3],
      [2, 1, 3],
    );
    expect(sizes()).toEqual({ 1: 70 });
    provider.setTrimmed({ filter: {} });
    expect(sizes()).toEqual({ 0: 46, 2: 70 });
  });

  it('keeps visible provider updates and hidden sizes attached through trim changes', () => {
    const { dimensions, provider, sizes } = setup(4);
    dimensions.setCustomSizes('rgRow', { 0: 46, 2: 60 });
    provider.setTrimmed({ filter: { 0: true } });
    dimensions.setCustomSizes('rgRow', { 0: 81 }, true);
    provider.setTrimmed({ custom: {} });
    expect(sizes()).toEqual({ 0: 81, 1: 60 });
    provider.setTrimmed({ custom: { 1: true } });
    expect(sizes()).toEqual({ 0: 60 });
    dimensions.setCustomSizes('rgRow', { 0: 72 });
    provider.setTrimmed({ filter: {}, custom: {} });
    expect(sizes()).toEqual({ 0: 46, 1: 81, 2: 72 });
  });

  it('projects custom heights through every active trim layer', () => {
    const { dimensions, provider, sizes } = setup(4);
    dimensions.setCustomSizes('rgRow', { 2: 50, 3: 70 });
    provider.setTrimmed({ filter: { 0: true } });
    expect(sizes()).toEqual({
      1: 50,
      2: 70,
    });
    provider.setTrimmed({ grouping: [false, true] });
    expect(provider.stores.rgRow.store.get('items')).toEqual([2, 3]);
    expect(sizes()).toEqual({
      0: 50,
      1: 70,
    });
    provider.setTrimmed({ grouping: [false, false] });
    expect(provider.stores.rgRow.store.get('items')).toEqual([1, 2, 3]);
    expect(sizes()).toEqual({
      1: 50,
      2: 70,
    });
  });

  it('merges trim layers only when a reader or custom height needs them', () => {
    const { dimensions, provider, sizes } = setup(4);
    const dimension = dimensions.stores.rgRow;
    const trimWrites = jest.fn();
    dimension.store.on('set', (key) => {
      if (key === 'trimmed') trimWrites();
    });
    provider.setTrimmed({ filter: { 1: true } });
    provider.setTrimmed({ grouping: { 3: true } });
    expect(provider.stores.rgRow.store.get('items')).toEqual([0, 2]);
    expect(trimWrites).not.toHaveBeenCalled();
    // Viewport updates copy the state snapshot; that copy must not merge.
    expect({ ...dimension.getCurrentState() }).not.toHaveProperty('trimmed');
    expect(trimWrites).not.toHaveBeenCalled();
    expect(dimension.getCurrentState().trimmed).toEqual({ 1: true, 3: true });
    expect(dimension.store.get('trimmed')).toEqual({ 1: true, 3: true });
    expect(trimWrites).toHaveBeenCalledTimes(1);
    expect(sizes()).toEqual({});
  });

  it('projects heights added while trim layers are deferred', () => {
    const { dimensions, provider, sizes } = setup(4);
    provider.setTrimmed({ filter: { 1: true } });
    // Visible row 1 is physical row 2 while row 1 is hidden.
    dimensions.setCustomSizes('rgRow', { 1: 70 });
    dimensions.applyRowDefinitions('rgRow', { 3: 50 }, {});
    expect(sizes()).toEqual({ 1: 70, 2: 50 });
    provider.setTrimmed({ filter: {} });
    expect(sizes()).toEqual({ 2: 70, 3: 50 });
  });

  it('merges deferred trim layers once when rows are resized', () => {
    const { dimensions, provider, sizes } = setup(6);
    const trimWrites = jest.fn();
    dimensions.stores.rgRow.store.on('set', (key) => {
      if (key === 'trimmed') trimWrites();
    });
    provider.setTrimmed({ filter: { 0: true }, custom: { 2: true } });
    expect(provider.stores.rgRow.store.get('items')).toEqual([1, 3, 4, 5]);
    // Visible rows 1 and 2 are physical rows 3 and 4; as during a resize drag.
    dimensions.setCustomSizes('rgRow', { 1: 70 }, true);
    dimensions.setCustomSizes('rgRow', { 2: 45 }, true);
    expect(sizes()).toEqual({ 1: 70, 2: 45 });
    // The first size write merges; later writes reuse that merge.
    expect(trimWrites).toHaveBeenCalledTimes(1);
    provider.setTrimmed({ filter: {} });
    expect(provider.stores.rgRow.store.get('items')).toEqual([0, 1, 3, 4, 5]);
    expect(sizes()).toEqual({ 2: 70, 3: 45 });
    provider.setTrimmed({ custom: {} });
    expect(sizes()).toEqual({ 3: 70, 4: 45 });
  });

  it('keeps heights on their rows when a deferred layer is changed in place', () => {
    const { dimensions, provider, sizes } = setup(3);
    const layer: Record<number, boolean> = { 0: true };
    provider.setTrimmed({ external: layer });
    // Visible row 0 is physical row 1.
    dimensions.setCustomSizes('rgRow', { 0: 70 });
    delete layer[0];
    provider.setTrimmed({ external: layer });
    expect(provider.stores.rgRow.store.get('items')).toEqual([0, 1, 2]);
    expect(sizes()).toEqual({ 1: 70 });
  });

  it('keeps sizes past the last row when deferred trim layers are empty', () => {
    const { dimensions, provider, sizes } = setup(3);
    provider.setTrimmed({ filter: {} });
    dimensions.setCustomSizes('rgRow', { 1: 40, 5: 70 });
    provider.setTrimmed({ filter: { 0: true } });
    expect(sizes()).toEqual({ 0: 40, 4: 70 });
  });

  it('keeps the row of a size written before a layer changes in place', () => {
    const { dimensions, provider, sizes } = setup(4);
    const layer: Record<number, boolean> = { 0: true };
    provider.setTrimmed({ external: layer });
    dimensions.setCustomSizes('rgRow', { 0: 70 });
    layer[1] = true;
    provider.setTrimmed({ external: {} });
    expect(sizes()).toEqual({ 1: 70 });
  });

  it('merges trim layers immediately once custom heights exist', () => {
    const { dimensions, provider, sizes } = setup(4);
    dimensions.applyRowDefinitions('rgRow', { 3: 50 }, {});
    const trimWrites = jest.fn();
    dimensions.stores.rgRow.store.on('set', (key) => {
      if (key === 'trimmed') trimWrites();
    });
    provider.setTrimmed({ filter: { 0: true } });
    expect(trimWrites).toHaveBeenCalledTimes(1);
    expect(sizes()).toEqual({ 2: 50 });
  });

  it('drops deferred trim layers when the source is replaced', () => {
    const { dimensions, provider } = setup(3);
    provider.setTrimmed({ filter: { 0: true } });
    provider.setData([{ id: 'a' }, { id: 'b' }]);
    expect(provider.stores.rgRow.store.get('items')).toEqual([0, 1]);
    expect(dimensions.stores.rgRow.store.get('trimmed')).toBeNull();
  });

  it('drops deferred trim layers when the dimension is reset', () => {
    const { dimensions, provider } = setup(3);
    provider.setTrimmed({ filter: { 0: true } });
    dimensions.stores.rgRow.drop();
    expect(dimensions.stores.rgRow.store.get('trimmed')).toBeNull();
  });

  it('keeps the row order when dimensions are trimmed directly', () => {
    const { dimensions, provider, sizes } = setup(3);
    dimensions.setCustomSizes('rgRow', { 1: 60 });
    dimensions.setTrimmed({ filter: { 1: true } }, 'rgRow');
    dimensions.setCustomSizes('rgRow', { 0: 48, 1: 75 });
    provider.setTrimmed({ filter: {} });
    expect(sizes()).toEqual({ 0: 48, 1: 60, 2: 75 });
  });

  it('moves row heights after a source refresh and direct proxy reorder', () => {
    const { dimensions, rows, sizes } = setup(3);
    dimensions.setCustomSizes('rgRow', { 0: 55 });
    rows.refresh();
    const order = [2, 0, 1];
    rows.store.set('proxyItems', order);
    dimensions.updateSizesPositionByNewDataIndexes('rgRow', order, [0, 1, 2]);

    expect(rows.store.get('items')).toEqual(order);
    expect(sizes()).toEqual({ 1: 55 });
  });

  it('keeps row heights by position when a plugin renumbers the physical indexes', () => {
    const { dimensions, provider, rows, sizes } = setup(3);
    dimensions.setCustomSizes('rgRow', { 2: 65 });
    rows.setData({ proxyItems: [2, 0, 1] });
    const source = rows.store.get('source');
    rows.store.set('source', [source[2], source[0], source[1]]);
    rows.store.set('proxyItems', [0, 1, 2]);
    provider.setTrimmed({ filter: { 1: true } });
    expect(sizes()).toEqual({ 0: 65 });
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
