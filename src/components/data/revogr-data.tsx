import {
  type VNode,
  Component,
  Host,
  Watch,
  Element,
  Event,
  Prop,
  EventEmitter,
  h,
  Method,
  State,
} from '@stencil/core';

import ColumnService from './column.service';
import { DATA_COL, DATA_ROW, ROW_FOCUSED_CLASS } from '../../utils/consts';

import { type DSourceState, getSourceItem } from '@store';
import RowRenderer, { PADDING_DEPTH } from './row-renderer';
import GroupingRowRenderer from '../../plugins/groupingRow/grouping.row.renderer';
import { isGrouping } from '../../plugins/groupingRow/grouping.service';
import { RowHighlightPlugin } from './row-highlight.plugin';
import { convertVNodeToHTML } from '../vnode/vnode.utils';
import { CellRenderer } from './cell-renderer';
import { CELL_REDRAW, type CellVNode } from './cell-redraw';
import type {
  AllDimensionType,
  CellTemplateProp,
  DimensionCols,
  DimensionRows,
  ViewportState,
  DimensionSettingsState,
  BeforeRowRenderEvent,
  Providers,
  ColumnRegular,
  DataType,
  CellProps,
  BeforeCellRenderEvent,
  DragStartEvent,
  VirtualPositionItem,
  RangeArea,
  SelectionStoreState,
} from '@type';
import type { Observable } from '../../utils';
import type { RowGroupingProps } from '../../plugins';

// Templates can depend on any pane, including pinned rows with separate stores.
// Invalidate all panes of this grid without scheduling an extra render.
const redrawTokens = new WeakMap<object, symbol>();

/**
 * This component is responsible for rendering data
 * Rows, columns, groups and cells
 */
@Component({
  tag: 'revogr-data',
  styleUrl: 'revogr-data-style.scss',
})
export class RevogrData {
  // #region Properties
  /**
   * Readonly mode
   */
  @Prop() readonly: boolean;
  /**
   * Range allowed
   */
  @Prop() range: boolean;

  /**
   * Defines property from which to read row class
   */
  @Prop() rowClass: string;
  /**
   * Additional data to pass to renderer
   * Used in plugins such as vue or react to pass root app entity to cells
   */
  @Prop() additionalData: any;
  /** Stores */
  /** Selection, range, focus for row selection */
  @Prop() rowSelectionStore!: Observable<SelectionStoreState>;
  /** Viewport Y */
  @Prop() viewportRow!: Observable<ViewportState>;
  /** Viewport X */
  @Prop() viewportCol!: Observable<ViewportState>;
  /** Dimension settings Y */
  @Prop() dimensionRow!: Observable<DimensionSettingsState>;

  /** Static stores, not expected to change during component lifetime */
  /**
   * Column source
   */
  @Prop() colData!: Observable<DSourceState<ColumnRegular, DimensionCols>>;
  /**
   * Data rows source
   */
  @Prop() dataStore!: Observable<DSourceState<DataType, DimensionRows>>;
  /**
   * Row data type
   */
  @Prop({ reflect: true }) type!: DimensionRows;

  /**
   * Column data type
   */
  @Prop({ reflect: true }) colType!: DimensionCols | 'rowHeaders';

  /**
   * Prevent rendering until job is done.
   * Can be used for initial rendering performance improvement.
   * When several plugins require initial rendering this will prevent double initial rendering.
   */
  @Prop() jobsBeforeRender: (Promise<any> | (() => Promise<any>))[] = [];
  // #endregion

  /**
   * Before each row render
   */
  @Event() beforerowrender: EventEmitter<BeforeRowRenderEvent>;

  /**
   * When data render finished for the designated type
   */
  @Event() afterrender: EventEmitter<{ type: DimensionRows }>;
  /**
   * Before each cell render function. Allows to override cell properties
   */
  @Event({ eventName: 'beforecellrender' })
  beforeCellRender: EventEmitter<BeforeCellRenderEvent<CellTemplateProp>>;

  /**
   * Before data render
   */
  @Event({ eventName: 'beforedatarender' })
  beforeDataRender: EventEmitter<AllDimensionType>;
  /**
   * Event emitted on cell drag start
   */
  @Event({ eventName: 'dragstartcell' })
  dragStartCell: EventEmitter<DragStartEvent>;

  /**
   * Pointed cell update.
   */
  @Method() async updateCell(e: {
    row: number; // virtual
    col: number; // virtual
  }) {
    this.invalidateRowReuse();
    // Stencil tweak to update cell content
    const cells = this.renderedRows.get(e.row)?.$children$;
    const indexedCell = cells?.[e.col];
    const cell =
      indexedCell?.$attrs$?.[DATA_COL] === e.col
        ? indexedCell
        : cells?.find((child) => child.$attrs$?.[DATA_COL] === e.col);
    const redraw = (cell as CellVNode | undefined)?.[CELL_REDRAW];
    if (cell && redraw) {
      const children = await convertVNodeToHTML(this.element, redraw);
      cell.$elm$.innerHTML = children.html;
      // Replacing innerHTML detaches the old VNode children. Stencil compares
      // keys with ===, so NaN forces a rebuild even for user-supplied keys.
      cell.$key$ = Number.NaN;
      this.previousViewport = undefined;
    }
  }

  @Element() element!: Element;
  @State() providers: Providers;
  private grid?: HTMLRevoGridElement;
  private renderJobs: Promise<unknown>[] = [];
  private columnService: ColumnService;
  private rowHighlightPlugin: RowHighlightPlugin;
  /**
   * Rendered rows - virtual index vs vnode
   */
  private renderedRows = new Map<number, VNode>();
  private readonly rowsWithCustomLayout = new WeakSet<VNode>();
  private previousViewport?: {
    rows: VirtualPositionItem[];
    start: number;
    inputs: unknown[];
  };
  private unsubscribeStores?: () => void;

  private invalidateRowReuse() {
    redrawTokens.set(this.grid ?? this.dataStore, Symbol());
  }

  @Watch('dataStore')
  @Watch('colData')
  @Watch('dimensionRow')
  @Watch('viewportCol')
  onStoreChange() {
    this.columnService?.destroy();
    this.columnService = new ColumnService(this.dataStore, this.colData);
    // make sure we have correct data, before render
    this.providers = {
      type: this.type,
      colType: this.colType,
      readonly: this.readonly,
      data: this.dataStore,
      columns: this.colData,
      viewport: this.viewportCol,
      dimension: this.dimensionRow,
      selection: this.rowSelectionStore,
    };

    this.unsubscribeStores?.();
    // Templates can read metadata such as column groups. Even a same-reference
    // forceUpdate can change the output of a template in another pane.
    const onDataChange = () => this.invalidateRowReuse();
    const stopRows = this.dataStore.on('set', onDataChange);
    const stopColumns = this.colData.on('set', onDataChange);
    // Templates can read offscreen sizes even when visible slots stay intact.
    const stopDimensions = this.dimensionRow.on('set', onDataChange);
    // A resize can change clientSize without replacing the column window.
    const stopViewport = this.viewportCol.on('set', () => {
      this.previousViewport = undefined;
    });
    const stopRange = this.rowSelectionStore.onChange(
      'range',
      (e: RangeArea) => {
        this.previousViewport = undefined;
        this.rowHighlightPlugin.selectionChange(e, this.renderedRows);
      },
    );
    this.unsubscribeStores = () => {
      stopRows();
      stopColumns();
      stopDimensions();
      stopViewport();
      stopRange();
    };
  }

  connectedCallback() {
    this.grid = this.element.closest('revo-grid') ?? undefined;
    this.rowHighlightPlugin = new RowHighlightPlugin();
    this.onStoreChange();
  }

  disconnectedCallback() {
    this.grid = undefined;
    this.columnService?.destroy();
    this.unsubscribeStores?.();
    this.unsubscribeStores = undefined;
  }

  async componentWillRender() {
    this.beforeDataRender.emit({
      rowType: this.type,
      colType: this.colType as DimensionCols,
    });
    this.renderJobs = this.jobsBeforeRender.map((job) =>
      typeof job === 'function' ? job() : job,
    );
    return Promise.all(this.renderJobs);
  }

  componentDidRender() {
    this.afterrender.emit({ type: this.type });
  }

  render() {
    const previousRows = this.renderedRows;
    const previous = this.previousViewport;
    this.previousViewport = undefined;
    this.renderedRows = new Map();
    const columnsData = this.columnService.columns;
    if (!columnsData.length) {
      return;
    }
    const rows = this.viewportRow.get('items');
    if (!rows.length) {
      return;
    }
    const cols = this.viewportCol.get('items');
    if (!cols.length) {
      return;
    }
    const rowsEls: VNode[] = [];
    const depth = this.dataStore.get('groupingDepth');
    const groupingCustomRenderer = this.dataStore.get('groupingCustomRenderer');
    const groupingCellRenderer = this.dataStore.get('groupingCellRenderer');
    const groupDepth = this.columnService.hasGrouping ? depth : 0;
    const rowRenderOffset = this.viewportRow.get('renderOffset') || 0;
    const colRenderOffset = this.viewportCol.get('renderOffset') || 0;
    // A vertical rotation replaces only the recycled slots. A refresh with
    // the same viewport must still run every template and render hook.
    const start = this.viewportRow.get('start');
    const inputs = [
      cols,
      rowRenderOffset,
      colRenderOffset,
      redrawTokens.get(this.grid ?? this.dataStore),
      this.dataStore.get('source'),
      this.dataStore.get('items'),
      this.colData.get('source'),
      this.colData.get('items'),
      this.providers,
      this.additionalData,
      this.rowClass,
      this.readonly,
      this.range,
      this.type,
      this.colType,
      this.dimensionRow,
      this.rowSelectionStore,
      ...this.jobsBeforeRender,
    ];
    // One-shot promises have settled by render. Recurring callbacks and jobs
    // added while waiting must still take the full render path.
    const reusable =
      !depth &&
      this.jobsBeforeRender.every((job, i) => job === this.renderJobs[i]);
    const retained =
      reusable &&
      previous &&
      previous.start !== start &&
      previous.inputs.length === inputs.length &&
      previous.inputs.every((value, i) => value === inputs[i])
        ? previous.rows
        : undefined;
    if (reusable) {
      this.previousViewport = { rows, start, inputs };
    }
    for (const [slot, rgRow] of rows.entries()) {
      if (retained?.[slot] === rgRow) {
        const row = previousRows.get(rgRow.itemIndex);
        // A spanning cell can move between hidden and visible when its row
        // becomes or stops being the first rendered row.
        const atBoundary = slot === start || slot === previous?.start;
        if (row && !(atBoundary && this.rowsWithCustomLayout.has(row))) {
          rowsEls.push(row);
          this.renderedRows.set(rgRow.itemIndex, row);
          continue;
        }
      }
      const dataItem = getSourceItem(this.dataStore, rgRow.itemIndex);

      // #region Grouping
      if (isGrouping(dataItem)) {
        const gmodel: RowGroupingProps = {
          ...rgRow,
          start: rgRow.start - rowRenderOffset,
          index: rgRow.itemIndex,
          model: dataItem,
          groupingCustomRenderer,
          groupingCellRenderer,
          additionalData: this.additionalData,
          // Only show expand button if grouping is enabled and not in row headers
          hasExpand:
            this.columnService.hasGrouping && this.colType !== 'rowHeaders',
          columnItems: cols,
          providers: this.providers,
        };
        const row = <GroupingRowRenderer {...gmodel} />;
        this.triggerBeforeRowRender(row, rgRow, dataItem);
        rowsEls.push(row);
        this.renderedRows.set(rgRow.itemIndex, row);
        continue;
      }
      // #endregion
      const cells: (VNode | string | void)[] = [];

      let customLayout = false;
      // #region Cells
      for (let rgCol of cols) {
        const smodel: CellTemplateProp = {
          ...this.columnService.rowDataModel(rgRow.itemIndex, rgCol.itemIndex),
          providers: this.providers,
        };

        // call before cell render
        const cellEvent = this.triggerBeforeCellRender(smodel, rgRow, rgCol);

        // if event was prevented
        if (cellEvent.defaultPrevented) {
          customLayout = true;
          continue;
        }

        const {
          detail: { column: columnProps, row: rowProps, model: schemaModel },
        } = cellEvent;

        customLayout ||= rowProps !== rgRow;
        const defaultProps: CellProps = {
          [DATA_COL]: columnProps.itemIndex,
          [DATA_ROW]: rowProps.itemIndex,
          style: {
            width: `${columnProps.size}px`,
            transform: `translateX(${columnProps.start - colRenderOffset}px)`,
            height: rowProps.size ? `${rowProps.size}px` : undefined,
          },
        };
        /**
         * For grouping, can be removed in the future and replaced with event
         */
        if (groupDepth && !columnProps.itemIndex && defaultProps.style) {
          defaultProps.style.paddingLeft = `${PADDING_DEPTH * groupDepth}px`;
        }

        const props = this.columnService.mergeProperties(
          rowProps.itemIndex,
          columnProps.itemIndex,
          defaultProps,
          schemaModel,
        );

        // Never use webcomponent for cell render
        // It's very slow because of webcomponent initialization takes time
        const cellNode = (
          <CellRenderer
            renderProps={{
              schemaModel,
              additionalData: this.additionalData,
              dragStartCell: this.dragStartCell,
            }}
            cellProps={props}
          />
        );
        cells.push(cellNode);
      }
      // #endregion

      // #region Rows
      let rowClass = this.rowClass
        ? this.columnService.getRowClass(rgRow.itemIndex, this.rowClass)
        : '';
      if (this.rowHighlightPlugin.isRowFocused(rgRow.itemIndex)) {
        rowClass += ` ${ROW_FOCUSED_CLASS}`;
      }
      const row: VNode = (
        <RowRenderer
          index={rgRow.itemIndex}
          rowClass={rowClass}
          size={rgRow.size}
          start={rgRow.start - rowRenderOffset}
          groupingLevel={groupDepth || undefined}
        >
          {cells}
        </RowRenderer>
      );
      if (customLayout) {
        this.rowsWithCustomLayout.add(row);
      }
      this.triggerBeforeRowRender(row, rgRow, dataItem);
      rowsEls.push(row);
      this.renderedRows.set(rgRow.itemIndex, row);
      // #endregion
    }
    return (
      <Host>
        <slot />
        {rowsEls}
      </Host>
    );
  }

  private triggerBeforeRowRender(
    node: VNode,
    item: VirtualPositionItem,
    model: DataType,
  ) {
    this.beforerowrender.emit({
      node,
      item,
      model,
      colType: this.colType,
      rowType: this.type,
    });
  }

  triggerBeforeCellRender(
    model: CellTemplateProp,
    row: VirtualPositionItem,
    column: VirtualPositionItem,
  ) {
    const detail: BeforeCellRenderEvent<CellTemplateProp> = {
      column,
      row,
      model,
      rowType: model.type,
      colType: model.colType,
    };
    return this.beforeCellRender.emit(detail);
  }
}
