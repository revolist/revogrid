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
 * A grouping view. Source rows retain their original array slots;
 * group headers are separate models addressed by projection-local IDs.
 *
 * IDs identify headers only within this projection; -1 is reserved for
 * not-found. Data slots are non-negative indexes in the original source.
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
      getGroupValue ? (getGroupValue(model, prop) ?? emptyGroupValue) : model[prop] ?? emptyGroupValue,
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
      const expanded = parentExpanded && (expandedAll || (Object.hasOwn(prevExpanded, mergedIds) && !!prevExpanded[mergedIds]));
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

/** Group expansion is stored on synthetic models, independently of row data. */
export function getProjectedExpansion(
  rows?: ReadonlyMap<number, DataType>,
): Record<string, boolean> {
  const expanded: Record<string, boolean> = Object.create(null);
  rows?.forEach(row => {
    if (row[GROUP_EXPANDED]) expanded[row[PSEUDO_GROUP_ITEM_VALUE]] = true;
  });
  return expanded;
}

/** Recalculate grouping-only trims by traversing the untrimmed grouped order. */
export function getProjectedGroupingTrim(
  order: readonly number[],
  rows: ReadonlyMap<number, DataType>,
): Record<number, boolean> {
  const trimmed: Record<number, boolean> = {};
  const expanded: boolean[] = [];
  for (const id of order) {
    const group = rows.get(id);
    if (group) {
      const depth = Number(group[GROUP_DEPTH]);
      expanded.length = depth;
      const parentExpanded = depth === 0 || expanded[depth - 1];
      if (!parentExpanded) trimmed[id] = true;
      expanded.push(!!parentExpanded && !!group[GROUP_EXPANDED]);
    } else if (expanded.length && !expanded[expanded.length - 1]) {
      trimmed[id] = true;
    }
  }
  return trimmed;
}

/** Toggle a header; collapse also closes its descendant groups. */
export function toggleProjectedGroup(
  order: readonly number[],
  rows: ReadonlyMap<number, DataType>,
  id: number,
): Map<number, DataType> | undefined {
  const model = rows.get(id);
  if (!model) return;
  const start = order.indexOf(id);
  if (start < 0) return;
  const next = new Map(rows);
  const expanded = !model[GROUP_EXPANDED];
  const depth = Number(model[GROUP_DEPTH]);
  next.set(id, { ...model, [GROUP_EXPANDED]: expanded });
  if (!expanded) {
    for (let i = start + 1; i < order.length; i++) {
      const child = rows.get(order[i]);
      if (!child) continue;
      if (Number(child[GROUP_DEPTH]) <= depth) break;
      next.set(order[i], { ...child, [GROUP_EXPANDED]: false });
    }
  }
  return next;
}

/**
 * Hide headers with no matching data descendants. Scan the grouped order once
 * rather than rescanning every subtree for every group header.
 */
export function filterProjectedGroups(
  order: readonly number[],
  rows: ReadonlyMap<number, DataType>,
  filter: Record<number, boolean>,
): Record<number, boolean> {
  const trimmed: Record<number, boolean> = {};
  for (const key in filter) {
    const id = Number(key);
    if (id >= 0 && filter[id]) trimmed[id] = true;
  }
  // A stack of open groups with a matching data descendant.
  const stack: { id: number; visible: boolean }[] = [];
  function close() {
    const group = stack.pop()!;
    if (!group.visible) trimmed[group.id] = true;
    else if (stack.length) stack[stack.length - 1].visible = true;
  }
  for (const id of order) {
    const group = rows.get(id);
    if (group) {
      const depth = Number(group[GROUP_DEPTH]);
      while (stack.length > depth) close();
      stack.push({ id, visible: false });
    } else if (!trimmed[id] && stack.length) {
      stack[stack.length - 1].visible = true;
    }
  }
  while (stack.length) close();
  return trimmed;
}
