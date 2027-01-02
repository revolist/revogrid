import { DataStore } from '../src/store/dataSource/data.store';
import {
  gatherTrimmedItems,
  getVisibleItems,
} from '../src/store/dataSource/trimmed.plugin';

describe('visible row projection', () => {
  it('clears a trim layer through a partial store update', () => {
    const dataStore = new DataStore('rgRow');
    dataStore.updateData([{ id: 1 }, { id: 2 }, { id: 3 }]);
    dataStore.addTrimmed({ grouping: { 0: true }, filter: { 2: true } });
    dataStore.addTrimmed({ grouping: undefined });
    expect(dataStore.store.get('items')).toEqual([0, 1]);
  });

  it('combines hidden rows while preserving proxy order and explicit untrim entries', () => {
    const grouping = Object.freeze([false, true, false, true, false]);
    const filtering = Object.freeze({ 0: true, 1: false, 3: false });
    const custom = Object.freeze({ 4: true });
    const proxy = [4, 2, 0, 3, 1, 5];
    expect(getVisibleItems(proxy, { grouping, filtering, custom })).toEqual([
      2, 5,
    ]);
    expect(getVisibleItems(proxy, { grouping, filtering: {} })).toEqual([
      4, 2, 0, 5,
    ]);
    expect(getVisibleItems(proxy, {})).toEqual(proxy);
  });

  it('copies a dense trim snapshot without aliasing the callers map', () => {
    const grouping = [true, false, true];
    const snapshot = gatherTrimmedItems({ grouping });
    grouping[0] = false;
    snapshot[1] = true;
    expect(snapshot[0]).toBe(true);
    expect(grouping[1]).toBe(false);
    expect(getVisibleItems([2, 1, 0], { grouping })).toEqual([1, 0]);
  });

  it('unions dense and sparse trim snapshots without changing either input', () => {
    const grouping = Object.freeze([true, false, false, true]);
    const filter = Object.freeze({ 0: false, 1: true });
    const custom = Object.freeze([false, false, true, false]);
    const combined = gatherTrimmedItems({ grouping, filter, custom });
    expect([0, 1, 2, 3].map((index) => combined[index])).toEqual([
      true,
      true,
      true,
      true,
    ]);
    combined[0] = false;
    expect(grouping[0]).toBe(true);
  });
});

describe('DataStore pending items', () => {
  it('keeps items hidden while trims and proxy order change', () => {
    const dataStore = new DataStore('rgRow');
    dataStore.updateData([{ id: 1 }, { id: 2 }, { id: 3 }]);

    dataStore.setItemsPending(true);
    dataStore.addTrimmed({ grouping: { 1: true } });
    dataStore.setData({ proxyItems: [2, 0, 1] });

    expect(dataStore.store.get('items')).toEqual([]);

    dataStore.setItemsPending(false);

    expect(dataStore.store.get('items')).toEqual([2, 0]);
  });

  it('keeps a replacement source hidden until pending state is released', () => {
    const dataStore = new DataStore('rgRow');
    dataStore.updateData([{ id: 1 }]);
    dataStore.setItemsPending(true);

    dataStore.updateData([{ id: 2 }, { id: 3 }]);

    expect(dataStore.store.get('items')).toEqual([]);

    dataStore.setItemsPending(false);

    expect(dataStore.store.get('items')).toEqual([0, 1]);
  });
});
