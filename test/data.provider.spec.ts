import { DataProvider } from '../src/services/data.provider';
import DimensionProvider from '../src/services/dimension.provider';
import ViewportProvider from '../src/services/viewport.provider';
import { rowTypes } from '../src/store';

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

  it('writes range updates through the visible projection and within their row partition', () => {
    const { provider, rows } = setup(4);
    provider.setData([{ id: 'top' }], 'rowPinStart');
    provider.setData([{ id: 'bottom' }], 'rowPinEnd');
    rows.setData({ proxyItems: [3, 1, 0, 2] });
    provider.setTrimmed({ filter: { 1: true } });
    expect(rows.store.get('items')).toEqual([3, 0, 2]);

    provider.setRangeData(
      { 0: { value: 'last' }, 1: { value: 'first' } },
      'rgRow',
    );
    provider.setRangeData({ 0: { value: 'pinned' } }, 'rowPinStart');

    expect(rows.store.get('source')).toEqual([
      { id: 0, value: 'first' },
      { id: 1 },
      { id: 2 },
      { id: 3, value: 'last' },
    ]);
    expect(provider.getModel(0, 'rowPinStart')).toEqual({
      id: 'top',
      value: 'pinned',
    });
    expect(provider.getModel(0, 'rowPinEnd')).toEqual({ id: 'bottom' });
  });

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
