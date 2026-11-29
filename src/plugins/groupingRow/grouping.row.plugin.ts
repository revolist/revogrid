import {
  getPhysical,
  columnTypes,
  type DSourceState,
  type Trimmed,
  type TrimmedEntity,
} from '@store';
import type { ColumnRegular, DataType, DimensionRows, PluginProviders } from '@type';
import type { Observable, ColumnCollection } from '../../utils';
import { BasePlugin } from '../base.plugin';
import { FILTER_TRIMMED_TYPE } from '../filter/filter.plugin';
import { SortingPlugin, hasActiveSorting } from '../sorting/sorting.plugin';
import {
  BEFORE_GROUPING_APPLY_EVENT,
  GROUP_COLUMN_PROP,
  GROUP_EXPAND_EVENT,
  GROUP_EXPANDED,
  GROUPING_ROW_TYPE,
  PSEUDO_GROUP_COLUMN,
  PSEUDO_GROUP_ITEM_ID,
} from './grouping.const';
import type { GroupingOptions, OnExpandEvent } from './grouping.row.types';
import { isGrouping, isGroupingColumn } from './grouping.service';
import { TRIMMED_GROUPING } from './grouping.trimmed.service';
import {
  gatherGroupingProjection,
  filterProjectedGroups,
  getProjectedExpansion,
  getProjectedGroupingTrim,
  toggleProjectedGroup,
} from './grouping.projection';

export * from './grouping.const';
export * from './grouping.row.expand.service';
export * from './grouping.row.types';
export * from './grouping.service';
export * from './grouping.row.renderer';

export class GroupingRowPlugin extends BasePlugin {
  private options?: GroupingOptions;
  private epoch = 0;
  /** In-flight input, so callbacks that change grouping use the incoming rows. */
  private pendingSource?: DataType[];

  getStore(
    type: DimensionRows = GROUPING_ROW_TYPE,
  ): Observable<DSourceState<DataType, DimensionRows>> {
    return this.providers.data.stores[type].store;
  }

  constructor(revogrid: HTMLRevoGridElement, providers: PluginProviders) {
    super(revogrid, providers);
  }

  private onExpand({ virtualIndex, model }: OnExpandEvent) {
    const store = this.getStore();
    const rows = store.get('syntheticRows');
    const order = store.get('groupingOrder');
    if (!rows || !order) return;
    const id = getPhysical(store, virtualIndex);
    const current = rows.get(id);
    // Ignore an event originating from a previous projection.
    if (!current || (model && model !== current)) return;
    const next = toggleProjectedGroup(order, rows, id);
    if (!next) return;
    if (current[GROUP_EXPANDED]) void this.revogrid.clearFocus();
    store.set('syntheticRows', next);
    void this.revogrid.addTrimmed(getProjectedGroupingTrim(order, next), TRIMMED_GROUPING);
  }

  /** Expand or collapse every group without touching the data source or order. */
  setAllGroupsExpanded(expanded: boolean): void {
    if (!this.options?.props?.length) return;
    this.options = { ...this.options, expandedAll: expanded, prevExpanded: {} };
    const store = this.getStore();
    const rows = store.get('syntheticRows');
    const order = store.get('groupingOrder');
    if (!rows || !order) return;
    const next = new Map<number, DataType>();
    rows.forEach((row, id) => next.set(id, { ...row, [GROUP_EXPANDED]: expanded }));
    if (!expanded) void this.revogrid.clearFocus();
    store.set('syntheticRows', next);
    void this.revogrid.addTrimmed(getProjectedGroupingTrim(order, next), TRIMMED_GROUPING);
  }

  private setColumnGrouping(cols?: ColumnRegular[]) {
    if (cols?.length) {
      cols[0][PSEUDO_GROUP_COLUMN] = true;
      return true;
    }
    return false;
  }

  private setColumns({ columns }: ColumnCollection) {
    for (const type of columnTypes) {
      if (this.setColumnGrouping(columns[type])) break;
    }
  }

  private onDrag(e: CustomEvent<{ from: number; to: number; rowType?: DimensionRows }>) {
    const { from, to, rowType = GROUPING_ROW_TYPE } = e.detail;
    if (rowType !== GROUPING_ROW_TYPE) return;
    const store = this.getStore();
    const items = store.get('items');
    const order = store.get('proxyItems');
    const rows = store.get('syntheticRows');
    const start = order.indexOf(items[from]);
    const end = order.indexOf(items[to]);
    // Include both endpoints and hidden headers: a move cannot cross groups.
    for (let i = Math.min(start, end); i <= Math.max(start, end); i++) {
      if (rows?.has(order[i])) {
        e.preventDefault();
        return;
      }
    }
  }

  private filterGroups(trimmed: TrimmedEntity): TrimmedEntity {
    const store = this.getStore();
    const rows = store.get('syntheticRows');
    const order = store.get('groupingOrder');
    return rows && order ? filterProjectedGroups(order, rows, trimmed) : trimmed;
  }

  private remapDefinitions(previous: ReadonlyMap<number, DataType> | undefined,
    next: ReadonlyMap<number, DataType>, sourceLength: number) {
    const definitions = this.providers.dimension.getRowDefinitions();
    const key = (row: DataType) =>
      JSON.stringify([row[GROUP_COLUMN_PROP], row[PSEUDO_GROUP_ITEM_ID]]);
    const ids = new Map<string, number>();
    next.forEach((row, id) => ids.set(key(row), id));
    let changed = false;
    const remapped = definitions.flatMap(definition => {
      if (definition.type !== GROUPING_ROW_TYPE) return [definition];
      if (definition.index >= 0 && definition.index < sourceLength) return [definition];
      const old = previous?.get(definition.index);
      const id = old ? ids.get(key(old)) : undefined;
      if (id === definition.index) return [definition];
      changed = true;
      return id === undefined ? [] : [{ ...definition, index: id }];
    });
    if (changed) {
      this.providers.dimension.setRowDefinitions(remapped);
      this.providers.data.syncRowProjectionDimensions(
        GROUPING_ROW_TYPE, this.revogrid.disableVirtualY,
      );
    }
  }

  /**
   * Install the view over the current physical source, or replace that source
   * as part of a grid source assignment. A regroup never installs new records.
   */
  private rebuild(resetExpansion = false) {
    const epoch = ++this.epoch;
    const store = this.getStore();
    const replacement = this.pendingSource;
    const sourceUpdate = replacement !== undefined;
    const source = replacement ?? store.get('source');
    const previousRows = store.get('syntheticRows');
    const options = this.options ?? {};
    const sorting = this.providers.plugins.getByClass(SortingPlugin);
    const sorted = !!sorting?.sortingPromise || hasActiveSorting(sorting?.sorting);
    const currentOrder = store.get('groupingOrder');
    const ordered = replacement !== undefined
      ? source.map((_, index) => index)
      : sorted
        ? currentOrder ?? source.map((_, index) => index)
        : store.get('proxyItems');
    // Normalize the view order once before planning: only data occurrences.
    const seen = new Set<number>();
    const dataIndexes = ordered.filter(id => {
      if (!Number.isSafeInteger(id) || id < 0 || id >= source.length ||
        seen.has(id) || isGrouping(source[id])) return false;
      seen.add(id);
      return true;
    });
    const expanded = resetExpansion || (options.preserveGroupingOnUpdate === false && sourceUpdate)
      ? {}
      : getProjectedExpansion(previousRows);
    const projection = gatherGroupingProjection(source, dataIndexes, options.props ?? [], {
      ...options,
      prevExpanded: sourceUpdate && !resetExpansion
        ? expanded
        : { ...expanded, ...options.prevExpanded },
    });
    if (epoch !== this.epoch) return;

    const trimmed: Trimmed = {};
    const existing = store.get('trimmed');
    for (const type in existing) {
      if (type === TRIMMED_GROUPING || (sourceUpdate && type === FILTER_TRIMMED_TYPE)) continue;
      const dataTrim: TrimmedEntity = {};
      for (const key in existing[type]) {
        const id = Number(key);
        if (id >= 0 && id < source.length && existing[type][id]) dataTrim[id] = true;
      }
      trimmed[type] = type === FILTER_TRIMMED_TYPE
        ? filterProjectedGroups(projection.proxyItems, projection.syntheticRows, dataTrim)
        : dataTrim;
    }
    if (projection.depth) trimmed[TRIMMED_GROUPING] = projection.trimmed;

    this.revogrid.dispatchEvent(new CustomEvent(BEFORE_GROUPING_APPLY_EVENT));
    if (epoch !== this.epoch) return;
    this.providers.data.setRowProjection(projection, trimmed, {
      customRenderer: options.groupLabelTemplate,
      cellRenderer: options.groupCellTemplate,
    }, this.revogrid.disableVirtualY, replacement);
    this.remapDefinitions(previousRows, projection.syntheticRows, source.length);
    if (!sourceUpdate && hasActiveSorting(sorting?.sorting)) sorting?.reapplySorting();
  }

  /** Called after source event overrides, before the grid publishes its rows. */
  applySource(source: DataType[]): boolean {
    if (!this.options?.props?.length) return false;
    this.pendingSource = source;
    try {
      this.rebuild();
    } finally {
      this.pendingSource = undefined;
    }
    return true;
  }

  setGrouping(options: GroupingOptions) {
    if (!options.props?.length) {
      this.clearGrouping();
      return;
    }
    // An explicit default change also resets the existing groups.
    const resetExpansion = !!options.expandedAll !== !!this.options?.expandedAll;
    this.clearSubscriptions();
    this.options = options;
    for (const type of columnTypes) {
      if (this.setColumnGrouping(this.providers.column.getColumns(type))) {
        this.providers.column.refreshByType(type);
        break;
      }
    }
    this.addEventListener('beforecolumnsset', ({ detail }) => this.setColumns(detail));
    this.addEventListener('beforetrimmed', ({ detail }) => {
      if (detail.type !== GROUPING_ROW_TYPE || detail.trimmedType !== FILTER_TRIMMED_TYPE) return;
      const next = this.filterGroups(detail.trimmed);
      Object.keys(detail.trimmed).forEach(key => delete detail.trimmed[Number(key)]);
      Object.assign(detail.trimmed, next);
    });
    this.addEventListener('beforefiltertrimmed', ({ detail }) => {
      detail.itemsToFilter = this.filterGroups(detail.itemsToFilter);
    });
    this.addEventListener('beforecellfocus', e => {
      if (isGrouping(e.detail.model) && !this.getStore().get('groupingCellRenderer')) e.preventDefault();
    });
    this.addEventListener('roworderchanged', e => this.onDrag(e));
    this.addEventListener(GROUP_EXPAND_EVENT, e => this.onExpand(e.detail));
    // Rebuilding invokes user callbacks; a nested update must replace these listeners.
    this.rebuild(resetExpansion);
  }

  clearGrouping() {
    if (!this.options) return;
    this.epoch++;
    this.options = undefined;
    this.clearSubscriptions();
    for (const type of columnTypes) {
      const cols = this.providers.column.getColumns(type);
      let changed = false;
      cols.forEach(col => {
        if (isGroupingColumn(col)) {
          delete col[PSEUDO_GROUP_COLUMN];
          changed = true;
        }
      });
      if (changed) this.providers.column.refreshByType(type);
    }
    if (this.pendingSource !== undefined || this.getStore().get('groupingOrder')) this.rebuild();
  }

  destroy(): void {
    this.epoch++;
    super.destroy();
  }
}
