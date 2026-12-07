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
