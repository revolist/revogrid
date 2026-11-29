import {
  getPhysical,
  setItems,
  columnTypes,
  type TrimmedEntity,
  type DSourceState,
} from '@store';
import type {
  ColumnRegular,
  DataType,
  DimensionRows,
  PluginProviders,
} from '@type';

import { BasePlugin } from '../base.plugin';
import { FILTER_TRIMMED_TYPE } from '../filter/filter.plugin';
import { SortingPlugin, hasActiveSorting } from '../sorting/sorting.plugin';

import type { Observable, ColumnCollection } from '../../utils';
import {
  BEFORE_GROUPING_APPLY_EVENT,
  GROUP_EXPAND_EVENT,
  GROUP_EXPANDED,
  GROUP_DEPTH,
  GROUPING_ROW_TYPE,
  PSEUDO_GROUP_COLUMN,
  PSEUDO_GROUP_ITEM_ID,
} from './grouping.const';
import { doExpand, doCollapse } from './grouping.row.expand.service';
import { GroupingSourceIdentity } from './grouping.source-identity';
import type {
  BeforeSourceSetEvent,
  ExpandedOptions,
  GroupingOptions,
  OnExpandEvent,
} from './grouping.row.types';
import {
  gatherGrouping,
  getExpanded,
  getSource,
  isGrouping,
  isGroupingColumn,
} from './grouping.service';
import {
  convertGroupingIndex,
  filterOutEmptyGroupRows,
  processDoubleConversionTrimmed,
  TRIMMED_GROUPING,
} from './grouping.trimmed.service';

export * from './grouping.const';
export * from './grouping.row.expand.service';
export * from './grouping.row.types';
export * from './grouping.service';
export * from './grouping.row.renderer';

/** Only a plain, unfiltered array proves the incoming physical order. */
function incomingSourceIndexes(
  input: DataType[],
  rows: DataType[],
): number[] | undefined {
  if (Object.getPrototypeOf(input) !== Array.prototype) return;
  if (input.constructor !== Array || Object.hasOwn(input, 'filter')) return;
  if (input.filter !== Array.prototype.filter) return;
  if (input.length !== rows.length) return;
  return rows.map((_, index) => index);
}

function safelyCaptureIncomingSourceIndexes(
  input: DataType[],
  rows: DataType[],
): number[] | undefined {
  try {
    return incomingSourceIndexes(input, rows);
  } catch {
    // Provenance cannot change how grouping handles unusual source objects.
    return undefined;
  }
}

export class GroupingRowPlugin extends BasePlugin {
  private options: GroupingOptions | undefined;
  private readonly sourceIdentity = new GroupingSourceIdentity();
  private sourceEpoch: object = {};

  private readonly clearInactiveOrEmptySourceIdentity = (event: CustomEvent<BeforeSourceSetEvent>) => {
    if (this.options?.props?.length && event.detail.source.length) return;
    this.sourceEpoch = {};
    this.sourceIdentity.clear();
  };

  private isCurrentSource(origin: readonly DataType[], epoch: object): boolean {
    return this.revogrid.source === origin && this.sourceEpoch === epoch;
  }

  /**
   * Resolve a current grouped model to its original source array index.
   * `physicalIndex` is the row's current physical store index, not its
   * visible index. Returns undefined if no source mapping exists. A null
   * result means a mapping existed but failed validation; callers must not
   * infer that row's identity from its values.
   */
  getGroupedSourceIndex(
    row: DataType,
    physicalIndex: number,
  ): number | null | undefined {
    if (this.getStore().get('source')[physicalIndex] !== row) return null;
    return this.sourceIdentity.get(this.revogrid.source, row, physicalIndex);
  }

  getStore(
    type: DimensionRows = GROUPING_ROW_TYPE,
  ): Observable<DSourceState<DataType, DimensionRows>> {
    return this.providers.data.stores[type].store;
  }

  constructor(
    revogrid: HTMLRevoGridElement,
    providers: PluginProviders,
  ) {
    super(revogrid, providers);
    // This listener remains active while grouping subscriptions are cleared.
    revogrid.addEventListener('beforesourceset', this.clearInactiveOrEmptySourceIdentity);
  }

  destroy(): void {
    this.revogrid.removeEventListener('beforesourceset', this.clearInactiveOrEmptySourceIdentity);
    this.sourceIdentity.clear();
    super.destroy();
  }

  // expand event triggered
  private onExpand({ virtualIndex }: OnExpandEvent) {
    const store = this.getStore();
    const source = store.get('source');
    let newTrimmed = store.get('trimmed')[TRIMMED_GROUPING];

    const i = getPhysical(store, virtualIndex);
    const isExpanded = getExpanded(source[i]);
    if (!isExpanded) {
      const { trimmed, items: expandedItems } = doExpand(
        virtualIndex,
        source,
        store.get('items'),
      );
      newTrimmed = { ...newTrimmed, ...trimmed };
      if (expandedItems) {
        setItems(store, expandedItems);
      }
    } else {
      const { trimmed } = doCollapse(i, source);
      newTrimmed = { ...newTrimmed, ...trimmed };
      this.revogrid.clearFocus();
    }

    store.set('source', source);
    this.revogrid.addTrimmed(newTrimmed, TRIMMED_GROUPING);
  }

  /**
   * Expand or collapse every group without regrouping the source.
   * Preserves sorting, non-grouping trims, physical row indexes and row sizes.
   * Also sets the default expansion policy for subsequent source updates.
   * Find this plugin through `await grid.getPlugins()`.
   */
  setAllGroupsExpanded(expanded: boolean): void {
    if (!this.options?.props?.length) return;
    this.options = { ...this.options, expandedAll: expanded, prevExpanded: {} };
    const store = this.getStore();
    const source = store.get('source');
    const trimmed: TrimmedEntity = {};
    let inGroup = false;
    for (let index = 0; index < source.length; index++) {
      const row = source[index];
      if (isGrouping(row)) {
        row[GROUP_EXPANDED] = expanded;
        inGroup = true;
        if (!expanded && row[GROUP_DEPTH] > 0) trimmed[index] = true;
      } else if (!expanded && inGroup) {
        trimmed[index] = true;
      }
    }
    if (!expanded) void this.revogrid.clearFocus();
    store.set('source', source);
    // The normal trimmed pipeline combines this with filtering/custom trims,
    // updates dimensions and notifies consumers once.
    void this.revogrid.addTrimmed(trimmed, TRIMMED_GROUPING);
  }

  private setColumnGrouping(cols?: ColumnRegular[]) {
    // if 0 column as holder
    if (cols?.length) {
      cols[0][PSEUDO_GROUP_COLUMN] = true;
      return true;
    }
    return false;
  }

  private setColumns({ columns }: ColumnCollection) {
    for (let type of columnTypes) {
      if (this.setColumnGrouping(columns[type])) {
        break;
      }
    }
  }

  // evaluate drag between groups
  private onDrag(e: CustomEvent<{ from: number; to: number }>) {
    const { from, to } = e.detail;
    const isDown = to - from >= 0;
    const source = this.getStore().get('source');
    const items = this.getStore().get('items');
    let i = isDown ? from : to;
    const end = isDown ? to : from;
    for (; i < end; i++) {
      const model = source[items[i]];
      const isGroup = isGrouping(model);
      if (isGroup) {
        e.preventDefault();
        return;
      }
    }
  }

  private beforeTrimmedApply(trimmed: Record<number, boolean>, type: string) {
    /** Filter trim must keep group headers in sync with their visible children. */
    if (type === FILTER_TRIMMED_TYPE) {
      const source = this.getStore().get('source');
      const updatedTrimmed = filterOutEmptyGroupRows(source, trimmed);
      Object.keys(trimmed).forEach(index => delete trimmed[Number.parseInt(index, 10)]);
      Object.assign(trimmed, updatedTrimmed);
    }
  }

  private beforeFilterTrimmed(trimmed: Record<number, boolean>) {
    const source = this.getStore().get('source');
    return filterOutEmptyGroupRows(source, trimmed);
  }

  /**
   * Sorting changes proxy order without changing the physical source baseline.
   * Other proxy changes, such as row dragging, are user-authored source order
   * and must be retained when grouping is rebuilt.
   */
  private isSortingActiveOrPending(sortingPlugin?: SortingPlugin) {
    return !!sortingPlugin?.sortingPromise || hasActiveSorting(sortingPlugin?.sorting);
  }

  /**
   * Starts global source update with group clearing and applying new one
   * Initiated when need to reapply grouping
   */
  private doSourceUpdate(options?: ExpandedOptions) {
    /**
     * Get source without grouping
     * @param newOldIndexMap - provides us mapping with new indexes vs old indexes, we would use it for trimmed mapping
     */
    const store = this.getStore();
    const sortingPlugin = this.providers.plugins.getByClass(SortingPlugin);
    const currentSource = store.get('source');
    const origin = this.revogrid.source;
    const epoch = this.sourceEpoch;
    if (!this.sourceIdentity.hasOrigin(origin) && !store.get('groupingDepth'))
      this.sourceIdentity.begin(origin, currentSource);
    const sourceItems = this.isSortingActiveOrPending(sortingPlugin)
      ? currentSource.map((_, index) => index)
      : store.get('proxyItems');
    const { source, prevExpanded, oldNewIndexes, sourceIndexes } = getSource(
      currentSource,
      sourceItems,
      true,
      (row, physical) => this.sourceIdentity.resolve(origin, row, physical),
    );
    const expanded: ExpandedOptions = {
      prevExpanded,
      ...options,
    };
    /**
     * Group again
     * @param oldNewIndexMap - provides us mapping with new indexes vs old indexes
     */
    const {
      sourceWithGroups,
      depth,
      trimmed,
      oldNewIndexMap,
      sourceOccurrences,
    } = gatherGrouping(
      source, this.options?.props ?? [], expanded, sourceIndexes,
    );
    if (this.isCurrentSource(origin, epoch))
      this.sourceIdentity.recordGrouped(
        origin, sourceWithGroups, sourceOccurrences,
      );
    else this.sourceIdentity.clear();

    const customRenderer = options?.groupLabelTemplate;
    const cellRenderer = options?.groupCellTemplate;

    // setup source
    this.revogrid.dispatchEvent(new CustomEvent(BEFORE_GROUPING_APPLY_EVENT));
    this.providers.data.setData(
      sourceWithGroups,
      GROUPING_ROW_TYPE,
      this.revogrid.disableVirtualY,
      { depth, customRenderer, cellRenderer },
      true,
    );
    this.remapRowDefinitions(
      oldNewIndexes ?? {},
      oldNewIndexMap,
      currentSource,
      sourceWithGroups,
    );
    this.updateTrimmed(
      trimmed,
      oldNewIndexes ?? {},
      oldNewIndexMap,
      sourceWithGroups,
    );
    if (hasActiveSorting(sortingPlugin?.sorting)) {
      sortingPlugin?.reapplySorting();
    }
  }

  /**
   * Apply grouping on data set
   * Clear grouping from source
   * If source came from other plugin
   */
  private onDataSet(data: BeforeSourceSetEvent) {
    this.sourceEpoch = {};
    const epoch = this.sourceEpoch;
    const currentSource = this.getStore().get('source');
    const sortingPlugin = this.providers.plugins.getByClass(SortingPlugin);
    const currentItems = this.isSortingActiveOrPending(sortingPlugin)
      ? currentSource.map((_, index) => index)
      : this.getStore().get('proxyItems');
    const { prevExpanded, oldNewIndexes } = getSource(
      currentSource,
      currentItems,
      true,
    );
    let preservedExpanded: ExpandedOptions['prevExpanded'] = {};
    if (this.options?.preserveGroupingOnUpdate !== false) {
      preservedExpanded = prevExpanded;
    }
    const incoming = data.source;
    const source = incoming.filter(s => !isGrouping(s));
    const options: ExpandedOptions = {
      ...this.options,
      prevExpanded: preservedExpanded,
    };
    const indexes = safelyCaptureIncomingSourceIndexes(incoming, source);
    const trustedIndexes =
      incoming === this.revogrid.source ? indexes : undefined;
    if (trustedIndexes) {
      this.sourceIdentity.begin(incoming, source);
      this.sourceIdentity.seed(incoming, source);
    } else this.sourceIdentity.clear();
    const {
      sourceWithGroups,
      depth,
      trimmed,
      oldNewIndexMap,
      sourceOccurrences,
    } = gatherGrouping(
      source, this.options?.props ?? [], options, trustedIndexes,
    );
    if (trustedIndexes && this.isCurrentSource(incoming, epoch))
      this.sourceIdentity.recordGrouped(
        incoming, sourceWithGroups, sourceOccurrences,
      );
    else this.sourceIdentity.clear();
    data.source = sourceWithGroups;
    this.providers.data.setGrouping({
      depth,
      customRenderer: options.groupLabelTemplate,
      cellRenderer: options.groupCellTemplate,
    });
    queueMicrotask(() =>
      this.remapRowDefinitions(
        oldNewIndexes ?? {},
        oldNewIndexMap,
        currentSource,
        sourceWithGroups,
      ),
    );
    this.updateTrimmed(
      trimmed,
      oldNewIndexMap,
      undefined,
      sourceWithGroups,
      { filterTrimmedMode: 'recompute-after-source-set' },
    );
  }

  /**
   * External call to apply grouping. Called by revogrid when prop changed.
   */
  setGrouping(options: GroupingOptions) {
    // unsubscribe from all events when group applied
    this.clearSubscriptions();
    this.options = options;
    // clear props, no grouping exists
    if (!this.options?.props?.length) {
      this.clearGrouping();
      return;
    }
    // props exist and source initd
    const store = this.getStore();
    const { source } = getSource(
      store.get('source'),
      store.get('proxyItems'),
    );
    if (source.length) {
      this.doSourceUpdate({ ...options });
    }
    // props exist and columns initd
    for (let t of columnTypes) {
      if (this.setColumnGrouping(this.providers.column.getColumns(t))) {
        this.providers.column.refreshByType(t);
        break;
      }
    }

    // if has any grouping subscribe to events again
    /** if grouping present and new data source arrived */
    this.addEventListener('beforesourceset', ({ detail }) => {
      if (!(this.options?.props?.length && detail?.source?.length)) {
        return;
      }
      this.onDataSet(detail);
    });
    this.addEventListener('beforecolumnsset', ({ detail }) => {
      this.setColumns(detail);
    });

    /**
     * filter applied need to clear grouping and apply again
     * based on new results can be new grouping
     */
    this.addEventListener(
      'beforetrimmed',
      ({ detail: { trimmed, trimmedType } }) =>
        this.beforeTrimmedApply(trimmed, trimmedType),
    );
    /** Filter plugin owns data-row matching; grouping decides which headers remain visible. */
    this.addEventListener('beforefiltertrimmed', ({ detail }) => {
      detail.itemsToFilter = this.beforeFilterTrimmed(detail.itemsToFilter);
    });
    // Only group rows rendered as individual cells participate in cell focus.
    this.addEventListener('beforecellfocus', e => {
      if (
        isGrouping(e.detail.model) &&
        !this.getStore().get('groupingCellRenderer')
      ) {
        e.preventDefault();
      }
    });
    /**
     * Prevent rgRow drag outside the group
     */
    this.addEventListener('roworderchanged', e => this.onDrag(e));

    /**
     * When grouping expand icon was clicked
     */
    this.addEventListener(GROUP_EXPAND_EVENT, e => this.onExpand(e.detail));
  }

  // clear grouping
  clearGrouping() {
    // clear columns
    columnTypes.forEach(t => {
      const cols = this.providers.column.getColumns(t);
      let deleted = false;
      cols.forEach(c => {
        if (isGroupingColumn(c)) {
          delete c[PSEUDO_GROUP_COLUMN];
          deleted = true;
        }
      });
      // if column store had grouping clear and refresh
      if (deleted) {
        this.providers.column.refreshByType(t);
      }
    });
    // clear rows
    const store = this.getStore();
    const sortingPlugin = this.providers.plugins.getByClass(SortingPlugin);
    const currentSource = store.get('source');
    const origin = this.revogrid.source;
    const epoch = this.sourceEpoch;
    const sourceItems = this.isSortingActiveOrPending(sortingPlugin)
      ? currentSource.map((_, index) => index)
      : store.get('proxyItems');
    const { source, oldNewIndexes, sourceIndexes } = getSource(
      currentSource,
      sourceItems,
      true,
      (row, physical) => this.sourceIdentity.resolve(origin, row, physical),
    );
    if (this.isCurrentSource(origin, epoch))
      this.sourceIdentity.recordFlat(origin, source, sourceIndexes!);
    else this.sourceIdentity.clear();
    this.revogrid.dispatchEvent(new CustomEvent(BEFORE_GROUPING_APPLY_EVENT));
    this.providers.data.setData(
      source,
      GROUPING_ROW_TYPE,
      this.revogrid.disableVirtualY,
      undefined,
      true,
    );
    this.remapRowDefinitions(
      oldNewIndexes ?? {},
      undefined,
      currentSource,
      source,
    );
    this.updateTrimmed(undefined, undefined, oldNewIndexes, source);
    if (hasActiveSorting(sortingPlugin?.sorting)) {
      sortingPlugin?.reapplySorting();
    }
  }

  private remapRowDefinitions(
    firstLevelMap: Record<number, number>,
    secondLevelMap?: Record<number, number>,
    previousSource?: DataType[],
    nextSource?: DataType[],
  ) {
    const definitions = this.providers.dimension.getRowDefinitions();
    const nextGroupIndexes = new Map<string, number>();
    nextSource?.forEach((row, index) => {
      const groupId = row[PSEUDO_GROUP_ITEM_ID];
      if (groupId && !nextGroupIndexes.has(groupId)) {
        nextGroupIndexes.set(groupId, index);
      }
    });
    let changed = false;
    const remapped = definitions.flatMap(definition => {
      if (definition.type !== GROUPING_ROW_TYPE) {
        return [definition];
      }
      const previousRow = previousSource?.[definition.index];
      const groupId = previousRow?.[PSEUDO_GROUP_ITEM_ID];
      const index = groupId
        ? nextGroupIndexes.get(groupId)
        : convertGroupingIndex(
            definition.index,
            firstLevelMap,
            secondLevelMap,
          );
      if (typeof index !== 'number') {
        changed = true;
        return [];
      }
      if (index < 0) {
        changed = true;
        return [];
      }
      if (index === definition.index) {
        return [definition];
      }
      changed = true;
      return [{ ...definition, index }];
    });
    if (changed) {
      this.providers.dimension.setRowDefinitions(remapped);
    }
  }

  private updateTrimmed(
    trimmedGroup: TrimmedEntity = {},
    firstLevelMap: Record<number, number> = {},
    secondLevelMap?: Record<number, number>,
    source: DataType[] = this.getStore().get('source'),
    {
      filterTrimmedMode = 'remap',
    }: {
      filterTrimmedMode?: 'remap' | 'recompute-after-source-set';
    } = {},
  ) {
    // map previously trimmed data
    const trimemedOptionsToUpgrade = processDoubleConversionTrimmed(
      this.getStore().get('trimmed'),
      firstLevelMap,
      secondLevelMap,
    );
    for (let type in trimemedOptionsToUpgrade) {
      if (
        filterTrimmedMode === 'recompute-after-source-set' &&
        type === FILTER_TRIMMED_TYPE
      ) {
        // The filter plugin recalculates this trim against the installed source
        // during aftersourceset. Reapplying remapped old indexes afterwards
        // would overwrite that fresh result.
        continue;
      }
      if (type === FILTER_TRIMMED_TYPE) {
        /** Regrouping changes physical indexes, so filter trim needs fresh group-header state. */
        trimemedOptionsToUpgrade[type] = filterOutEmptyGroupRows(
          source,
          trimemedOptionsToUpgrade[type],
        );
      }
      this.revogrid.addTrimmed(trimemedOptionsToUpgrade[type], type);
    }

    // const emptyGroups = this.filterOutEmptyGroups(trimemedOptionsToUpgrade, childrenByGroup);

    // setup trimmed data for grouping
    this.revogrid.addTrimmed({ ...trimmedGroup }, TRIMMED_GROUPING);
  }
}
