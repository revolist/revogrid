import { Observable, PluginSubscribe } from '../../utils';
import { DSourceState, GDataType } from './data.store';

export type TrimmedEntity = { [physicalIndexInSource: number]: boolean };
export type Trimmed = Record<string, TrimmedEntity>;

/**
 * Hide items from main collection
 * But keep them in store
 */
export const trimmedPlugin = <T extends GDataType>(
  store: Observable<DSourceState<T, any>>,
): PluginSubscribe<DSourceState<T, any>> => ({
  set(k, newVal) {
    switch (k) {
      case 'trimmed': {
        // set trimmed items in store
        store.set(
          'items',
          getVisibleItems(store.get('proxyItems'), newVal as Trimmed),
        );
        break;
      }
    }
  },
});

export function gatherTrimmedItems(trimmedItems: Trimmed) {
  const layers = getTrimmedLayers(trimmedItems);
  const dense = layers.find(Array.isArray);
  const trimmed: TrimmedEntity = dense ? dense.slice() : {};

  for (const layer of layers) {
    if (layer === dense) continue;
    // Keep dense maps indexed even when a sparse filter/custom layer is active.
    if (Array.isArray(layer)) {
      layer.forEach((value, index) => {
        trimmed[index] = trimmed[index] || value;
      });
      continue;
    }
    for (const index in layer) {
      trimmed[index] = trimmed[index] || layer[index];
    }
  }
  return trimmed;
}

function getTrimmedLayers(trimmedItems: Trimmed) {
  const layers: TrimmedEntity[] = [];
  for (const type in trimmedItems) {
    // Partial trim updates can explicitly clear a layer with undefined.
    if (trimmedItems[type]) layers.push(trimmedItems[type]);
  }
  return layers;
}

/**
 * Preserve proxy order while removing physical indexes hidden by any trim
 * layer.
 */
export function getVisibleItems(proxyItems: number[], trimmedItems: Trimmed) {
  const layers = getTrimmedLayers(trimmedItems);
  // Read each layer directly. Building a union first duplicates dense grouping
  // maps on every individual expand/collapse, even when only a few rows change.
  const items: number[] = [];
  rows: for (const index of proxyItems) {
    for (const layer of layers) {
      if (layer[index]) continue rows;
    }
    items.push(index);
  }
  return items;
}
