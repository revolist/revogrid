import { DataProvider } from '../src/services/data.provider';
import DimensionProvider from '../src/services/dimension.provider';
import ViewportProvider from '../src/services/viewport.provider';
import { gatherGroupingProjection } from '../src/plugins/groupingRow/grouping.projection';

describe('row dimensions after clearing grouping', () => {
  const createFlatView = (trimmed = {}) => {
    const dimension = new DimensionProvider(new ViewportProvider(), {
      realSizeChanged: jest.fn(),
    });
    const provider = new DataProvider(dimension);
    const source = [{ team: 'A' }, { team: 'B' }, { team: 'A' }];
    provider.setData(source);
    dimension.setRowDefinitions([{ type: 'rgRow', index: 1, size: 60 }]);
    provider.setRowProjection(
      gatherGroupingProjection(source, [0, 1, 2], ['team'], { expandedAll: true }),
      trimmed,
    );
    provider.setRowProjection(gatherGroupingProjection(source, [0, 2, 1], []), trimmed);
    return { provider, dimension };
  };

  it('keeps heights attached to source rows when a reordered flat view is trimmed', () => {
    const { provider, dimension } = createFlatView();
    expect(dimension.stores.rgRow.store.get('sizes')).toEqual({ 2: 60 });

    provider.setTrimmed({ custom: { 1: true } });

    expect(provider.stores.rgRow.store.get('items')).toEqual([0, 2]);
    expect(dimension.stores.rgRow.store.get('sizes')).toEqual({});

    provider.setTrimmed({ custom: {} });

    expect(provider.stores.rgRow.store.get('items')).toEqual([0, 2, 1]);
    expect(dimension.stores.rgRow.store.get('sizes')).toEqual({ 2: 60 });
  });

  it('restores a hidden row height when grouping is cleared with an active trim', () => {
    const { provider, dimension } = createFlatView({ custom: { 1: true } });
    expect(provider.stores.rgRow.store.get('items')).toEqual([0, 2]);
    expect(dimension.stores.rgRow.store.get('sizes')).toEqual({});

    provider.setTrimmed({ custom: {} });

    expect(provider.stores.rgRow.store.get('items')).toEqual([0, 2, 1]);
    expect(dimension.stores.rgRow.store.get('sizes')).toEqual({ 2: 60 });
  });

  it('preserves provider-owned sizes while combining trim layers in a flat view', () => {
    const { provider, dimension } = createFlatView();
    dimension.setCustomSizes('rgRow', { 0: 45 }, true);

    provider.setTrimmed({ custom: { 1: true } });
    expect(dimension.stores.rgRow.store.get('sizes')).toEqual({ 0: 45 });
    provider.setTrimmed({ filter: { 0: true } });
    expect(provider.stores.rgRow.store.get('items')).toEqual([2]);
    expect(dimension.stores.rgRow.store.get('sizes')).toEqual({});

    provider.setTrimmed({ custom: {} });
    expect(provider.stores.rgRow.store.get('items')).toEqual([2, 1]);
    expect(dimension.stores.rgRow.store.get('sizes')).toEqual({ 1: 60 });
    provider.setTrimmed({ filter: {} });
    expect(dimension.stores.rgRow.store.get('sizes')).toEqual({ 0: 45, 2: 60 });
  });
});
