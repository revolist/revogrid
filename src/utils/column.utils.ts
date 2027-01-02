import isArray from 'lodash/isArray';
import reduce from 'lodash/reduce';

import type {
  ColumnData,
  ColumnGrouping,
  ColumnProp,
  ColumnRegular,
  ColumnTypes,
  DataType,
  DimensionCols,
  ViewSettingSizeProp,
} from '@type';
import { columnTypes, type Group as StoreGroup } from '@store';

export type ColumnItems = Record<DimensionCols, ColumnRegular[]>;
export interface ColumnGroup extends StoreGroup {
  level: number;
}
export type ColumnGroupingCollection = Record<DimensionCols, ColumnGroup[]>;

export function getCellData(val?: any) {
  if (typeof val === 'undefined' || val === null) {
    return '';
  }
  return val;
}

export function getCellRaw(model: DataType = {}, column?: ColumnRegular) {
  if (!column) {
    return;
  }
  if (column.cellParser) {
    return column.cellParser(model, column);
  }
  return model[column.prop];
}

export function getCellDataParsed(model: DataType, column: ColumnRegular) {
  return getCellData(getCellRaw(model, column));
}

/**
 * Column collection definition.
 * Used to access indexed data for columns.
 * Can be accessed via different events.
 */
export type ColumnCollection = {
  /**
   * Columns as they are in stores
   */
  columns: Record<DimensionCols, ColumnRegular[]>;
  /**
   * Columns indexed by prop for quick access, it's possible to have multiple columns with same prop but not recommended
   */
  columnByProp: Record<ColumnProp, ColumnRegular[]>;
  /**
   * Grouped columns
   */
  columnGrouping: ColumnGroupingCollection;
  /**
   * Max level of grouping
   */
  maxLevel: number;
  /**
   * Sorting
   */
  sort: Record<ColumnProp, ColumnRegular>;
};

/**
 * Get column type from column data
 */
export function getColumnType(rgCol: ColumnRegular): DimensionCols {
  if (rgCol.pin) {
    return rgCol.pin;
  }
  return 'rgCol';
}

export function getColumnSizes(cols: ColumnRegular[]): ViewSettingSizeProp {
  const res: ViewSettingSizeProp = {};
  for (const [i, c] of cols.entries()) {
    if (c.size) {
      res[i] = c.size;
    }
  }
  return res;
}

/**
 * Check if column is grouping column
 */
export function isColGrouping(
  colData: ColumnGrouping | ColumnRegular,
): colData is ColumnGrouping {
  return !!(colData as ColumnGrouping).children;
}

/**
 * This function is used to create a collection of columns.
 */
export function getColumns(
  columns: ColumnData,
  level = 0,
  types?: ColumnTypes,
  resFromRoot?: Partial<ColumnCollection>,
): ColumnCollection {
  const collection: ColumnCollection = {
    // columns as they are in stores per type
    columns: {
      rgCol: [],
      colPinStart: [],
      colPinEnd: [],
    },
    // columns indexed by prop for quick access
    columnByProp: {},
    // column grouping
    columnGrouping: {
      rgCol: [],
      colPinStart: [],
      colPinEnd: [],
    },
    // sorting
    sort: {},
    // max depth level for column grouping
    maxLevel: level,
  };

  return reduce(
    columns,
    (res: ColumnCollection, colData: ColumnGrouping | ColumnRegular) => {
      // Grouped column
      if (isColGrouping(colData)) {
        res = gatherGroup(
          res,
          colData,
          getColumns(colData.children, level + 1, types, res),
          resFromRoot?.columns,
          level,
        );
        return res;
      }
      // Column type
      const columnDefinitionFromType =
        colData.columnType && types?.[colData.columnType];
      // Regular column
      const regularColumn = {
        ...columnDefinitionFromType,
        ...colData,
      };
      // Regular column, no Pin
      if (!regularColumn.pin) {
        res.columns.rgCol.push(regularColumn);
        // Pin
      } else {
        res.columns[regularColumn.pin].push(regularColumn);
      }
      if (regularColumn.order) {
        defineOwn(res.sort, regularColumn.prop, regularColumn);
      }
      // it's possible that some columns have same prop, but better to avoid it
      columnsWithProp(res.columnByProp, regularColumn.prop).push(regularColumn);

      // trigger setup hook if present
      regularColumn.beforeSetup?.(regularColumn);
      return res;
    },
    collection,
  );
}

/**
 * Set an own entry of a prop-keyed map. Assigning `__proto__` would replace
 * the map's prototype instead of adding an entry; every other inherited key
 * of a plain object is a writable data property, so assignment is safe.
 */
function defineOwn<T>(map: Record<ColumnProp, T>, prop: ColumnProp, value: T) {
  if (prop !== '__proto__') {
    map[prop] = value;
    return;
  }
  Object.defineProperty(map, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/**
 * Own entry of the prop index. A plain lookup would return inherited members
 * for props such as `constructor` or `toString`.
 */
function columnsWithProp(
  columnByProp: ColumnCollection['columnByProp'],
  prop: ColumnProp,
): ColumnRegular[] {
  const columns = columnByProp[prop];
  if (columns !== undefined && Object.hasOwn(columnByProp, prop)) {
    return columns;
  }
  const created: ColumnRegular[] = [];
  defineOwn(columnByProp, prop, created);
  return created;
}

/**
 * Append items one by one. Spreading into `push` passes every item as an
 * argument and overflows the call stack for very large arrays. Like spread,
 * appends only the items present at the call, even when `target === items`.
 */
function appendAll<T>(target: T[], items: readonly T[]) {
  const count = items.length;
  for (let i = 0; i < count; i++) {
    target.push(items[i]);
  }
}

/**
 * Merge the gathered children of a column group into `res`, in place.
 * Adds the group's column indexes per viewport, rebases nested groups,
 * and merges sorting and the prop index. Returns `res`.
 */
export function gatherGroup<T extends ColumnCollection>(
  res: T,
  colData: ColumnGrouping,
  collection: T,
  existingColumnsByType?: ColumnCollection['columns'],
  level = 0,
): T {
  // group template
  const group: ColumnGroup = {
    ...colData,
    level,
    indexes: [],
  };

  // check columns for update
  columnTypes.forEach((type) => {
    const resultItem = res.columns[type];
    const collectionItem = collection.columns[type];

    // if column data
    if (isArray(resultItem) && isArray(collectionItem)) {
      // fill grouping
      const itemLength = collectionItem.length;
      if (itemLength) {
        const columnLength =
          (existingColumnsByType?.[type]?.length ?? 0) + resultItem.length;
        // fill columns
        appendAll(resultItem, collectionItem);

        // fill indexes per each viewport
        res.columnGrouping[type].push({
          ...group,
          indexes: Array.from(
            { length: itemLength },
            (_, i) => columnLength + i,
          ),
        });
      }
    }
  });
  // merge column groupings; known viewports only, never inherited keys
  for (const key of columnTypes) {
    const collectionItem = collection.columnGrouping[key];
    if (!collectionItem?.length) {
      continue;
    }
    const delta = existingColumnsByType?.[key]?.length ?? 0;
    const rebasedItem =
      delta > 0
        ? collectionItem.map((group) => ({
            ...group,
            indexes: group.indexes.map((i) => i + delta),
          }))
        : collectionItem;
    appendAll(res.columnGrouping[key], rebasedItem);
  }
  res.maxLevel = Math.max(res.maxLevel, collection.maxLevel);

  // Merge in place: rebuilding these maps for every group is O(n²).
  // Own keys only, defined rather than assigned (see defineOwn).
  // Missing maps are tolerated, as the former spread merge did.
  res.sort ??= {};
  res.columnByProp ??= {};
  const { sort = {}, columnByProp = {} } = collection;
  for (const prop of Object.keys(sort)) {
    defineOwn(res.sort, prop, sort[prop]);
  }
  for (const prop of Object.keys(columnByProp)) {
    // A prop can repeat across groups; keep every column in declaration order.
    appendAll(columnsWithProp(res.columnByProp, prop), columnByProp[prop]);
  }
  return res;
}

function findColumn(
  columns: ColumnData,
  prop: ColumnProp,
): ColumnRegular | undefined {
  for (const c of columns) {
    if (isColGrouping(c)) {
      const found = findColumn(c.children, prop);
      if (found) {
        return found;
      }
    } else if (c.prop === prop) {
      return c;
    }
  }
  return undefined;
}

export function getColumnByProp(
  columns: ColumnData,
  prop: ColumnProp,
): ColumnRegular | undefined {
  return findColumn(columns, prop);
}
