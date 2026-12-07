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
  it('preserves visible-order plugin calls before and after the proxy reorder', () => {
    const dimensions = new DimensionProvider(new ViewportProvider(), {
      realSizeChanged: jest.fn(),
    });
    const provider = new DataProvider(dimensions);
    provider.setData([{ id: 0 }, { id: 1 }, { id: 2 }, { id: 3 }]);
    const rows = provider.stores.rgRow;
    const sizes = () => dimensions.stores.rgRow.store.get('sizes');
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
    const dimensions = new DimensionProvider(new ViewportProvider(), {
      realSizeChanged: jest.fn(),
    });
    const provider = new DataProvider(dimensions);
    provider.setData([{ id: 0 }, { id: 1 }, { id: 2 }, { id: 3 }]);
    const sizes = () => dimensions.stores.rgRow.store.get('sizes');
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
    const dimensions = new DimensionProvider(new ViewportProvider(), {
      realSizeChanged: jest.fn(),
    });
    const provider = new DataProvider(dimensions);
    provider.setData([{ id: 0 }, { id: 1 }, { id: 2 }, { id: 3 }], 'rgRow');
    dimensions.setCustomSizes('rgRow', { 2: 50, 3: 70 });
    provider.setTrimmed({ filter: { 0: true } });
    expect(dimensions.stores.rgRow.store.get('sizes')).toEqual({
      1: 50,
      2: 70,
    });
    provider.setTrimmed({ grouping: [false, true] });
    expect(provider.stores.rgRow.store.get('items')).toEqual([2, 3]);
    expect(dimensions.stores.rgRow.store.get('sizes')).toEqual({
      0: 50,
      1: 70,
    });
    provider.setTrimmed({ grouping: [false, false] });
    expect(provider.stores.rgRow.store.get('items')).toEqual([1, 2, 3]);
    expect(dimensions.stores.rgRow.store.get('sizes')).toEqual({
      1: 50,
      2: 70,
    });
  });
});
