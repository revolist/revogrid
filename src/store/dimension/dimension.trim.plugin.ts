import { DimensionSettingsState } from '@type';
import type { Observable, PluginSubscribe } from '../../utils';
/**
 * Plugin for trimming
 *
 * 1.a. Retrieves the previous sizes value. Saves the resulting trimmed data as a new sizes value.
 * 1.b. Stores a reference to the trimmed data to prevent further changes.
 * 2. Removes multiple and shifts the data based on the trimmed value.
 */
export const trimmedPlugin = (storeService: {
  store: Observable<DimensionSettingsState>;
  setSizes: (k: DimensionSettingsState['sizes']) => void;
}) => {
  let trimmingObject: DimensionSettingsState['sizes'] | null = null;
  let trimmedPreviousSizes: DimensionSettingsState['sizes'] | null = null;
  let order: readonly number[] | undefined;

  const projectSizes = (trim: DimensionSettingsState['trimmed']) => {
    trimmedPreviousSizes ??= storeService.store.get('sizes');
    trimmingObject = trim
      ? removeMultipleAndShift(trimmedPreviousSizes, trim, order)
      : { ...trimmedPreviousSizes };
    storeService.setSizes(trimmingObject);
  };

  const subscription: PluginSubscribe<DimensionSettingsState> = {
    set(key, val) {
      switch (key) {
        case 'sizes': {
          // prevent changes after trimming
          if (trimmingObject && trimmingObject === val) {
            trimmingObject = null;
            return;
          }
          trimmedPreviousSizes = null;
          break;
        }
        case 'trimmed': {
          projectSizes(val as DimensionSettingsState['trimmed']);
          break;
        }
      }
    },
  };
  return {
    subscription,
    setOrder(items?: readonly number[]) {
      order = items;
    },
    getUntrimmedSizes() {
      return trimmedPreviousSizes ?? storeService.store.get('sizes');
    },
    setUntrimmedSizes(sizes: DimensionSettingsState['sizes']) {
      trimmedPreviousSizes = sizes;
      projectSizes(storeService.store.get('trimmed'));
    },
  };
};

function removeMultipleAndShift<T1, T2>(
  items: { [virtialIndex: number]: T1 },
  toRemove: { [virtialIndex: number]: T2 },
  order?: readonly number[],
): { [virtialIndex: number]: T1 } {
  const newItems: { [virtialIndex: number]: T1 } = {};
  const sortedIndexes = Object.keys(items || {})
    .map(Number)
    .sort((a, b) => a - b);
  const lastIndex = sortedIndexes[sortedIndexes.length - 1];
  let shift = 0;
  for (let i = 0; i <= lastIndex; i++) {
    if (toRemove[order?.[i] ?? i]) {
      shift++;

      // skip already removed
      if (items[i] !== undefined) {
        continue;
      }
    }
    if (items[i] !== undefined) {
      newItems[i - shift] = items[i];
    }
  }
  return newItems;
}
