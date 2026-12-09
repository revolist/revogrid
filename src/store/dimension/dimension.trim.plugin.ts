import isEmpty from 'lodash/isEmpty';
import type { DimensionSettingsState } from '@type';
import type { Observable, PluginSubscribe } from '../../utils';
import type { TrimmedEntity } from '../dataSource/trimmed.plugin';

type IsTrimmed = (physicalIndex: number) => boolean;
/** Retain full-order sizes and publish their visible projection. */
export const trimmedPlugin = (storeService: {
  store: Observable<DimensionSettingsState>;
  setSizes: (k: DimensionSettingsState['sizes']) => void;
  /** Trim layers not merged into `trimmed` yet. */
  getDeferredTrimLayers?: () => readonly TrimmedEntity[] | undefined;
  /** True while deferred layers are written to `trimmed`; sizes are already projected for them. */
  isMaterializingTrim?: () => boolean;
}) => {
  let publishedSizes: DimensionSettingsState['sizes'] | null = null;
  let untrimmedSizes: DimensionSettingsState['sizes'] | null = null;
  let order: readonly number[] | undefined;
  let pendingVisibleSizes:
    | {
        sizes: DimensionSettingsState['sizes'];
        isTrimmed: IsTrimmed;
        order: readonly number[];
      }
    | undefined;

  const cacheUntrimmedSizes = (sizes: DimensionSettingsState['sizes']) => {
    untrimmedSizes = sizes;
    pendingVisibleSizes = undefined;
  };

  const getUntrimmedSizes = () => {
    if (pendingVisibleSizes) {
      cacheUntrimmedSizes(
        unprojectSizes(
          pendingVisibleSizes.sizes,
          untrimmedSizes,
          pendingVisibleSizes.isTrimmed,
          pendingVisibleSizes.order,
        ),
      );
    }
    return untrimmedSizes ?? storeService.store.get('sizes');
  };

  const publish = (sizes: DimensionSettingsState['sizes']) => {
    publishedSizes = sizes;
    storeService.setSizes(sizes);
  };

  const projectSizes = (trim: DimensionSettingsState['trimmed']) => {
    untrimmedSizes = getUntrimmedSizes();
    publish(
      trim && !isEmpty(trim)
        ? removeMultipleAndShift(untrimmedSizes, trim, order)
        : { ...untrimmedSizes },
    );
  };

  const subscription: PluginSubscribe<DimensionSettingsState> = {
    set(key, val) {
      switch (key) {
        case 'sizes': {
          // prevent changes after trimming
          if (publishedSizes === val) {
            publishedSizes = null;
            return;
          }
          untrimmedSizes = null;
          pendingVisibleSizes = undefined;
          break;
        }
        case 'trimmed': {
          if (storeService.isMaterializingTrim?.()) return;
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
    getOrder: () => order,
    /** Whether any custom size exists, visible or hidden by a trim. */
    hasSizes() {
      return (
        !!pendingVisibleSizes ||
        hasKeys(storeService.store.get('sizes')) ||
        (!!untrimmedSizes && hasKeys(untrimmedSizes))
      );
    },
    getUntrimmedSizes,
    cacheUntrimmedSizes,
    previewVisibleSizes(sizes: DimensionSettingsState['sizes']) {
      untrimmedSizes = getUntrimmedSizes();
      publish(sizes);
    },
    setVisibleSizes(sizes: DimensionSettingsState['sizes']) {
      // Check deferred layers directly: merging them can cost a frame on large grids.
      const layers = storeService.getDeferredTrimLayers?.();
      const trim = layers ? null : storeService.store.get('trimmed');
      if (!order || (!layers && (!trim || isEmpty(trim)))) {
        storeService.setSizes(sizes);
        return;
      }

      if (layers) {
        // Callers may change a layer in place later, so place the sizes now.
        // The walk stops at the last sized row, so it is cheap near the top.
        cacheUntrimmedSizes(
          unprojectSizes(
            sizes,
            getUntrimmedSizes(),
            (physicalIndex) => layers.some((layer) => !!layer[physicalIndex]),
            order,
          ),
        );
        publish(sizes);
        return;
      }

      // Resize previews can update every frame. Reconcile only the last write
      // before a caller needs the full-order sizes again.
      pendingVisibleSizes = {
        sizes,
        isTrimmed: (physicalIndex) => !!trim?.[physicalIndex],
        order,
      };
      publish(sizes);
    },
    setUntrimmedSizes(sizes: DimensionSettingsState['sizes']) {
      cacheUntrimmedSizes(sizes);
      projectSizes(storeService.store.get('trimmed'));
    },
  };
};

function hasKeys(sizes: DimensionSettingsState['sizes']) {
  for (const key in sizes) {
    if (Object.hasOwn(sizes, key)) return true;
  }
  return false;
}

function unprojectSizes(
  sizes: DimensionSettingsState['sizes'],
  previous: DimensionSettingsState['sizes'] | null,
  isTrimmed: IsTrimmed,
  order: readonly number[],
) {
  const full: DimensionSettingsState['sizes'] = {};
  for (const index in previous) {
    if (isTrimmed(order[Number(index)])) full[index] = previous[index];
  }
  let remaining = Object.keys(sizes).length;
  let visible = 0;
  for (let index = 0; index < order.length && remaining; index++) {
    if (isTrimmed(order[index])) continue;
    const size = sizes[visible++];
    if (size !== undefined) {
      full[index] = size;
      remaining--;
    }
  }
  return full;
}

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
