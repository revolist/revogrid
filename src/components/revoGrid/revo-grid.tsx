import {
  type VNode,
  Component,
  Prop,
  h,
  Watch,
  Element,
  Listen,
  Event,
  EventEmitter,
  Method,
  Host,
  forceUpdate,
} from '@stencil/core';

import type {
  MultiDimensionType,
  DimensionRows,
  DimensionCols,
  DimensionType,
  DimensionTypeCol,
  RowHeaders,
  ColumnRegular,
  ColumnGrouping,
  DataType,
  RowDefinition,
  ColumnType,
  FocusTemplateFunc,
  PositionItem,
  ColumnProp,
  ViewPortScrollEvent,
  InitialHeaderClick,
  AllDimensionType,
  Editors,
  BeforeSaveDataDetails,
  BeforeRangeSaveDataDetails,
  Cell,
  ChangedRange,
  RangeArea,
  AfterEditEvent,
  ThemeDefinition,
  ThemeTokenName,
  PluginBaseComponent,
  HeaderProperties,
  PluginProviders,
  FocusAfterRenderEvent,
  ExtraNodeFuncConfig,
  RowDragStartDetails,
  AdditionalData,
  PendingColumnFocusRestore,
  ClipboardConfig,
  ViewSettingSizeProp,
} from '@type';

import ColumnDataProvider from '../../services/column.data.provider';
import { DataProvider } from '../../services/data.provider';
import { DSourceState, getVisibleSourceItem, rowTypes } from '@store';
import DimensionProvider from '../../services/dimension.provider';
import ViewportProvider from '../../services/viewport.provider';
import ThemeService, { getTheme } from '../../themeManager/theme.service';
import { themeTokenCssVariables } from '../../types/theme';
import { timeout } from '../../utils';
import {
  AutoSizeColumnPlugin,
  type AutoSizeColumnConfig,
} from '../../plugins/column.auto-size.plugin';

import { FilterPlugin } from '../../plugins/filter/filter.plugin';
import { SortingPlugin } from '../../plugins/sorting/sorting.plugin';
import { ExportFilePlugin } from '../../plugins/export/export.plugin';
import { DataInput } from '../../plugins/export/types';
import { GroupingRowPlugin } from '../../plugins/groupingRow/grouping.row.plugin';
import type { GroupingOptions } from '../../plugins/groupingRow/grouping.row.types';
import ViewportService, { FocusedData } from './viewport.service';
import { DATA_SLOT, HEADER_SLOT } from './viewport.helpers';
import GridScrollingService from './viewport.scrolling.service';
import { SelectionStoreConnector } from '../../services/selection.store.connector';
import OrderRenderer, { OrdererService } from '../order/order-renderer';
import {
  StretchColumn,
  isStretchPlugin,
} from '../../plugins/column.stretch.plugin';
import { rowDefinitionByType } from './grid.helpers';
import { ColumnMovePlugin } from '../../plugins/moveColumn/column.drag.plugin';
import { getPropertyFromEvent } from '../../utils/events';
import { isMobileDevice } from '../../utils/mobile';
import { getResizeScrollFeedback } from '../../services/local.scroll.service';
import type { Observable } from '../../utils';
import type { BasePlugin, GridPlugin } from '../../plugins/base.plugin';
import {
  ColumnCollection,
  getColumnByProp,
  getColumns,
} from '../../utils/column.utils';
import { WCAGPlugin } from '../../plugins/wcag';
import type {
  AfterFilterApplyEventProps,
  BeforeFilterApplyEventProps,
  BeforeFilterTrimmedEventProps,
  ColumnFilterConfig,
} from '../../plugins/filter/filter.types';
import { PluginService } from './plugin.service';
import {
  AfterSortingApplyEvent,
  SortingConfig,
  SortingOrder,
} from '../../plugins';
import { RTLPlugin } from '../../plugins/rtl/rtl.plugin';
import {
  RowResizePlugin,
  type RowResizeConfig,
} from '../../plugins/row-resize';

const DEFAULT_COLUMN_SIZE = 100;

function getColumnSize(size: number): number {
  return Number.isFinite(size) && size > 0 ? size : DEFAULT_COLUMN_SIZE;
}

/**
 * Revogrid - High-performance, customizable grid library for managing large datasets.
 * ### Events guide
 *
 * For a comprehensive events guide, check the [Events API Page](/guide/api/events).
 * All events propagate to the root level of the grid. [Dependency tree](#Dependencies).
 *
 * ### Type definitions
 *
 * Read [type definition file](https://github.com/revolist/revogrid/blob/master/src/interfaces.d.ts) for the full interface information.
 *
 * All complex property types such as `ColumnRegular`, `ColumnProp`, `ColumnDataSchemaModel` can be found there.
 *
 * ### HTMLRevoGridElement
 *
 * @slot data-{column-type}-{row-type}. @example data-rgCol-rgRow - main data slot. Applies extra elements in <revogr-data />.
 * @slot focus-{column-type}-{row-type}. @example focus-rgCol-rgRow - focus layer for main data. Applies extra elements in <revogr-focus />.
 * @slot viewport - Viewport slot.
 * @slot header - Header slot.
 * @slot footer - Footer slot.
 */
@Component({
  tag: 'revo-grid',
  styleUrl: 'revo-grid-style.scss',
})
export class RevoGridComponent {
  // #region Properties
  /** Excel like functionality.
   * Show row numbers.
   * Also can be used for custom row header render if object provided.
   */
  @Prop() rowHeaders: RowHeaders | boolean;

  /**
   * Defines how many rows/columns should be rendered outside visible area.
   */
  @Prop() frameSize = 1;

  /**
   * Indicates default rgRow size.
   * By default 0, means theme package size will be applied
   *
   * Alternatively you can use `rowSize` to reset viewport
   */
  @Prop() rowSize = 0;

  /** Indicates default column size. */
  @Prop() colSize = 100;

  /** When true, user can select a cell range. Required for range-based clipboard fill. */
  @Prop() range = false;

  /** When true, grid in read only mode. */
  @Prop() readonly = false;

  /** When true, columns are resizable. */
  @Prop() resize = false;

  /**
   * Enables row resizing. Pass a configuration object to customize the
   * height limits or enable resize edges across the full row.
   */
  @Prop() resizeRow: boolean | RowResizeConfig = false;

  /**
   * Prevents horizontal scroll state from being mirrored across viewport sections.
   */
  @Prop() noHorizontalScrollTransfer = false;

  /** When true cell focus appear. */
  @Prop() canFocus = true;

  /** When true enable clipboard. Can be boolean or clipboard config. */
  @Prop() useClipboard: boolean | ClipboardConfig = true;

  /**
   * Columns - defines an array of grid columns.
   * Can be column or grouped column.
   */
  @Prop() columns: (ColumnRegular | ColumnGrouping)[] = [];
  /**
   * Source - defines main data source.
   * Can be an Object or 2 dimensional array([][]);
   * Keys/indexes referenced from columns Prop.
   */
  @Prop() source: DataType[] = [];

  /** Pinned top Source: {[T in ColumnProp]: any} - defines pinned top rows data source. */
  @Prop() pinnedTopSource: DataType[] = [];

  /** Pinned bottom Source: {[T in ColumnProp]: any} - defines pinned bottom rows data source. */
  @Prop() pinnedBottomSource: DataType[] = [];

  /** Custom row properies to be applied. See `RowDefinition` for more info. */
  @Prop() rowDefinitions: RowDefinition[] = [];

  /** Custom editors register. */
  @Prop() editors: Editors = {};

  /**
   * Apply changes in editor when closed except 'Escape' cases.
   * If custom editor in use method getValue required.
   * Check interfaces.d.ts `EditorBase` for more info.
   */
  @Prop() applyOnClose = false;

  /**
   * Custom grid plugins. Can be added or removed at runtime.
   * Every plugin should be inherited from BasePlugin class.
   *
   * For more details check [Plugin guide](https://rv-grid.com/guide/plugin/)
   */
  @Prop() plugins: GridPlugin[] = [];

  /**
   * Column Types Format.
   * Every type represent multiple column properties.
   * Types will be merged but can be replaced with column properties.
   * Types were made as separate objects to be reusable per multiple columns.
   */
  @Prop() columnTypes: { [name: string]: ColumnType } = {};

  /** Theme name. */
  @Prop({ reflect: true, mutable: true }) theme: string = 'default';

  /**
   * Per-grid custom theme definitions.
   * Assign as a JavaScript property; complex values cannot be serialized as HTML attributes.
   */
  @Prop() themeDefinitions: ThemeDefinition[] = [];

  /**
   * Row class property mapping.
   * Map custom classes to rows from row object data.
   * Define this property in rgRow object and this will be mapped as rgRow class.
   */
  @Prop({ reflect: true }) rowClass = '';

  /**
   * Autosize config.
   * Enables columns autoSize.
   * For more details check `autoSizeColumn` plugin.
   * By default disabled, hence operation is not performance efficient.
   * `true` to enable with default params (double header separator click for autosize).
   * Or define config. See `AutoSizeColumnConfig` for more details.
   */
  @Prop() autoSizeColumn: boolean | AutoSizeColumnConfig = false;

  /**
   * Enables filter plugin. Disabled by default; set to `true` or a configuration object to enable.
   * Can be boolean.
   * Or can be filter collection See `FilterCollection` for more info.
   */
  @Prop() filter: boolean | ColumnFilterConfig = false;

  /**
   * Alternative way to set sorting.
   * `{columns: [{prop: 'name', order: 'asc'}]}`
   * Use SortingPlugin to get current sorting state
   */
  @Prop() sorting?: SortingConfig;

  /**
   * Apply changes typed in editor on editor close except Escape cases.
   * If custom editor in use method `getValue` required.
   * Check `interfaces.d.ts` `EditorBase` for more info.
   */
  @Prop() focusTemplate: FocusTemplateFunc;

  /**
   * Enable column move plugin.
   */
  @Prop() canMoveColumns = false;
  /**
   * Trimmed rows.
   * Functionality which allows to hide rows from main data set.
   * `trimmedRows` are physical `rgRow` indexes to hide.
   */
  @Prop() trimmedRows: Record<number, boolean> = {};

  /**
   * Enable export plugin.
   */
  @Prop() exporting = false;

  /**
   * Group rows based on this property.
   * Define properties to be groped by grouping plugin See `GroupingOptions`.
   */
  @Prop() grouping: GroupingOptions;

  /**
   * Stretch strategy for columns by `StretchColumn` plugin.
   * For example if there are more space on the right last column size would be increased.
   */
  @Prop() stretch: boolean | string = false;

  /**
   * Additional data to be passed to plugins, renders or editors.
   * For example if you need to pass Vue component instance.
   */
  @Prop() additionalData: AdditionalData = {};

  /**
   * Disable lazy rendering mode for the `X axis`.
   * Use when not many columns present and you don't need rerenader cells during scroll.
   * Can be used for initial rendering performance improvement.
   */
  @Prop() disableVirtualX = false;

  /**
   * Column dimensions that use X axis virtual rendering.
   * Defaults to regular columns only to preserve pinned column behavior.
   * Set to `['rgCol', 'colPinStart', 'colPinEnd']` to virtualize all column areas.
   */
  @Prop() virtualX: DimensionCols[] = ['rgCol'];

  /**
   * Disable lazy rendering mode for the `Y axis`.
   * Use when not many rows present and you don't need rerenader cells during scroll.
   * Can be used for initial rendering performance improvement.
   */
  @Prop() disableVirtualY = false;

  /**
   * Please only hide the attribution if you are subscribed to Pro version
   */
  @Prop() hideAttribution = false;

  /**
   * Prevent rendering until job is done.
   * Can be used for initial rendering performance improvement.
   * When several plugins require initial rendering this will prevent double initial rendering.
   */
  @Prop() jobsBeforeRender: Promise<any>[] = [];

  /**
   * Register new virtual node inside of grid.
   * Used for additional items creation such as plugin elements.
   * Should be set before grid render inside of plugins.
   * Can return VNode result of h() function or a function that returns VNode.
   * Function can be used for performance improvement and additional renders.
   */
  @Prop() registerVNode: (VNode | ((c: ExtraNodeFuncConfig) => VNode))[] = [];

  /**
   * Enable accessibility. If disabled, the grid will not be accessible.
   * @default true
   */
  @Prop() accessible = true;

  /**
   * Enable right-to-left (RTL) mode. When enabled, columns will be displayed from right to left.
   * @default false
   */
  @Prop() rtl = false;

  /**
   * Disable native drag&drop plugin.
   */
  @Prop() canDrag = true;

  // #endregion

  // #region Events
  /**
   * New content size has been applied. The size excludes the header.
   * Currently, the event responsible for applying the new content size does not provide the actual size.
   * To retrieve the actual content size, you can utilize the `getContentSize` function after the event has been triggered.
   */
  @Event() contentsizechanged: EventEmitter<MultiDimensionType>;

  /**
   * Before the data is edited.
   * To prevent the default behavior of editing data and use your own implementation, call `e.preventDefault()`.
   * To override the edit result with your own value, set the `e.val` property to your desired value.
   */
  @Event() beforeedit: EventEmitter<BeforeSaveDataDetails>;

  /**
   * Before applying range data, specifically when a range selection occurs.
   * To customize the data and prevent the default edit data from being set, you can call `e.preventDefault()`.
   */
  @Event() beforerangeedit: EventEmitter<BeforeRangeSaveDataDetails>;

  /**
   * After data applied or range changed.
   */
  @Event() afteredit: EventEmitter<AfterEditEvent>;

  /**
   * Before autofill is applied.
   * To prevent the default behavior of applying the edit data, you can call `e.preventDefault()`.
   */
  @Event() beforeautofill: EventEmitter<ChangedRange>;

  /**
   * Before autofill is applied. Runs before beforeautofill event.
   * Use e.preventDefault() to prevent range.
   */
  @Event() beforerange: EventEmitter<ChangedRange>;

  /**
   * After focus render finished.
   * Can be used to access a focus element through `event.target`.
   * This is just a duplicate of `afterfocus` from `revogr-focus.tsx`.
   */
  @Event() afterfocus: EventEmitter<FocusAfterRenderEvent>;

  /**
   * Before the order of `rgRow` is applied.
   * To prevent the default behavior of changing the order of `rgRow`, you can call `e.preventDefault()`.
   */
  @Event() roworderchanged: EventEmitter<{ from: number; to: number }>;

  /**
   * By `SortingPlugin`
   * <br>Triggered immediately after header click.
   * <br>First in sorting event sequence. Ff this event stops no other event called.
   * <br>Use `e.preventDefault()` to prevent sorting.
   */
  @Event() beforesorting: EventEmitter<{
    column: ColumnRegular;
    order: 'desc' | 'asc';
    additive: boolean;
  }>;

  /**
   * By `SortingPlugin`
   * <br>Same as `beforesorting` but triggered after `beforeanysource` (when source is changed).
   * <br>Use `e.preventDefault()` to prevent sorting data change.
   */
  @Event() beforesourcesortingapply: EventEmitter<{
    type: DimensionRows;
    sorting?: SortingOrder;
  }>;

  /**
   * By `SortingPlugin`
   * <br> After `beforesorting`
   * <br>Triggered after column data updated with new sorting order.
   * <br>Use `e.preventDefault()` to prevent sorting data change.
   */
  @Event() beforesortingapply: EventEmitter<{
    column: ColumnRegular;
    order: 'desc' | 'asc';
    additive: boolean;
  }>;

  /**
   * By `SortingPlugin`
   * <br>Triggered after sorting has been applied and completed.
   * <br>Provides final sorting state and sorting column metadata when available.
   */
  @Event() aftersortingapply: EventEmitter<AfterSortingApplyEvent>;

  /**
   * This event is triggered when the row order change is started.
   * To prevent the default behavior of changing the row order, you can call `e.preventDefault()`.
   * To change the item name at the start of the row order change, you can set `e.text` to the desired new name.
   */
  @Event() rowdragstart: EventEmitter<RowDragStartDetails>;

  /**
   * On header click.
   */
  @Event() headerclick: EventEmitter<ColumnRegular>;

  /**
   * Before the cell focus is changed.
   * To prevent the default behavior of changing the cell focus, you can call `e.preventDefault()`.
   */
  @Event() beforecellfocus: EventEmitter<BeforeSaveDataDetails>;

  /**
   * Before the grid focus is lost.
   * To prevent the default behavior of changing the cell focus, you can call `e.preventDefault()`.
   */
  @Event() beforefocuslost: EventEmitter<FocusedData | null>;

  /**
   * Before main source/rows data apply.
   * You can override data source here
   */
  @Event() beforesourceset: EventEmitter<{
    type: DimensionRows;
    source: DataType[];
  }>;

  /**
   * Before data apply on any source type. Can be source from pinned and main viewport.
   * You can override data source here
   */
  @Event() beforeanysource: EventEmitter<{
    type: DimensionRows;
    source: DataType[];
  }>;

  /**
   * After main source/rows updated
   */
  @Event() aftersourceset: EventEmitter<{
    type: DimensionRows;
    source: DataType[];
  }>;

  /**
   * Emitted after each source update, whether from the pinned or main viewport.
   * Useful for tracking all changes originating from sources in both the pinned and main viewports.
   */
  @Event() afteranysource: EventEmitter<{
    type: DimensionRows;
    source: DataType[];
  }>;

  /**
   * Emitted before user column definitions are gathered into the internal column collection.
   * Listeners can replace `detail.columns` to rewrite the raw column set before RevoGrid normalizes it.
   */
  @Event() beforecolumnsgather: EventEmitter<{
    columns: (ColumnGrouping | ColumnRegular)[];
  }>;

  /**
   * Emitted before a column update is applied.
   * Listeners can use this event to perform any necessary actions or modifications before the column update is finalized.
   */
  @Event() beforecolumnsset: EventEmitter<ColumnCollection>;

  /**
   * Emitted before a column update is applied, after the column set is gathered and the viewport is updated.
   * Useful for performing actions or modifications before the final application of the column update.
   */
  @Event() beforecolumnapplied: EventEmitter<ColumnCollection>;

  /**  Column updated */
  @Event() aftercolumnsset: EventEmitter<{
    columns: ColumnCollection;
    order: SortingOrder;
  }>;

  /**
   * Emitted before applying a filter to the data source.
   * Use `event.preventDefault()` to handle filtering outside Core. `collection`
   * contains the first condition for each column; `filterItems` contains the
   * complete multi-condition model.
   */
  @Event() beforefilterapply: EventEmitter<BeforeFilterApplyEventProps>;

  /**
   * Emitted before applying filter trim indexes. Use `event.preventDefault()`
   * to cancel. `collection` contains the first condition for each column;
   * `filterItems` contains the complete model.
   */
  @Event() beforefiltertrimmed: EventEmitter<BeforeFilterTrimmedEventProps>;

  /**
   * Emitted after the filter trim has been applied. `collection` contains the
   * first condition for each column; `filterItems` contains the complete model,
   * and `multiFilterItems` is an alias for `filterItems`.
   */
  @Event() afterfilterapply: EventEmitter<AfterFilterApplyEventProps>;

  /**
   * Emitted before trimming values.
   * Use e.preventDefault() to prevent the default behavior of trimming values.
   * Modify the `trimmed` property if you want to filter the indexes for trimming.
   */
  @Event() beforetrimmed: EventEmitter<{
    trimmed: Record<number, boolean>;
    trimmedType: string;
    type: string;
  }>;

  /**
   * Emitted after trimmed values have been applied.
   * Useful for notifying when trimming of values has taken place.
   */
  @Event() aftertrimmed: EventEmitter;

  /**
   * Emitted when the viewport is scrolled.
   * Useful for tracking viewport scrolling events.
   */
  @Event() viewportscroll: EventEmitter<ViewPortScrollEvent>;

  /**
   * Before export
   * Use e.preventDefault() to prevent export
   * Replace data in Event in case you want to modify it in export
   */
  @Event() beforeexport: EventEmitter<DataInput>;

  /**
   * Emitted before editing starts.
   * Use e.preventDefault() to prevent the default edit behavior.
   */
  @Event() beforeeditstart: EventEmitter<BeforeSaveDataDetails>;

  /**
   * Emitted after column resizing.
   * Useful for retrieving the resized columns.
   */
  @Event() aftercolumnresize: EventEmitter<{
    [index: number]: ColumnRegular;
  }>;

  /**
   * Emitted before the row definition is applied.
   * Useful for modifying or preventing the default row definition behavior.
   */
  @Event() beforerowdefinition: EventEmitter<{ vals: any; oldVals: any }>;

  /**
   * Emitted when the filter configuration is changed
   */
  @Event() filterconfigchanged: EventEmitter;

  /**
   * Emitted when the sorting configuration is changed
   * SortingPlugin subsribed to this event
   */
  @Event() sortingconfigchanged: EventEmitter<SortingConfig>;

  /**
   * Emmited when the row headers are changed.
   */
  @Event() rowheaderschanged: EventEmitter;

  /**
   * Emmited before the grid is rendered.
   */
  @Event() beforegridrender: EventEmitter;

  /**
   * Emmited after the grid is rendered.
   */
  @Event() aftergridrender: EventEmitter;

  /**
   * Emmited after the grid is initialized. Connected to the DOM.
   */
  @Event() aftergridinit: EventEmitter;

  /**
   * Emmited after the additional data is changed
   */
  @Event() additionaldatachanged: EventEmitter<any>;

  /**
   * Emmited after the theme is changed
   */
  @Event() afterthemechanged: EventEmitter<string>;

  /**
   * Emmited after grid created
   */
  @Event() created: EventEmitter;

  // #endregion

  // #region Methods
  /**
   * Refreshes data viewport.
   * Can be specific part as rgRow or pinned rgRow or 'all' by default.
   */
  @Method() async refresh(type: DimensionRows | 'all' = 'all') {
    if (!this.dataProvider) {
      throw new Error('Not connected');
    }
    this.dataProvider.refresh(type);
  }

  /**
   * Refreshes data at specified cell.
   * Useful for performance optimization.
   * No viewport update will be triggered.
   *
   * @example
   * const grid = document.querySelector('revo-grid');
   * grid.setDataAt({ row: 0, col: 0, val: 'test' }); // refresh
   */
  @Method() async setDataAt({
    row,
    col,
    colType = 'rgCol',
    rowType = 'rgRow',
    val,
    skipDataUpdate = false,
  }: {
    row: number; // virtual
    col: number; // virtual
    val?: any;
    skipDataUpdate?: boolean;
  } & AllDimensionType) {
    if (this.dataProvider && this.columnProvider && !skipDataUpdate) {
      const columnProp = this.columnProvider.getColumn(col, colType)?.prop;
      if (columnProp !== undefined) {
        this.dataProvider.setCellData(
          {
            type: rowType,
            rowIndex: row,
            prop: columnProp,
            val,
          },
          false,
        );
      }
    }
    const dataElement: HTMLRevogrDataElement | null =
      this.element.querySelector(
        `revogr-data[type="${rowType}"][col-type="${colType}"]`,
      );
    return dataElement?.updateCell({
      row,
      col,
    });
  }

  /**
   * Scrolls viewport to specified row by index.
   */
  @Method() async scrollToRow(coordinate = 0) {
    if (!this.dimensionProvider) {
      throw new Error('Not connected');
    }
    const y = this.dimensionProvider.getViewPortPos({
      coordinate,
      dimension: 'rgRow',
    });
    await this.scrollToCoordinate({ y });
  }

  /**
   * Scrolls viewport to specified column by index.
   */
  @Method() async scrollToColumnIndex(coordinate = 0) {
    if (!this.dimensionProvider) {
      throw new Error('Not connected');
    }
    const x = this.dimensionProvider.getViewPortPos({
      coordinate,
      dimension: 'rgCol',
    });
    await this.scrollToCoordinate({ x });
  }

  /**
   * Scrolls viewport to specified column by prop
   */
  @Method() async scrollToColumnProp(
    prop: ColumnProp,
    dimension: DimensionTypeCol = 'rgCol',
  ) {
    if (!this.dimensionProvider || !this.columnProvider) {
      throw new Error('Not connected');
    }

    const coordinate = this.columnProvider.getColumnIndexByProp(
      prop,
      dimension,
    );
    if (coordinate < 0) {
      // already on the screen
      return;
    }
    const x = this.dimensionProvider.getViewPortPos({
      coordinate,
      dimension,
    });
    await this.scrollToCoordinate({ x });
  }

  /** Update columns */
  @Method() async updateColumns(cols: ColumnRegular[]) {
    this.columnProvider?.updateColumns(cols);
  }

  /** Add trimmed by type */
  @Method() async addTrimmed(
    trimmed: Record<number, boolean>,
    trimmedType = 'external',
    type: DimensionRows = 'rgRow',
  ) {
    if (!this.dataProvider) {
      throw new Error('Not connected');
    }
    const event = this.beforetrimmed.emit({
      trimmed,
      trimmedType,
      type,
    });
    if (event.defaultPrevented) {
      return event;
    }
    this.dataProvider.setTrimmed({ [trimmedType]: event.detail.trimmed }, type);
    this.aftertrimmed.emit();
    return event;
  }

  /**  Scrolls view port to coordinate */
  @Method() async scrollToCoordinate(cell: Partial<Cell>) {
    const pending = this.pendingPaneRender;
    if (pending) {
      if (typeof cell.x !== 'number' && typeof cell.y !== 'number') return;
      if (typeof cell.x === 'number') {
        pending.horizontal = {
          coordinate: cell.x,
          generation:
            this.scrollingService.getScrollIntent('rgCol')?.generation,
        };
      }
      pending.navigationRequested = true;
      pending.requestNavigation();
      this.allowPaneRender?.();
      // The row surfaces already exist. Starting their write now guards
      // against native feedback queued before this navigation.
      const rowScroll = this.viewport?.scrollToCell({ y: cell.y });
      await Promise.all([pending.ready, rowScroll]);
      return;
    }
    await this.viewport?.scrollToCell(cell);
  }

  /**  Open editor for cell. */
  @Method() async setCellEdit(
    rgRow: number,
    prop: ColumnProp,
    rowSource: DimensionRows = 'rgRow',
  ) {
    const rgCol = getColumnByProp(this.columns, prop);
    if (!rgCol) {
      return;
    }
    await timeout();
    const colGroup = rgCol.pin || 'rgCol';
    if (!this.columnProvider) {
      throw new Error('Not connected');
    }
    this.viewport?.setEdit(
      rgRow,
      this.columnProvider.getColumnIndexByProp(prop, colGroup),
      colGroup,
      rowSource,
    );
  }

  /**  Set focus range. */
  @Method() async setCellsFocus(
    cellStart: Cell = { x: 0, y: 0 },
    cellEnd: Cell = { x: 0, y: 0 },
    colType = 'rgCol',
    rowType = 'rgRow',
  ) {
    this.viewport?.setFocus(colType, rowType, cellStart, cellEnd);
  }

  /**  Get data from source */
  @Method() async getSource(type: DimensionRows = 'rgRow') {
    if (!this.dataProvider) {
      throw new Error('Not connected');
    }
    return this.dataProvider.stores[type].store.get('source');
  }

  /**
   * Get data from visible part of source
   * Trimmed/filtered rows will be excluded
   * @param type - type of source
   */
  @Method() async getVisibleSource(type: DimensionRows = 'rgRow') {
    if (!this.dataProvider) {
      throw new Error('Not connected');
    }
    return getVisibleSourceItem(this.dataProvider.stores[type].store);
  }

  /**
   * Provides access to rows internal store observer
   * Can be used for plugin support
   * @param type - type of source
   */
  @Method() async getSourceStore(
    type: DimensionRows = 'rgRow',
  ): Promise<Observable<DSourceState<DataType, DimensionRows>>> {
    if (!this.dataProvider) {
      throw new Error('Not connected');
    }
    return this.dataProvider.stores[type].store;
  }
  /**
   * Provides access to column internal store observer
   * Can be used for plugin support
   * @param type - type of column
   */
  @Method() async getColumnStore(
    type: DimensionCols = 'rgCol',
  ): Promise<Observable<DSourceState<ColumnRegular, DimensionCols>>> {
    if (!this.columnProvider) {
      throw new Error('Not connected');
    }
    return this.columnProvider.stores[type].store;
  }

  /**
   * Update column sorting
   * @param column - column prop and cellCompare
   * @param order - order to apply
   * @param additive - if false will replace current order
   *
   * later passed to SortingPlugin
   */
  @Method() async updateColumnSorting(
    column: Pick<ColumnRegular, 'prop' | 'cellCompare'>,
    order: 'asc' | 'desc' | undefined,
    additive: boolean,
  ) {
    this.sortingconfigchanged.emit({
      columns: [
        {
          prop: column.prop,
          order,
          cellCompare: column.cellCompare,
        },
      ],
      additive,
    });
  }

  /**
   * Clears column sorting
   */
  @Method() async clearSorting() {
    this.sortingconfigchanged.emit({
      columns: [],
    });
  }

  /**
   * Receive all columns in data source
   */
  @Method() async getColumns(): Promise<ColumnRegular[]> {
    if (!this.columnProvider) {
      throw new Error('Not connected');
    }
    return this.columnProvider.getColumns();
  }

  /**
   * Clear current grid focus. Grid has no longer focus on it.
   */
  @Method() async clearFocus() {
    const focused = this.viewport?.getFocused();
    const event = this.beforefocuslost.emit(focused);
    if (event.defaultPrevented) {
      return;
    }
    this.pendingColumnFocusRestore = undefined;
    this.selectionStoreConnector?.clearAll();
  }

  /** Whether this grid has completed its initial provider and plugin setup. */
  @Method() isGridReady(): Promise<boolean> {
    return Promise.resolve(this.isInited);
  }

  /**
   * Get all active plugins instances
   */
  @Method() async getPlugins(): Promise<PluginBaseComponent[]> {
    return this.pluginService.get();
  }

  /** Get an active plugin by constructor or case-insensitive stable name. */
  @Method() getPlugin<T extends PluginBaseComponent>(
    plugin: string | (new (...args: any[]) => T),
  ): Promise<T | undefined> {
    return Promise.resolve((typeof plugin === 'string'
      ? this.pluginService.getByName(plugin)
      : this.pluginService.getByClass(plugin)) as T | undefined);
  }

  /**
   * Get the currently focused cell.
   */
  @Method() async getFocused(): Promise<FocusedData | null> {
    return this.viewport?.getFocused() ?? null;
  }

  /**
   * Get size of content
   * Including all pinned data
   */
  @Method() async getContentSize(): Promise<Cell> {
    if (!this.dimensionProvider) {
      throw new Error('Not connected');
    }
    return this.dimensionProvider?.getFullSize();
  }
  /**
   * Get the currently selected Range.
   */
  // Stencil public methods must be asynchronous.
  // prettier-ignore
  @Method() async getSelectedRange(): Promise<(RangeArea & AllDimensionType) | null> { // NOSONAR
    return this.viewport?.getSelectedRange() ?? null;
  }

  /**
   * Refresh extra elements. Triggers re-rendering of extra elements and functions.
   * Part of extraElements and registerVNode methods.
   * Useful for plugins.
   */
  @Method() async refreshExtraElements() {
    this.extraService?.refresh();
  }

  /**
   * Get all providers for grid
   * Useful for external grid integration
   */
  @Method() async getProviders(): Promise<PluginProviders | undefined> {
    return this.getPluginData();
  }

  // #endregion

  // #region Listeners outside scope
  private clickTrackForFocusClear?: number;
  @Listen('touchstart', { target: 'document' })
  @Listen('mousedown', { target: 'document' })
  mousedownHandle(event: MouseEvent | TouchEvent) {
    const screenX = getPropertyFromEvent(event, 'screenX');
    const screenY = getPropertyFromEvent(event, 'screenY');
    if (screenX === null || screenY === null) {
      return;
    }

    this.clickTrackForFocusClear = screenX + screenY;
  }
  /**
   * To keep your elements from losing focus use mouseup/touchend e.preventDefault();
   */
  @Listen('touchend', { target: 'document' })
  @Listen('mouseup', { target: 'document' })
  async mouseupHandle(event: MouseEvent | TouchEvent) {
    const screenX = getPropertyFromEvent(event, 'screenX');
    const screenY = getPropertyFromEvent(event, 'screenY');
    if (screenX === null || screenY === null) {
      return;
    }

    if (event.defaultPrevented) {
      return;
    }
    const pos = screenX + screenY;
    // detect if mousemove then do nothing
    if (Math.abs((this.clickTrackForFocusClear ?? 0) - pos) > 10) {
      return;
    }

    // Check if action finished inside the document
    // if event prevented, or it is current table don't clear focus
    const path = event.composedPath();
    if (
      !path.includes(this.element) &&
      !(this.element.shadowRoot && path.includes(this.element.shadowRoot))
    ) {
      // Perform actions if the click is outside the component
      await this.clearFocus();
    }
  }
  // #endregion

  // #region Listeners
  /** Drag events */
  @Listen('rowdragstartinit') onRowDragStarted(
    e: CustomEvent<HTMLRevogrOrderEditorElementEventMap['rowdragstartinit']>,
  ) {
    const dragStart = this.rowdragstart.emit(e.detail);
    if (dragStart.defaultPrevented) {
      e.preventDefault();
      return;
    }
    this.orderService?.start(this.element, {
      ...e.detail,
      ...dragStart.detail,
    });
  }

  @Listen('rowdragendinit') onRowDragEnd() {
    this.orderService?.end();
  }

  @Listen('roworderchange') onRowOrderChange(
    e: CustomEvent<HTMLRevogrOrderEditorElementEventMap['roworderchange']>,
  ) {
    this.dataProvider?.changeOrder(e.detail);
  }

  @Listen('rowdragmoveinit') onRowDrag({ detail }: CustomEvent<PositionItem>) {
    this.orderService?.move(detail);
  }

  @Listen('rowdragmousemove') onRowMouseMove(e: CustomEvent<Cell>) {
    this.orderService?.moveTip(e.detail);
  }

  @Listen('celleditapply') async onCellEdit(
    e: CustomEvent<BeforeSaveDataDetails>,
  ) {
    const { defaultPrevented, detail } = this.beforeedit.emit(e.detail);
    await timeout();
    // apply data
    if (!defaultPrevented) {
      this.dataProvider?.setCellData(detail);

      // @feature: incrimental update for cells
      // this.dataProvider.setCellData(detail, false);
      // await this.setDataAt({
      //   row: detail.rowIndex,
      //   col: detail.colIndex,
      //   rowType: detail.type,
      //   colType: detail.colType,
      // });
      this.afteredit.emit(detail);
    }
  }

  @Listen('rangeeditapply') onRangeEdit(
    e: CustomEvent<HTMLRevogrOverlaySelectionElementEventMap['rangeeditapply']>,
  ) {
    if (!this.dataProvider) {
      throw new Error('Not connected');
    }
    const { defaultPrevented, detail } = this.beforerangeedit.emit(e.detail);
    if (defaultPrevented) {
      e.preventDefault();
      return;
    }
    this.dataProvider.setRangeData(detail.data, detail.type);
    this.afteredit.emit(detail);
  }

  @Listen('selectionchangeinit') onRangeChanged(
    e: CustomEvent<
      HTMLRevogrOverlaySelectionElementEventMap['selectionchangeinit']
    >,
  ) {
    const beforeange = this.beforerange.emit(e.detail);
    if (beforeange.defaultPrevented) {
      e.preventDefault();
    }
    const beforeFill = this.beforeautofill.emit(beforeange.detail);
    if (beforeFill.defaultPrevented) {
      e.preventDefault();
    }
  }

  @Listen('rowdropinit') onRowDropped(
    e: CustomEvent<{ from: number; to: number }>,
  ) {
    // e.cancelBubble = true;
    const { defaultPrevented } = this.roworderchanged.emit(e.detail);
    if (defaultPrevented) {
      e.preventDefault();
    }
  }

  @Listen('beforeheaderclick') onHeaderClick(
    e: CustomEvent<InitialHeaderClick>,
  ) {
    const { column, originalEvent } = e.detail;
    if (!column) {
      return;
    }
    const { defaultPrevented } = this.headerclick.emit({
      ...column,
      originalEvent,
    });
    if (defaultPrevented) {
      e.preventDefault();
    }
  }

  @Listen('beforecellfocusinit') onCellFocus(
    e: CustomEvent<BeforeSaveDataDetails>,
  ) {
    const { defaultPrevented } = this.beforecellfocus.emit(e.detail);
    if (!this.canFocus || defaultPrevented) {
      e.preventDefault();
    }
  }

  // #endregion

  // #region Private Properties
  @Element() element: HTMLRevoGridElement;
  extraElements: HTMLRevogrExtraElement['nodes'] = [];
  /**
   * Service for rendering extra elements as virtual nodes
   * Part of extraElements and registerVNode methods
   */
  extraService?: HTMLRevogrExtraElement;
  private pendingPaneRender?: {
    ready: Promise<void>;
    finish(scroll?: Promise<void>): void;
    horizontal?: { coordinate: number; generation?: number };
    navigationRequested?: boolean;
    navigation: Promise<void>;
    requestNavigation(): void;
  };
  private allowPaneRender?: () => void;
  private layoutOnly = false;
  private renderedLayoutOnly = false;

  columnProvider?: ColumnDataProvider;
  dataProvider?: DataProvider;
  dimensionProvider?: DimensionProvider;
  viewportProvider?: ViewportProvider;
  themeService: ThemeService;
  pluginService = new PluginService();
  viewport: ViewportService | null = null;
  isInited = false;

  orderService: OrdererService;
  selectionStoreConnector?: SelectionStoreConnector;
  scrollingService: GridScrollingService;
  private pendingColumnFocusRestore?: PendingColumnFocusRestore & {
    originalCell: Cell;
    preserveScroll?: boolean;
  };
  private appliedThemeRowSize?: number;
  private pendingNormalizedTheme?: string;
  private themeStyles: Record<string, string> = {};

  // #endregion

  // #region Watchers
  @Watch('columnTypes') columnTypesChanged() {
    // Column format change will trigger column structure update
    this.columnChanged(this.columns);
  }

  @Watch('columns') columnChanged(
    newVal: (ColumnGrouping | ColumnRegular)[] = [],
    _prevVal: (ColumnGrouping | ColumnRegular)[] | undefined = undefined,
    __watchName: string = 'columns',
    init = false,
  ) {
    if (!this.dimensionProvider || !this.columnProvider) {
      return;
    }
    const focusToRestore = init ? undefined : this.getColumnFocusRestore();
    const beforeGatherEvent = this.beforecolumnsgather.emit({
      columns: [...newVal],
    });
    if (beforeGatherEvent.defaultPrevented) {
      return;
    }
    const columnGather = getColumns(
      beforeGatherEvent.detail.columns,
      0,
      this.columnTypes,
    );
    const beforeSetEvent = this.beforecolumnsset.emit(columnGather);
    if (beforeSetEvent.defaultPrevented) {
      return;
    }
    this.dimensionProvider.applyNewColumns(
      beforeSetEvent.detail.columns,
      this.disableVirtualX,
      init,
      this.virtualX,
    );
    const beforeApplyEvent = this.beforecolumnapplied.emit(columnGather);
    if (beforeApplyEvent.defaultPrevented) {
      return;
    }
    const columns = this.columnProvider.setColumns(beforeApplyEvent.detail);
    if (
      this.viewport &&
      this.element.isConnected &&
      !this.pendingPaneRender &&
      this.columnProvider.stores.rgCol.store.get('items').length &&
      !this.viewport.columns.some((pane) => pane.type === 'rgCol')
    ) {
      let finish!: (scroll?: Promise<void>) => void;
      const ready = new Promise<void>((resolve) => {
        finish = resolve;
      });
      let requestNavigation!: () => void;
      const navigation = new Promise<void>((resolve) => {
        requestNavigation = resolve;
      });
      this.pendingPaneRender = { ready, finish, navigation, requestNavigation };
    }
    if (focusToRestore) {
      this.pendingColumnFocusRestore = focusToRestore;
    }
    const order: SortingOrder = {};
    for (const prop of Object.keys(beforeApplyEvent.detail.sort)) {
      order[prop] = beforeApplyEvent.detail.sort[prop].order;
    }
    this.aftercolumnsset.emit({
      columns,
      order,
    });
  }

  /**
   * Capture logical focus before columns are repartitioned by pin state.
   * Regression case: selecting a regular cell, then pinning that column left,
   * used to let the new pinned viewport reuse the old rgCol selection store.
   */
  private getColumnFocusRestore(): typeof this.pendingColumnFocusRestore {
    const focused = this.viewport?.getFocused();
    const prevStoreX = this.selectionStoreConnector?.focusedStore?.position.x;
    const prop = focused?.column?.prop;
    if (!focused || prop === undefined || prevStoreX === undefined) {
      return;
    }
    return {
      prop,
      originalCell: focused.cell,
      colType: focused.colType,
      colIndex: focused.cell.x,
      prevStoreX,
      rowType: focused.rowType,
      rowIndex: focused.cell.y,
    };
  }

  /**
   * Reapply focus by column prop after render, once pinning has moved the
   * column to its new viewport and virtual index.
   */
  private restoreColumnFocusAfterRender() {
    const pending = this.pendingColumnFocusRestore;
    if (!pending) {
      return;
    }
    this.pendingColumnFocusRestore = undefined;
    if (!this.viewport || !this.columnProvider) {
      return;
    }
    const focused = this.selectionStoreConnector?.focusedStore;
    // Repartitioning can clear focus, but a newly selected cell wins.
    if (focused && focused.cell !== pending.originalCell) {
      return;
    }
    const column =
      this.columnProvider.getColumnByProp(pending.prop)?.[0] ??
      getColumnByProp(this.columns, pending.prop);
    if (!column) {
      return;
    }
    const colType: DimensionCols = column.pin || 'rgCol';
    const columnIndex = this.columnProvider.getColumnIndexByProp(
      pending.prop,
      colType,
    );
    if (columnIndex < 0) {
      return;
    }
    // Header-only column refreshes should not collapse an existing range.
    // Replay focus only when pin/unpin or repartitioning moved the logical column.
    if (
      colType === pending.colType &&
      columnIndex === pending.colIndex &&
      pending.prevStoreX === focused?.position.x
    ) {
      return;
    }
    const cell = {
      x: columnIndex,
      y: pending.rowIndex,
    };
    if (pending.preserveScroll) {
      const focus = Array.from(
        this.element.querySelectorAll('revogr-focus'),
      ).find(
        (pane) =>
          pane.colType === colType &&
          pane.rowType === pending.rowType &&
          pane.closest('revo-grid') === this.element,
      );
      focus?.addEventListener(
        'beforescrollintoview',
        (event) => {
          const current = focus.selectionStore.get('focus');
          if (current?.x === cell.x && current.y === cell.y)
            event.preventDefault();
        },
        { once: true },
      );
    }
    this.viewport.setFocus(colType, pending.rowType, cell, cell);
  }

  private refreshColumnsOnConfigChange<T>(newVal: T, prevVal: T) {
    if (newVal === prevVal) {
      return;
    }
    this.columnChanged(this.columns);
  }

  @Watch('disableVirtualX') disableVirtualXChanged(
    newVal = false,
    prevVal = false,
  ) {
    this.refreshColumnsOnConfigChange(newVal, prevVal);
  }

  @Watch('virtualX') virtualXChanged(
    newVal: DimensionCols[] = ['rgCol'],
    prevVal: DimensionCols[] = ['rgCol'],
  ) {
    this.refreshColumnsOnConfigChange(newVal, prevVal);
  }

  @Watch('rowSize') rowSizeChanged(s: number) {
    if (!this.themeService || !this.dimensionProvider) {
      return;
    }
    this.themeService.rowSize = s;
    this.applyTheme(this.theme, false, false, 'rowSize');
  }

  @Watch('colSize') colSizeChanged(s: number) {
    if (!this.dimensionProvider || !this.columnProvider) {
      return;
    }
    this.dimensionProvider.setSettings(
      { originItemSize: getColumnSize(s) },
      'rgCol',
    );
    this.columnChanged(this.columns);
  }

  @Watch('theme') themeChanged(
    t: string,
    _?: string,
    __ = 'theme',
    init = false,
  ) {
    if (!this.themeService || !this.dimensionProvider) {
      return;
    }

    if (this.pendingNormalizedTheme === t) {
      this.pendingNormalizedTheme = undefined;
      return;
    }

    const normalizedTheme = getTheme(t);
    if (normalizedTheme !== t) {
      this.pendingNormalizedTheme = normalizedTheme;
      this.theme = normalizedTheme;
    }
    this.applyTheme(normalizedTheme, init, true, 'theme');
  }

  @Watch('themeDefinitions') themeDefinitionsChanged(
    definitions: ThemeDefinition[] = [],
  ) {
    if (!this.themeService || !this.dimensionProvider) {
      return;
    }
    this.themeService.setDefinitions(definitions);
    this.applyTheme(this.theme, false, true, 'themeDefinitions');
  }

  private applyTheme(
    theme: string,
    init: boolean,
    emitEvent: boolean,
    reason: 'theme' | 'themeDefinitions' | 'rowSize',
  ) {
    const resolvedTheme = this.themeService.register(theme);
    const rowSize = this.themeService.rowSize;
    const densityChanged = this.appliedThemeRowSize !== rowSize;
    const hadAppliedTheme = this.appliedThemeRowSize !== undefined;
    this.appliedThemeRowSize = rowSize;
    this.themeStyles = this.getThemeStyles();

    if (densityChanged) {
      this.dimensionProvider?.setSettings({ originItemSize: rowSize }, 'rgRow');
      if (!init && hadAppliedTheme) {
        this.rowDefChanged(
          this.rowDefinitions,
          this.rowDefinitions,
          reason,
          true,
        );
      }
    }

    if (emitEvent) {
      this.afterthemechanged.emit(resolvedTheme.name);
    }
  }

  private getThemeStyles(): Record<string, string> {
    const styles: Record<string, string> = {
      '--rg-theme-row-size': `${this.themeService.rowSize}px`,
    };
    for (const [name, value] of Object.entries(
      this.themeService.theme.tokens,
    )) {
      const cssVariable = themeTokenCssVariables[name as ThemeTokenName];
      if (cssVariable && value) {
        styles[cssVariable] = value;
      }
    }
    return styles;
  }

  @Watch('source')
  @Watch('pinnedBottomSource')
  @Watch('pinnedTopSource')
  dataSourceChanged<T extends DataType>(
    newVal: T[] = [],
    _: T[] | undefined,
    watchName: string,
  ) {
    if (!this.dataProvider) {
      return;
    }
    let type: DimensionRows = 'rgRow';
    switch (watchName) {
      case 'pinnedBottomSource':
        type = 'rowPinEnd';
        break;
      case 'pinnedTopSource':
        type = 'rowPinStart';
        break;
      case 'source':
        type = 'rgRow';
        /**
         * Applied for source only for cross compatability between plugins
         */
        const beforesourceset = this.beforesourceset.emit({
          type,
          source: newVal,
        });
        newVal = beforesourceset.detail.source as T[];
        break;
    }
    const beforesourceset = this.beforeanysource.emit({
      type,
      source: newVal,
    });
    const newSource = [...beforesourceset.detail.source];
    this.dataProvider.setData(newSource, type, this.disableVirtualY);

    /**
     * Applied for source only for cross compatability between plugins
     */
    if (watchName === 'source') {
      this.aftersourceset.emit({
        type,
        source: newVal,
      });
    }
    this.afteranysource.emit({
      type,
      source: newVal,
    });
  }

  @Watch('disableVirtualY') disableVirtualYChanged(
    newVal = false,
    prevVal = false,
  ) {
    if (newVal === prevVal) {
      return;
    }
    this.dataSourceChanged(this.source, this.source, 'source');
  }

  @Watch('rowDefinitions') rowDefChanged(
    after: RowDefinition[],
    before?: RowDefinition[],
    _watchName?: string,
    forceUpdate = true,
  ) {
    // in firefox it's triggered before init
    if (!this.dimensionProvider || !this.dataProvider) {
      return;
    }
    const {
      detail: { vals: newVal, oldVals: oldVal },
    } = this.beforerowdefinition.emit({
      vals: after,
      oldVals: before,
    });
    this.dimensionProvider.syncRowDefinitions(newVal);
    const newRows = rowDefinitionByType(newVal);
    const oldRows = rowDefinitionByType(oldVal);
    const dataProvider = this.dataProvider;
    const dimensionProvider = this.dimensionProvider;
    rowTypes.forEach((t) => {
      const newSizes = newRows[t];
      const oldSizes = oldRows[t];
      if (!newSizes && !oldSizes && !forceUpdate) {
        return;
      }
      const sizes: ViewSettingSizeProp = {
        ...dimensionProvider.stores[t].store.get('sizes'),
      };
      const definitionSizes = newSizes?.sizes || {};
      const previousDefinitionSizes = oldSizes?.sizes || {};
      const items = dataProvider.stores[t].store.get('items');
      items.forEach((physicalIndex, virtualIndex) => {
        if (
          Object.hasOwn(previousDefinitionSizes, physicalIndex) &&
          sizes[virtualIndex] === previousDefinitionSizes[physicalIndex]
        ) {
          delete sizes[virtualIndex];
        }
        if (Object.hasOwn(definitionSizes, physicalIndex)) {
          sizes[virtualIndex] = definitionSizes[physicalIndex];
        }
      });
      dimensionProvider.setCustomSizes(t, sizes);
    });
  }

  @Watch('trimmedRows') trimmedRowsChanged(
    newVal: Record<number, boolean> = {},
  ) {
    this.addTrimmed(newVal);
  }
  /**
   * Grouping
   */
  @Watch('grouping') groupingChanged(newVal: GroupingOptions = {}) {
    this.pluginService.getByClass(GroupingRowPlugin)?.setGrouping(newVal || {});
  }
  /**
   * Stretch Plugin Apply
   */
  @Watch('stretch') applyStretch(isStretch: boolean | string) {
    if (
      !this.dimensionProvider ||
      !this.dataProvider ||
      !this.columnProvider ||
      !this.viewportProvider
    ) {
      return;
    }
    if (isStretch === 'false') {
      isStretch = false;
    }

    const pluginData = this.getPluginData();
    if (!pluginData) {
      return;
    }
    const stretch = this.pluginService.getByClass(StretchColumn);
    if ((typeof isStretch === 'boolean' && isStretch) || isStretch === 'true') {
      if (!stretch) {
        this.pluginService.add(new StretchColumn(this.element, pluginData));
      } else if (isStretchPlugin(stretch)) {
        stretch.applyStretch(this.columnProvider.getRawColumns());
      }
    } else if (stretch) {
      this.pluginService.remove(stretch);
    }
  }

  @Watch('filter') applyFilter(cfg: boolean | ColumnFilterConfig) {
    this.filterconfigchanged.emit(cfg);
    // Existing plugins handle the event. A newly added plugin starts with the
    // current config and applies it to the source that is already loaded.
    if (this.filter === cfg) {
      this.ensureFilterPlugin(cfg)?.applySourceFilters();
    }
  }

  @Watch('exporting') applyExporting() {
    if (this.exporting) {
      this.ensureCorePlugin(ExportFilePlugin);
    }
  }

  @Watch('canMoveColumns') applyColumnMove() {
    if (this.canMoveColumns) {
      this.ensureCorePlugin(ColumnMovePlugin);
    }
  }

  @Watch('sorting') applySorting(cfg?: SortingConfig) {
    this.sortingconfigchanged.emit(cfg);
  }

  @Watch('rowHeaders') rowHeadersChange(rowHeaders?: RowHeaders | boolean) {
    this.rowheaderschanged.emit(rowHeaders);
  }

  @Watch('resizeRow') resizeRowChanged() {
    this.syncRowResizeConfig();
  }

  /**
   * Register external VNodes
   */
  @Watch('registerVNode') registerOutsideVNodes(
    elements: HTMLRevogrExtraElement['nodes'] = [],
  ) {
    this.extraElements = elements;
  }

  @Watch('additionalData') additionalDataChanged(data: any) {
    this.additionaldatachanged.emit(data);
  }

  @Watch('aria-label')
  @Watch('aria-labelledby')
  @Watch('aria-describedby')
  @Watch('aria-description')
  gridAccessibleLabelChanged() {
    forceUpdate(this);
  }

  /**
   * Watch for RTL changes and reapply column ordering
   */
  @Watch('rtl') rtlChanged() {
    // The RTL plugin will handle the transformation automatically
    // Just trigger a column refresh to ensure the plugin processes the change
    this.columnChanged(this.columns);
  }

  /**
   * User can add plugins via plugins property
   */
  @Watch('plugins') pluginsChanged(
    plugins: GridPlugin[] = [],
    prevPlugins?: GridPlugin[],
  ) {
    this.pluginService.addUserPluginsAndCreate(
      this.element,
      plugins,
      prevPlugins,
      this.getPluginData(),
    );
    this.syncRowResizeConfig();
  }
  // #endregion

  // #region Plugins
  private setPlugins() {
    // remove old plugins if any
    this.removePlugins();
    // pass data provider to plugins
    const pluginData = this.getPluginData();
    if (!pluginData) {
      return;
    }

    // register system plugins
    this.setCorePlugins(pluginData);
    // register user plugins
    this.pluginsChanged(this.plugins);
  }

  private setCorePlugins(pluginData: PluginProviders) {
    if (this.accessible) {
      this.pluginService.add(new WCAGPlugin(this.element, pluginData));
    }

    // register RTL plugin
    this.pluginService.add(new RTLPlugin(this.element, pluginData));

    // register auto size plugin
    if (this.autoSizeColumn) {
      this.pluginService.add(
        new AutoSizeColumnPlugin(
          this.element,
          pluginData,
          typeof this.autoSizeColumn === 'object'
            ? this.autoSizeColumn
            : undefined,
        ),
      );
    }

    this.ensureFilterPlugin(this.filter);
    this.applyExporting();

    // register sorting plugin
    this.pluginService.add(new SortingPlugin(this.element, pluginData));

    // register grouping plugin
    this.pluginService.add(new GroupingRowPlugin(this.element, pluginData));
    this.pluginService.add(new RowResizePlugin(this.element, pluginData));
    this.applyColumnMove();
  }

  private ensureFilterPlugin(cfg: boolean | ColumnFilterConfig) {
    if (!cfg) {
      return;
    }
    return this.ensureCorePlugin(
      FilterPlugin,
      (providers) =>
        new FilterPlugin(
          this.element,
          providers,
          typeof cfg === 'object' ? cfg : undefined,
        ),
    );
  }

  private ensureCorePlugin<T extends BasePlugin>(
    Plugin: new (element: HTMLRevoGridElement, providers: PluginProviders) => T,
    create = (providers: PluginProviders) =>
      new Plugin(this.element, providers),
  ): T | undefined {
    if (!this.element.isConnected || this.pluginService.getByClass(Plugin)) {
      return;
    }
    const providers = this.getPluginData();
    if (!providers) {
      return;
    }
    const plugin = create(providers);
    this.pluginService.add(plugin);
    return plugin;
  }

  private syncRowResizeConfig() {
    const plugin = this.pluginService.getByClass(RowResizePlugin);
    plugin?.syncGridConfig();
  }

  getPluginData(): PluginProviders | undefined {
    if (
      !this.dimensionProvider ||
      !this.dataProvider ||
      !this.columnProvider ||
      !this.viewportProvider ||
      !this.selectionStoreConnector
    ) {
      return;
    }

    // pass data provider to plugins
    const pluginData: PluginProviders = {
      data: this.dataProvider,
      column: this.columnProvider,
      dimension: this.dimensionProvider,
      viewport: this.viewportProvider,
      selection: this.selectionStoreConnector,
      plugins: this.pluginService,
    };

    return pluginData;
  }

  private removePlugins() {
    this.pluginService.destroy();
  }
  // #endregion

  // if reconnect to dom we need to set up plugins
  connectedCallback() {
    if (this.isInited) {
      this.setPlugins();
      forceUpdate(this);
    }
    this.created.emit();
  }

  /**
   * Called once just after the component is first connected to the DOM.
   * Since this method is only called once, it's a good place to load data asynchronously and to setup the state
   * without triggering extra re-renders.
   * A promise can be returned, that can be used to wait for the first render().
   */
  componentWillLoad() {
    // #region Setup Providers
    this.viewportProvider = new ViewportProvider();
    this.themeService = new ThemeService({
      rowSize: this.rowSize,
    });
    this.themeService.setDefinitions(this.themeDefinitions);
    this.dimensionProvider = new DimensionProvider(this.viewportProvider, {
      realSizeChanged: (k: MultiDimensionType) =>
        this.contentsizechanged.emit(k),
      rowDefinitionsChanged: (definitions) => {
        this.rowDefinitions = definitions;
      },
    });
    this.dimensionProvider.setSettings(
      { originItemSize: getColumnSize(this.colSize) },
      'rgCol',
    );
    this.columnProvider = new ColumnDataProvider();
    this.selectionStoreConnector = new SelectionStoreConnector();
    this.dataProvider = new DataProvider(this.dimensionProvider);
    // #endregion

    this.registerOutsideVNodes(this.registerVNode);

    // init plugins
    this.setPlugins();

    // set data
    this.applyStretch(this.stretch);
    this.themeChanged(this.theme, undefined, undefined, true);
    this.columnChanged(this.columns, undefined, undefined, true);
    this.dataSourceChanged(this.source, undefined, 'source');
    this.dataSourceChanged(this.pinnedTopSource, undefined, 'pinnedTopSource');
    this.dataSourceChanged(
      this.pinnedBottomSource,
      undefined,
      'pinnedBottomSource',
    );
    if (Object.keys(this.trimmedRows ?? {}).length > 0) {
      this.trimmedRowsChanged(this.trimmedRows);
    }
    this.rowDefChanged(this.rowDefinitions, undefined, undefined, false);

    // init grouping
    if (this.grouping && Object.keys(this.grouping).length > 0) {
      this.groupingChanged(this.grouping);
    }

    // init scrolling service
    this.scrollingService = new GridScrollingService(
      (e: ViewPortScrollEvent) => {
        this.dimensionProvider?.setViewPortCoordinate({
          coordinate: e.coordinate,
          type: e.dimension,
        });
        this.viewportscroll.emit(e);
      },
    );

    this.aftergridinit.emit();
    // set inited flag for connectedCallback
    this.isInited = true;
  }

  componentWillRender() {
    const event = this.beforegridrender.emit();
    if (event.defaultPrevented) {
      this.layoutOnly = false;
      return false;
    }
    const jobs = Promise.all(this.jobsBeforeRender);
    const view = this.element.ownerDocument.defaultView;
    if (!view || !this.jobsBeforeRender.length) {
      this.layoutOnly = false;
      return jobs;
    }

    // A job can start navigation even after this lifecycle hook has begun.
    // Mount the scroll surfaces if the jobs are waiting for that pane.
    let frame: number | undefined;
    const pane = new Promise<boolean>((resolve) => {
      this.allowPaneRender = () => {
        frame ??= view.requestAnimationFrame(() => {
          frame = undefined;
          if (this.pendingPaneRender) resolve(true);
        });
      };
    });
    if (this.pendingPaneRender?.navigationRequested) this.allowPaneRender?.();
    return Promise.race([jobs.then(() => false), pane])
      .then(
        (layoutOnly) => {
          this.layoutOnly = layoutOnly;
          if (layoutOnly) {
            const renderData = () => forceUpdate(this);
            void jobs.then(renderData, renderData);
          }
        },
        (error) => {
          this.layoutOnly = false;
          throw error;
        },
      )
      .finally(() => {
        this.allowPaneRender = undefined;
        if (frame !== undefined) view.cancelAnimationFrame(frame);
      });
  }

  componentDidRender() {
    if (
      this.pendingPaneRender &&
      !this.columnProvider?.stores.rgCol.store.get('items').length &&
      !this.viewport?.columns.some((pane) => pane.type === 'rgCol')
    ) {
      this.finishPaneRender(true);
    }
    if (this.renderedLayoutOnly) return;
    this.restoreColumnFocusAfterRender();
    this.aftergridrender.emit();
  }

  private waitForDataJobs = async (jobs: Promise<unknown>) => {
    const pending = this.pendingPaneRender;
    if (!pending) {
      await jobs;
      return true;
    }

    // Data hooks can register jobs after the grid's own render gate runs.
    // Keep those jobs live, and release the pane if a job needs its scroll.
    const ready = await Promise.race([
      jobs.then(() => true),
      pending.navigation.then(() => false),
    ]);
    if (!ready) {
      this.renderedLayoutOnly = true;
      // The next render must remove the pane's job gate from the data props.
      void Promise.allSettled([jobs, pending.ready]).then(() =>
        forceUpdate(this),
      );
    }
    return ready;
  };

  private finishPaneRender(rendered: boolean) {
    const pending = this.pendingPaneRender;
    this.pendingPaneRender = undefined;
    if (!pending) return;
    if (!rendered) {
      pending.finish();
      return;
    }
    if (this.renderedLayoutOnly && this.pendingColumnFocusRestore) {
      this.pendingColumnFocusRestore.preserveScroll = true;
    }
    const x = pending.horizontal;
    const cell: Partial<Cell> = {};
    if (x) {
      const horizontal = this.scrollingService.getScrollIntent('rgCol');
      cell.x =
        x.generation === horizontal?.generation
          ? x.coordinate
          : horizontal?.coordinate;
    }
    cell.y =
      this.scrollingService.getScrollIntent('rgRow')?.coordinate ??
      this.viewportProvider?.stores.rgRow.lastCoordinate ??
      0;
    pending.finish(this.viewport?.scrollToCell(cell));
  }

  render() {
    if (
      !this.dimensionProvider ||
      !this.dataProvider ||
      !this.columnProvider ||
      !this.viewportProvider ||
      !this.selectionStoreConnector
    ) {
      return;
    }
    this.renderedLayoutOnly = this.layoutOnly;
    const waitForDataJobs = this.pendingPaneRender
      ? this.waitForDataJobs
      : undefined;
    const contentHeight =
      this.dimensionProvider.stores['rgRow'].store.get('realSize');
    const wcag = this.pluginService.getByClass(WCAGPlugin);
    const accessible = !!wcag;

    // init viewport service helpers
    this.viewport = new ViewportService(
      {
        columnProvider: this.columnProvider,
        dataProvider: this.dataProvider,
        dimensionProvider: this.dimensionProvider,
        viewportProvider: this.viewportProvider,
        scrollingService: this.scrollingService,
        orderService: this.orderService,
        selectionStoreConnector: this.selectionStoreConnector,
        noHorizontalScrollTransfer: this.noHorizontalScrollTransfer,
        disableVirtualX: this.disableVirtualX,
        virtualX: this.virtualX,
        disableVirtualY: this.disableVirtualY,
        resize: (c) => this.aftercolumnresize.emit(c),
      },
      contentHeight,
    );

    // #region ViewportSections
    /**
     * The code renders a viewport divided into sections.
     * It starts by rendering the pinned start, data, and pinned end sections.
     * Within each section, it renders columns along with their headers, pinned top, center data, and pinned bottom.
     * The code iterates over the columns and their data to generate the view port's HTML structure.
     */

    const viewportSections: (VNode | VNode[])[] = [];

    // Row headers setting
    if (this.rowHeaders && this.viewport.columns.length) {
      const anyView = this.viewport.columns[0];
      viewportSections.push(
        <revogr-row-headers
          accessible={accessible}
          treegridOwnership={wcag?.ownership}
          additionalData={this.additionalData}
          height={contentHeight}
          rowClass={this.rowClass}
          resize={this.resize}
          dataPorts={anyView.dataPorts}
          headerProp={anyView.headerProp}
          jobsBeforeRender={this.jobsBeforeRender}
          waitForJobs={waitForDataJobs}
          layoutOnly={this.layoutOnly}
          rowHeaderColumn={
            typeof this.rowHeaders === 'object' ? this.rowHeaders : undefined
          }
          onScrollview={({ detail: e }: CustomEvent) =>
            this.scrollingService.proxyScroll(e, 'headerRow')
          }
          onRef={({ detail: e }: CustomEvent) =>
            this.scrollingService.registerElement(e, 'headerRow')
          }
        />,
      );
    }

    // Viewport section render
    const isMobile = isMobileDevice();
    const viewPortHtml: VNode[] = [];

    // Render viewports column(horizontal sections)
    for (let view of this.viewport.columns) {
      const headerProperties: HeaderProperties = {
        ...view.headerProp,
        accessible,
        headerRowIndices: wcag?.headerRowIndices,
        type: view.type,
        additionalData: this.additionalData,
        viewportCol: view.viewportCol,
        selectionStore: view.columnSelectionStore,
        canResize: this.resize,
        readonly: this.readonly,
        columnFilter: !!this.filter,
      };
      // Column headers
      const dataViews: VNode[] = [
        <revogr-header
          {...headerProperties}
          {...wcag?.ownership.paneProps(view.type)}
          layoutOnly={this.layoutOnly}
          slot={HEADER_SLOT}
        />,
      ];

      // Render viewport data (vertical sections)
      view.dataPorts.forEach((data) => {
        const key = `${data.type}_${view.type}`;
        const dataView = (
          <revogr-overlay-selection
            {...data}
            canDrag={this.canDrag && data.canDrag}
            isMobileDevice={isMobile}
            onSelectall={() => this.selectionStoreConnector?.selectAll()}
            editors={this.editors}
            readonly={this.readonly}
            range={this.range}
            useClipboard={this.useClipboard}
            applyChangesOnClose={this.applyOnClose}
            additionalData={this.additionalData}
            slot={data.slot}
            onBeforenextvpfocus={(e) =>
              this.selectionStoreConnector?.beforeNextFocusCell(e.detail)
            }
            onCanceledit={() => this.selectionStoreConnector?.setEdit(false)}
            onSetedit={(e) => {
              const event = this.beforeeditstart.emit(e.detail);
              if (event.defaultPrevented) {
                e.preventDefault();
              } else {
                this.selectionStoreConnector?.setEdit(e.detail.val);
              }
            }}
          >
            <revogr-data
              {...data}
              {...wcag?.ownership.rowGroupProps(
                view.type,
                data.type,
                data.dataStore.get('items').length > 0,
              )}
              colType={view.type}
              key={key}
              readonly={this.readonly}
              range={this.range}
              rowClass={this.rowClass}
              rowSelectionStore={data.rowSelectionStore}
              additionalData={this.additionalData}
              layoutOnly={this.layoutOnly}
              jobsBeforeRender={this.jobsBeforeRender}
              waitForJobs={waitForDataJobs}
              slot={DATA_SLOT}
            >
              <slot name={`data-${view.type}-${data.type}`} />
            </revogr-data>
            <revogr-temp-range
              selectionStore={data.selectionStore}
              dimensionRow={data.dimensionRow}
              dimensionCol={data.dimensionCol}
            />
            <revogr-focus
              colData={data.colData}
              dataStore={data.dataStore}
              focusTemplate={this.focusTemplate}
              rowType={data.type}
              colType={view.type}
              selectionStore={data.selectionStore}
              dimensionRow={data.dimensionRow}
              dimensionCol={data.dimensionCol}
            >
              <slot name={`focus-${view.type}-${data.type}`} />
            </revogr-focus>
          </revogr-overlay-selection>
        );

        dataViews.push(dataView);
      });

      // Add viewport scroll in the end
      viewPortHtml.push(
        <revogr-viewport-scroll
          {...view.prop}
          accessible={accessible}
          onResizeviewport={(event) => {
            if (event.target !== event.currentTarget) return;
            view.prop.onResizeviewport?.(event);
            const pending = this.pendingPaneRender;
            if (
              pending &&
              view.type === 'rgCol' &&
              event.detail.dimension === 'rgRow'
            ) {
              // Let native scroll events from the measurement deliver their
              // intent before synchronizing the newly mounted pane.
              requestAnimationFrame(() => {
                if (this.pendingPaneRender === pending)
                  this.finishPaneRender(true);
              });
            }
          }}
          ref={(el) =>
            this.scrollingService.registerElement(el, `${view.prop.key}`)
          }
          onScrollviewport={(e) => {
            if (
              this.pendingPaneRender &&
              view.type === 'rgCol' &&
              e.detail.dimension === 'rgRow' &&
              getResizeScrollFeedback(e.detail) === 'initial'
            )
              return;
            void this.scrollingService.proxyScroll(
              e.detail,
              `${view.prop.key}`,
              this.noHorizontalScrollTransfer && e.detail.dimension === 'rgCol',
            );
          }}
          onScrollviewportsilent={(e) =>
            this.scrollingService.scrollSilentService(
              e.detail,
              `${view.prop.key}`,
            )
          }
        >
          {dataViews}
        </revogr-viewport-scroll>,
      );
    }

    viewportSections.push(viewPortHtml);
    // #endregion

    const typeRow: DimensionType = 'rgRow';
    const typeCol: DimensionType = 'rgCol';

    const viewports = this.viewportProvider.stores;
    const dimensions = this.dimensionProvider.stores;

    const verticalScroll = (
      <revogr-scroll-virtual
        class="vertical"
        dimension={typeRow}
        clientSize={viewports[typeRow].store.get('clientSize')}
        virtualSize={viewports[typeRow].store.get('virtualSize')}
        realSize={dimensions[typeRow].store.get('realSize')}
        ref={(el) => this.scrollingService.registerElement(el, 'rowScroll')}
        onScrollvirtual={(e) => this.scrollingService.proxyScroll(e.detail)}
      />
    );

    const horizontalScroll = (
      <revogr-scroll-virtual
        class="horizontal"
        dimension={typeCol}
        clientSize={viewports[typeCol].store.get('clientSize')}
        virtualSize={viewports[typeCol].store.get('virtualSize')}
        dimensionStore={dimensions[typeCol].store}
        ref={(el) => this.scrollingService.registerElement(el, 'colScroll')}
        onScrollvirtual={(e) => this.scrollingService.proxyScroll(e.detail)}
      />
    );

    return (
      <Host
        dir={this.rtl ? 'rtl' : 'ltr'}
        data-rg-theme-scheme={this.themeService.theme.colorScheme}
        style={this.themeStyles}
      >
        {this.hideAttribution ? null : (
          <revogr-attribution class="attribution" />
        )}
        <slot name="header" />
        <div
          class="main-viewport"
          onClick={(e: MouseEvent) => {
            if (e.currentTarget === e.target) {
              this.viewport?.clearEdit();
            }
          }}
        >
          {wcag && (
            <div class="rg-semantic-treegrid" {...wcag.treegridAttributes}>
              <revogr-extra
                class="rg-accessible-header-rows"
                nodes={wcag.ownership.nodes}
              />
            </div>
          )}
          <div class="viewports">
            <slot name="viewport" />
            {viewportSections}
            {verticalScroll}
            <OrderRenderer ref={(e) => (this.orderService = e)} />
          </div>
        </div>
        {horizontalScroll}
        <revogr-extra
          ref={(el) => (this.extraService = el)}
          nodes={this.extraElements}
        />
        <slot name="footer" />
      </Host>
    );
  }

  disconnectedCallback() {
    this.finishPaneRender(false);
    // Remove all plugins, to avoid memory leaks
    // and unexpected behaviour when the component is removed
    this.removePlugins();
  }
}
