import {
  type VNode,
  Component,
  Host,
  Watch,
  Element,
  Event,
  Prop,
  EventEmitter,
  forceUpdate,
  h,
  Method,
  State,
} from '@stencil/core';

import ColumnService from './column.service';
import { DATA_COL, DATA_ROW, ROW_FOCUSED_CLASS } from '../../utils/consts';

import { type DSourceState, getSourceItem } from '@store';
import type { ChangedCells, RowDataStore } from '../../store/dataSource/row.data.store';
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
  /** @internal Row store that publishes sparse cell changes. */
  @Prop() rowStore?: RowDataStore;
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
    }
  }

  @Element() element!: Element;
  @State() providers: Providers;
  private columnService: ColumnService;
  private rowHighlightPlugin: RowHighlightPlugin;
  /**
   * Rendered rows - virtual index vs vnode
   */
  private renderedRows = new Map<number, VNode>();
  private rangeUnsubscribe: (() => void) | undefined;
  private cellUpdatesUnsubscribe?: () => void;
  private pendingCellUpdates: (() => void)[] = [];
  private runningRenderJobs = false;

  @Watch('rowStore') onRowStoreChange() {
    this.cellUpdatesUnsubscribe?.();
    this.cellUpdatesUnsubscribe = this.rowStore?.onCellUpdates(changes => this.renderChangedViewport(changes));
  }

  private renderChangedViewport(changes: ChangedCells): Promise<void> | void {
    // Updates from a pre-render job are already included in the upcoming render.
    if (this.runningRenderJobs || !this.renderedRows.size || !this.element.isConnected) return;

    const visibleProps = this.viewportCol.get('items').map(({ itemIndex }) =>
      getSourceItem(this.colData, itemIndex)?.prop,
    );
    for (const { itemIndex } of this.viewportRow.get('items')) {
      const props = changes.get(itemIndex);
      if (props && visibleProps.some(prop => prop !== undefined && props.has(String(prop)))) {
        return new Promise(resolve => {
          this.pendingCellUpdates.push(resolve);
          forceUpdate(this);
        });
      }
    }
  }

  private completeCellUpdates() {
    for (const complete of this.pendingCellUpdates.splice(0)) complete();
  }

  @Watch('dataStore') onDataStoreChange() {
    this.onStoreChange();
  }
  @Watch('colData') onColDataChange() {
    this.onStoreChange();
  }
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

    this.rangeUnsubscribe?.();
    this.rangeUnsubscribe = this.rowSelectionStore.onChange(
      'range',
      (e: RangeArea) =>
        this.rowHighlightPlugin.selectionChange(e, this.renderedRows),
    );
  }

  connectedCallback() {
    this.rowHighlightPlugin = new RowHighlightPlugin();
    this.onStoreChange();
    this.onRowStoreChange();
  }

  disconnectedCallback() {
    this.columnService?.destroy();
    this.rangeUnsubscribe?.();
    this.cellUpdatesUnsubscribe?.();
    this.completeCellUpdates();
  }

  async componentWillRender() {
    this.runningRenderJobs = this.jobsBeforeRender.length > 0;
    this.beforeDataRender.emit({
      rowType: this.type,
      colType: this.colType as DimensionCols,
    });
    return Promise.all(
      this.jobsBeforeRender.map((p) => (typeof p === 'function' ? p() : p)),
    );
  }

  componentDidRender() {
    this.completeCellUpdates();
    this.afterrender.emit({ type: this.type });
  }

  render() {
    this.runningRenderJobs = false;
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
    for (let rgRow of rows) {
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
          continue;
        }

        const {
          detail: { column: columnProps, row: rowProps, model: schemaModel },
        } = cellEvent;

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
