import type { ColumnProp, DataType } from '@type';
import {
  GROUP_COLUMN_PROP,
  GROUP_DEPTH,
  GROUP_EXPANDED,
  PSEUDO_GROUP_ITEM,
  PSEUDO_GROUP_ITEM_ID,
  PSEUDO_GROUP_ITEM_VALUE,
} from './grouping.const';
import type { ExpandedOptions } from './grouping.row.types';
import { isGrouping } from './grouping.service';

type GroupTree = Map<unknown, GroupTree | number[]>;

/**
 * A candidate grouping view. Source rows retain their original array slots;
 * group headers are separate models addressed by projection-local IDs.
 *
 * This is a planning primitive, not a live-store update. In particular, callers
 * must not publish negative IDs through existing store APIs yet. The IDs only
 * identify headers within this projection and -1 is reserved for not-found.
 */
export interface GroupingProjection {
  proxyItems: number[];
  syntheticRows: ReadonlyMap<number, DataType>;
  trimmed: Record<number, boolean>;
  depth: number;
}

/**
 * Build a grouping projection over an explicit, untrimmed order of source
 * occurrences. Repeated object references in different source slots are valid.
 * Repeated indexes (e.g. master/detail placeholders) are not leaf occurrences.
 *
 * The caller owns source lifetime/revision validation and publication. Custom
 * callbacks are invoked as in legacy grouping and may themselves change state.
 * Neither this function nor its grouping tree writes metadata to data records.
 */
export function gatherGroupingProjection(
  source: readonly DataType[],
  dataIndexes: readonly number[],
  columnProps: readonly ColumnProp[],
  {
    prevExpanded = {},
    expandedAll = false,
    getGroupValue,
    emptyGroupValue = '',
  }: ExpandedOptions = {},
): GroupingProjection {
  const groupedItems: GroupTree = new Map();
  const proxyItems: number[] = [];
  const syntheticRows = new Map<number, DataType>();
  const trimmed: Record<number, boolean> = {};
  const seen = new Set<number>();
  const depth = columnProps.length;

  for (const index of dataIndexes) {
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= source.length ||
      seen.has(index)
    ) {
      throw new RangeError('Invalid or repeated grouping source index');
    }
    seen.add(index);
    const model = source[index];
    if (model == null) continue;
    if (isGrouping(model)) {
      throw new Error('Grouping projection expects data rows, not group headers');
    }
    if (!depth) {
      proxyItems.push(index);
      continue;
    }

    const keys = columnProps.map(prop =>
      getGroupValue ? getGroupValue(model, prop) : model[prop] ?? emptyGroupValue,
    );
    let groups = groupedItems;
    for (let level = 0; level < keys.length; level++) {
      const key = keys[level];
      if (level === keys.length - 1) {
        if (!groups.has(key)) groups.set(key, []);
        (groups.get(key) as number[]).push(index);
      } else {
        if (!groups.has(key)) groups.set(key, new Map());
        groups = groups.get(key) as GroupTree;
      }
    }
  }

  function append(groups: GroupTree, parentIds: unknown[], parentExpanded: boolean) {
    const level = parentIds.length;
    groups.forEach((children, groupId) => {
      const levelIds = [...parentIds, groupId];
      const mergedIds = levelIds.join(',');
      const expanded = parentExpanded && (expandedAll || !!prevExpanded[mergedIds]);
      const groupIndex = -2 - syntheticRows.size;

      syntheticRows.set(groupIndex, {
        [PSEUDO_GROUP_ITEM]: groupId,
        [GROUP_DEPTH]: level,
        [PSEUDO_GROUP_ITEM_ID]: JSON.stringify(levelIds),
        [PSEUDO_GROUP_ITEM_VALUE]: mergedIds,
        [GROUP_EXPANDED]: expanded,
        [GROUP_COLUMN_PROP]: columnProps[level],
        [columnProps[level]]: groupId,
      });
      proxyItems.push(groupIndex);
      if (!parentExpanded && level) trimmed[groupIndex] = true;

      if (Array.isArray(children)) {
        // Append one at a time; spreading a large leaf exceeds JS call limits.
        for (const index of children) {
          proxyItems.push(index);
          if (!expanded) trimmed[index] = true;
        }
      } else {
        append(children, levelIds, expanded);
      }
    });
  }

  append(groupedItems, [], true);
  return { proxyItems, syntheticRows, trimmed, depth };
}
