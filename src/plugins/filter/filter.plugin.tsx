// filter.plugin.tsx
import { h, type VNode } from '@stencil/core';

import type {
  ColumnProp,
  ColumnFilterOption,
  ColumnRegular,
  DataType,
  PluginProviders,
} from '@type';
import { BasePlugin } from '../base.plugin';
import { FILTER_PROP, isFilterBtn } from './filter.button';
import {
  filterCoreFunctionsIndexedByType,
  filterNames,
  filterTypeDefaults,
  filterTypes,
} from './filter.indexed';

import type {
  BlankSemantics,
  ColumnFilterConfig,
  FilterCollectionItem,
  FilterData,
  LogicFunction,
  MultiFilterItem,
  ShowData,
} from './filter.types';

import { TrimmedEntity } from '@store';
import { resolveBlankSemantics } from './filter.blank';
import { timeout } from '../../utils';
import {
  ASYNC_FILTER_ROW_THRESHOLD,
  FILTER_CHUNK_SIZE,
  FILTER_TIME_BUDGET_MS,
} from './filter.constants';

export * from './filter.types';
export * from './filter.indexed';
export * from './filter.blank';
export * from './filter.button';

export const FILTER_TRIMMED_TYPE = 'filter';
export const FILTER_CONFIG_CHANGED_EVENT = 'filterconfigchanged';
export const FILTE_PANEL = 'revogr-filter-panel';

/**
 * @typedef ColumnFilterConfig
 * @type {object}
 *
 * @property {MultiFilterItem|undefined} multiFilterItems - data for multi filtering with relation
 *
 * @property {Record<ColumnProp, FilterCollectionItem>|undefined} collection - preserved filter data, relation for filters will be applied as 'and'
 *
 * @property {string[]|undefined} include - filters to be included, if defined everything else out of scope will be ignored
 *
 * @property {Record<string, CustomFilter>|undefined} customFilters - hash map of {FilterType:CustomFilter}.
 *
 * @property {FilterLocalization|undefined} localization - translation for filter popup captions.
 *
 * @property {boolean|undefined} defaultFilter - creates a draft condition when an empty filter panel opens. Defaults to true.
 *
 * @property {boolean|undefined} disableDynamicFiltering - disables dynamic filtering. A way to apply filters on Save only.
 */
/**
 * @internal
 */

export class FilterPlugin extends BasePlugin {
  pop?: HTMLRevogrFilterPanelElement;
  filterCollection: Record<ColumnProp, FilterCollectionItem> = {};
  multiFilterItems: MultiFilterItem = {};

  /**
   * Filter types
   * @example
   * {
   *    string: ['contains', 'beginswith'],
   *    number: ['eqN', 'neqN', 'gt']
   *  }
   */
  filterByType: Record<string, string[]> = Object.fromEntries(
    Object.entries(filterTypes).map(([type, filters]) => [type, [...filters]]),
  );
  filterNameIndexByType: Record<string, string> = {
    ...filterNames,
  };
  filterFunctionsIndexedByType: Record<string, LogicFunction> = {
    ...filterCoreFunctionsIndexedByType,
  };

  filterProp = FILTER_PROP;
  private allowDuplicateOperators = true;
  private filteringRunId = 0;

  extraHyperContent?: (data: ShowData) => VNode | VNode[];
  extraBottomHyperContent?: (data: ShowData) => VNode | VNode[];

  constructor(
    public revogrid: HTMLRevoGridElement,
    providers: PluginProviders,
    public config?: ColumnFilterConfig,
  ) {
    super(revogrid, providers);
    if (config) {
      this.initConfig(config);
    }

    const existingNodes = this.revogrid.registerVNode.filter(
      (node) => typeof node === 'function' || node.$tag$ !== FILTE_PANEL,
    );
    this.revogrid.registerVNode = [
      ...existingNodes,
      <revogr-filter-panel
        filterNames={this.filterNameIndexByType}
        filterEntities={this.filterFunctionsIndexedByType}
        filterCaptions={config?.localization?.captions}
        onFilterChange={(e) => this.onFilterChange(e.detail)}
        onResetChange={(e) => this.onFilterReset(e.detail)}
        disableDynamicFiltering={config?.disableDynamicFiltering}
        closeOnOutsideClick={config?.closeFilterPanelOnOutsideClick}
        allowDuplicateOperators={this.allowDuplicateOperators}
        ref={(e) => (this.pop = e)}
      >
        {' '}
        {this.extraContent()}
      </revogr-filter-panel>,
    ];

    /**
     * This executes before the data store replaces its source.
     * For a large source with active filters:
     * 1. Existing filtering runs are invalidated.
     * 2. Pending state starts.
     * 3. Visible rows become empty.
     * 4. The source is replaced while the DataStore guard prevents it from exposing unfiltered rows.
     */
    this.addEventListener('beforesourceset', ({ detail }) => {
      if (
        detail.source.length >= ASYNC_FILTER_ROW_THRESHOLD &&
        this.hasActiveFilters()
      ) {
        this.deferFiltering();
      }
    });
    this.addEventListener('headerclick', (e) => {
      void this.headerclick(e);
    });
    this.addEventListener('beforeheaderrender', ({ target, detail }) => {
      const label = this.config?.localization?.captions?.filterButton;
      if (
        label &&
        target instanceof Element &&
        target.closest('revo-grid') === this.revogrid
      ) {
        detail.filterButtonLabel = label;
      }
    });
    this.addEventListener(
      FILTER_CONFIG_CHANGED_EVENT,
      ({ detail }: CustomEvent<ColumnFilterConfig | boolean>) => {
        if (!detail) {
          void this.clearFiltering();
          return;
        }
        if (typeof detail === 'object') {
          const detailKeys = Object.keys(detail);
          const preserveCurrentFilters =
            !detailKeys.includes('multiFilterItems') &&
            detailKeys.includes('allowDuplicateOperators');
          this.initConfig(
            preserveCurrentFilters
              ? { ...detail, multiFilterItems: this.multiFilterItems }
              : detail,
          );
          if (!preserveCurrentFilters && !this.hasActiveFilters()) {
            void this.clearFiltering();
            return;
          }
        }
        this.applySourceFilters();
      },
    );
    this.addEventListener('aftersourceset', () => this.applySourceFilters());
    this.addEventListener('filter', ({ detail }: CustomEvent) =>
      this.onFilterChange(detail),
    );
  }

  applySourceFilters() {
    const filterCollectionProps = Object.keys(this.filterCollection);
    if (filterCollectionProps.length > 0) {
      // handle old way of filtering by reworking FilterCollection to new MultiFilterItem
      filterCollectionProps.forEach((prop, index) => {
        if (!this.multiFilterItems[prop]) {
          this.multiFilterItems[prop] = [
            {
              id: index,
              type: this.filterCollection[prop].type,
              value: this.filterCollection[prop].value,
              relation: 'and',
            },
          ];
        }
      });
    }
    if (!this.hasActiveFilters()) {
      this.cancelFiltering();
      return;
    }
    void this.runFiltering(this.multiFilterItems);
  }

  beforeshow(_: ShowData) {
    // used as hook for filter panel
  }

  extraContent(): any {
    return null;
  }

  initConfig(config: ColumnFilterConfig) {
    this.config = config;
    this.allowDuplicateOperators = config.allowDuplicateOperators ?? true;
    if (this.pop) {
      this.pop.allowDuplicateOperators = this.allowDuplicateOperators;
      this.pop.disableDynamicFiltering =
        config.disableDynamicFiltering ?? false;
      this.pop.closeOnOutsideClick =
        config.closeFilterPanelOnOutsideClick ?? true;
      this.pop.filterCaptions = config.localization?.captions;
    }
    this.multiFilterItems = Object.fromEntries(
      Object.entries(config.multiFilterItems ?? {}).filter(
        ([, conditions]) => conditions.length > 0,
      ),
    );
    // Add custom filters
    if (config.customFilters) {
      for (let customFilterType in config.customFilters) {
        const cFilter = config.customFilters[customFilterType];
        const operators = this.filterByType[cFilter.columnFilterType] ?? [];
        if (!operators.includes(customFilterType)) {
          this.filterByType[cFilter.columnFilterType] = [
            ...operators,
            customFilterType,
          ];
        }
        // add custom filter function
        this.filterFunctionsIndexedByType[customFilterType] = cFilter.func;
        // add custom filter name
        this.filterNameIndexByType[customFilterType] = cFilter.name;
      }
    }

    // Add filterProp if provided in config
    if (config.filterProp) {
      this.filterProp = config.filterProp;
    }

    /**
     * which filters has to be included/excluded
     * convenient way to exclude system filters
     */
    const cfgInlcude = config.include;
    if (cfgInlcude) {
      const filters: Record<string, string[]> = {};

      for (let t in this.filterByType) {
        // validate filters, if appropriate function present
        const newTypes = this.filterByType[t].filter((f) =>
          cfgInlcude.includes(f),
        );
        if (newTypes.length) {
          filters[t] = newTypes;
        }
      }
      // if any valid filters provided show them
      if (Object.keys(filters).length > 0) {
        this.filterByType = filters;
      }
    }

    if (config.collection) {
      const filterCollection: Record<ColumnProp, FilterCollectionItem> = {};
      for (const prop of Object.keys(config.collection)) {
        const item = config.collection[prop];
        if (this.filterFunctionsIndexedByType[item.type]) {
          filterCollection[prop] = item;
        }
      }
      this.filterCollection = filterCollection;
    } else {
      this.filterCollection = {};
    }

    if (config.localization) {
      if (config.localization.filterNames) {
        const filterNames = config.localization.filterNames;
        Object.keys(filterNames).forEach((k) => {
          if (this.filterNameIndexByType[k] != void 0) {
            this.filterNameIndexByType[k] =
              filterNames[k as keyof typeof filterNames];
          }
        });
      }
    }
  }

  async headerclick(e: CustomEvent<ColumnRegular>) {
    const el = e.detail.originalEvent?.target as HTMLElement;
    const filterButton = isFilterBtn(el);
    if (!filterButton) {
      return;
    }
    e.preventDefault();
    if (!this.pop) {
      return;
    }

    const prop = e.detail.prop;
    const currentPanel = await this.pop.getChanges();
    if (currentPanel?.prop === prop) {
      await this.pop.show();
      return;
    }

    // filter button clicked, open filter dialog
    const buttonPos = (
      filterButton instanceof HTMLElement ? filterButton : el
    ).getBoundingClientRect();

    const data: ShowData = {
      ...e.detail,
      ...this.filterCollection[prop],
      x: buttonPos.x,
      y: buttonPos.y + buttonPos.height,
      anchorY: buttonPos.y,
      autoCorrect: true,
      filterTypes: this.getColumnFilter(e.detail.filter),
      defaultFilterType: this.getDefaultFilter(e.detail.filter),
      showDefaultFilter: this.shouldShowDefaultFilter(e.detail.filter),
      filterItems: this.multiFilterItems,
      extraContent: this.extraHyperContent,
      extraBottomContent: this.extraBottomHyperContent,
    };
    this.beforeshow?.(data);
    await this.pop.show(data);
  }

  getColumnFilter(
    config?: ColumnRegular['filter'],
  ): Record<string, string[]> {
    const type = this.isColumnFilterOption(config) ? config.type : config;
    let filterType = 'string';
    if (!type) {
      return { [filterType]: this.filterByType[filterType] };
    }

    // if custom column filter
    if (this.isValidType(type)) {
      filterType = type;

      // if multiple filters applied
    } else if (typeof type === 'object' && type.length) {
      return type.reduce((r: Record<string, string[]>, multiType) => {
        if (this.isValidType(multiType)) {
          r[multiType] = this.filterByType[multiType];
        }
        return r;
      }, {});
    }
    return { [filterType]: this.filterByType[filterType] };
  }

  /** Resolve the preferred operator against the column's available filters. */
  getDefaultFilter(config?: ColumnRegular['filter']): string | undefined {
    const filters = this.getColumnFilter(config);
    const availableFilters = Object.values(filters).flat();
    const columnDefault = this.isColumnFilterOption(config)
      ? config.default
      : undefined;

    if (
      typeof columnDefault === 'string' &&
      availableFilters.includes(columnDefault)
    ) {
      return columnDefault;
    }

    const firstFamily = Object.keys(filters)[0];
    const familyDefault = filterTypeDefaults[firstFamily];
    if (familyDefault && filters[firstFamily]?.includes(familyDefault)) {
      return familyDefault;
    }

    return availableFilters[0];
  }

  /** Resolve grid and column-level draft opt-outs. */
  shouldShowDefaultFilter(config?: ColumnRegular['filter']): boolean {
    if (this.isColumnFilterOption(config)) {
      if (config.default === false) {
        return false;
      }
      if (typeof config.default === 'string') {
        return true;
      }
    }
    return this.config?.defaultFilter !== false;
  }

  private isColumnFilterOption(
    value?: ColumnRegular['filter'],
  ): value is ColumnFilterOption {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  isValidType(type: any): type is string {
    return !!(typeof type === 'string' && this.filterByType[type]);
  }

  /**
   * Called on internal component change
   */
  async onFilterChange(filterItems: MultiFilterItem) {
    // store the filter items
    this.multiFilterItems = filterItems;

    // run the filtering when the items change
    await this.runFiltering(this.multiFilterItems);
  }

  onFilterReset(prop?: ColumnProp) {
    delete this.multiFilterItems[prop ?? ''];
    this.onFilterChange(this.multiFilterItems);
  }

  /**
   * Triggers grid filtering
   */
  async doFiltering(
    collection: Record<ColumnProp, FilterCollectionItem>,
    source: DataType[],
    columns: ColumnRegular[],
    filterItems: MultiFilterItem,
  ) {
    // creates the execution token - owns the actual calculation
    const runId = this.beginFiltering();
    const columnsToUpdate: ColumnRegular[] = [];

    /**
     * Loop through the columns and update the columns that need to be updated with the `hasFilter` property.
     */
    const columnByProp: Record<string, ColumnRegular> = {};
    columns.forEach((rgCol) => {
      const column = { ...rgCol };
      const hasFilter = filterItems[column.prop];
      columnByProp[column.prop] = column;

      /**
       * If the column has a filter and it's not already marked as filtered, update the column.
       */
      if (column[this.filterProp] && !hasFilter) {
        delete column[this.filterProp];
        columnsToUpdate.push(column);
      }

      /**
       * If the column does not have a filter and it's marked as filtered, update the column.
       */

      if (!column[this.filterProp] && hasFilter) {
        columnsToUpdate.push(column);
        column[this.filterProp] = true;
      }
    });
    let itemsToTrim: TrimmedEntity | undefined;
    const hasFilters =
      Object.keys(filterItems).length > 0 || this.hasActiveFilters();
    const isLargeSource =
      hasFilters && source.length >= ASYNC_FILTER_ROW_THRESHOLD;
    if (isLargeSource) {
      this.providers.data.setItemsPending(true);
      await timeout();
    }
    if (!hasFilters) {
      itemsToTrim = {};
    } else if (isLargeSource && this.supportsChunkedFiltering()) {
      itemsToTrim = await this.getRowFilterInChunks(
        source,
        filterItems,
        columnByProp,
        runId,
      );
    } else {
      itemsToTrim = this.getRowFilter(source, filterItems, columnByProp);
    }
    if (!itemsToTrim || runId !== this.filteringRunId) {
      return;
    }
    // check is filter event prevented
    const { defaultPrevented, detail } = this.emit('beforefiltertrimmed', {
      collection,
      itemsToFilter: itemsToTrim,
      source,
      filterItems,
    });
    if (defaultPrevented || runId !== this.filteringRunId) {
      this.releaseFiltering(runId);
      return;
    }

    this.providers.data.setTrimmed({
      [FILTER_TRIMMED_TYPE]: detail.itemsToFilter,
    });
    this.releaseFiltering(runId);

    // applies the hasFilter to the columns to show filter icon
    this.providers.column.updateColumns(columnsToUpdate);
    this.emit('afterfilterapply', {
      filterItems,
      multiFilterItems: filterItems,
      source,
      collection,
      itemsToFilter: detail.itemsToFilter,
    });
  }

  async clearFiltering() {
    this.multiFilterItems = {};
    await this.runFiltering(this.multiFilterItems);
  }

  async runFiltering(multiFilterItems: MultiFilterItem) {
    // runFiltering: First token: "Is this request still valid after event handlers run?"
    // doFiltering: Second token: "Is this calculation still the newest one?"

    // creates a preflight token and sets the grid to a pending state
    const runId = this.beginFiltering();
    const collection: Record<ColumnProp, FilterCollectionItem> = {};

    // handle old filterCollection to return the first filter only (if any) from multiFilterItems
    const filterProps = Object.keys(multiFilterItems);

    for (const prop of filterProps) {
      // check if we have any filter for a column
      if (multiFilterItems[prop].length > 0) {
        const firstFilterItem = multiFilterItems[prop][0];
        collection[prop] = {
          type: firstFilterItem.type,
          value: firstFilterItem.value,
        };
      }
    }

    this.filterCollection = collection;
    const columns = this.providers.column.getColumns();
    // run the filtering on the main source only
    const source = this.providers.data.stores['rgRow'].store.get('source');

    const { defaultPrevented, detail } = this.emit('beforefilterapply', {
      collection: this.filterCollection,
      source,
      columns,
      filterItems: this.multiFilterItems,
    });
    if (defaultPrevented || runId !== this.filteringRunId) {
      this.releaseFiltering(runId);
      return;
    }
    await this.doFiltering(
      detail.collection,
      detail.source,
      detail.columns,
      detail.filterItems,
    );
  }

  /** Whether this plugin currently owns filter state that must follow a new source. */
  protected hasActiveFilters() {
    return (
      Object.keys(this.multiFilterItems).length > 0 ||
      Object.keys(this.filterCollection).length > 0
    );
  }

  /** Preserve whole-source semantics for plugins that override getRowFilter. */
  protected supportsChunkedFiltering() {
    return this.getRowFilter === FilterPlugin.prototype.getRowFilter;
  }

  /**
   * Hide visible rows and invalidate current filtering until a deferred filter
   * run is ready. Used by filter extensions with their own debounced state.
   */
  protected deferFiltering() {
    this.beginFiltering(true);
  }

  private beginFiltering(pending = false) {
    const runId = ++this.filteringRunId;
    if (pending) {
      this.providers.data.setItemsPending(true);
    }
    return runId;
  }

  private releaseFiltering(runId: number) {
    if (runId === this.filteringRunId) {
      this.providers.data.setItemsPending(false);
    }
  }

  private cancelFiltering() {
    this.releaseFiltering(this.beginFiltering());
  }

  private async getRowFilterInChunks(
    rows: DataType[],
    filterItems: MultiFilterItem,
    columnByProp: Record<string, ColumnRegular>,
    runId: number,
  ): Promise<TrimmedEntity | undefined> {
    const trimmed: TrimmedEntity = {};
    let sliceStarted = performance.now();

    for (let offset = 0; offset < rows.length; offset += FILTER_CHUNK_SIZE) {
      if (runId !== this.filteringRunId) {
        return;
      }
      const end = Math.min(offset + FILTER_CHUNK_SIZE, rows.length);
      const chunkTrimmed = this.getRowFilter(
        rows.slice(offset, end),
        filterItems,
        columnByProp,
      );
      // filter that chunk
      for (const chunkIndex in chunkTrimmed) {
        trimmed[offset + Number(chunkIndex)] = true;
      }

      if (
        end < rows.length &&
        performance.now() - sliceStarted >= FILTER_TIME_BUDGET_MS
      ) {
        await timeout();
        sliceStarted = performance.now();
      }
    }
    return runId === this.filteringRunId ? trimmed : undefined;
  }

  destroy() {
    this.cancelFiltering();
    super.destroy();
  }

  /**
   * Get trimmed rows based on filter
   */
  getRowFilter(
    rows: DataType[],
    filterItems: MultiFilterItem,
    columnByProp: Record<string, ColumnRegular>,
  ): TrimmedEntity {
    const propKeys = Object.keys(filterItems);
    const blankSemanticsByProp: Record<string, BlankSemantics> = {};
    for (const prop of propKeys) {
      blankSemanticsByProp[prop] = resolveBlankSemantics(
        this.config?.blankSemantics,
        columnByProp[prop]?.blankSemantics,
      );
    }

    const trimmed: TrimmedEntity = {};

    // each rows
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      // check filter by column properties
      for (const prop of propKeys) {
        // add to the list of removed/trimmed rows of filter condition is satisfied
        if (
          this.shouldTrimRow(
            filterItems[prop],
            prop,
            blankSemanticsByProp[prop],
            columnByProp[prop],
            rows[rowIndex],
          )
        ) {
          trimmed[rowIndex] = true;
        }
      } // end of for-of propKeys
    }
    return trimmed;
  }

  private shouldTrimRow(
    propFilters: FilterData[],
    prop: ColumnProp,
    blankSemantics: BlankSemantics,
    column?: ColumnRegular,
    model: DataType = {},
  ) {
    let andGroupSatisfied = true;
    let anyGroupSatisfied = false;

    // THE MAGIC OF FILTERING IS HERE
    // If there is no column but user wants to filter by a property
    const hasOwnProperty = Object.hasOwn(model, prop);
    const sourceValue = model[prop];
    const parsedValue = column?.cellParser
      ? column.cellParser(model, column)
      : sourceValue;
    const context = {
      model,
      column,
      property: prop,
      sourceValue,
      parsedValue,
      hasOwnProperty,
      blankSemantics,
    };

    // Each relation joins this condition to the next one. Evaluate adjacent
    // AND conditions together, then combine completed groups with OR.
    for (const [filterIndex, filterData] of propFilters.entries()) {
      // the filter LogicFunction based on the type
      const filterFunc = this.filterFunctionsIndexedByType[filterData.type];
      andGroupSatisfied =
        andGroupSatisfied && filterFunc(parsedValue, filterData.value, context);

      const isFinalAndGroup =
        filterData.relation === 'or' || filterIndex === propFilters.length - 1;
      if (isFinalAndGroup) {
        anyGroupSatisfied = anyGroupSatisfied || andGroupSatisfied;
        if (anyGroupSatisfied) {
          return false;
        }
        andGroupSatisfied = true;
      }
    } // end of propFilters forEach
    return !anyGroupSatisfied;
  }
}
