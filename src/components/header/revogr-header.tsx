import {
  Component,
  Element,
  Event,
  EventEmitter,
  h,
  Prop,
  type VNode,
} from '@stencil/core';

import { getItemByIndex, Groups } from '@store';
import { HEADER_ACTUAL_ROW_CLASS, HEADER_ROW_CLASS } from '../../utils/consts';
import type { HeaderRowIndices } from '../../plugins/wcag/header-row-indices';
import HeaderRenderer, { HeaderRenderProps } from './header-renderer';
import { ResizeProps } from './resizable.directive';
import type {
  ColumnRegular,
  DimensionSettingsState,
  InitialHeaderClick,
  ViewportState,
  ViewSettingSizeProp,
  DimensionCols,
  SelectionStoreState,
  RangeArea,
  VirtualPositionItem,
  ProvidersColumns,
} from '@type';
import type { Observable } from '../../utils';
import GroupHeaderRenderer, {
  HeaderGroupRendererProps,
} from './header-group-renderer';

@Component({
  tag: 'revogr-header',
  styleUrl: 'revogr-header-style.scss',
})
export class RevogrHeaderComponent {
  // #region Properties
  /**
   * Stores
   */
  /** Viewport X */
  @Prop() viewportCol: Observable<ViewportState>;
  /** Dimension settings X */
  @Prop() dimensionCol: Observable<DimensionSettingsState>;
  /** Selection, range, focus */
  @Prop() selectionStore: Observable<SelectionStoreState>;

  /**
   * Column groups
   */
  @Prop() groups: Groups;
  /**
   * Grouping depth, how many levels of grouping
   */
  @Prop() groupingDepth = 0;

  /** Enable accessible header semantics. */
  @Prop() accessible = false;

  /** Keep header row heights while rendering waits for grid jobs. */
  @Prop() layoutOnly = false;

  /** Logical ARIA row indices shared by the column panes. */
  @Prop() headerRowIndices?: HeaderRowIndices;

  /**
   * Readonly mode
   */
  @Prop() readonly: boolean;
  /**
   * If columns can be resized
   */
  @Prop() canResize: boolean;
  /**
   * Defines resize position
   */
  @Prop() resizeHandler: ResizeProps['active'];

  /**
   * Columns - defines an array of grid columns.
   */
  @Prop() colData: ColumnRegular[];

  /**
   * Column filter
   */
  @Prop() columnFilter: boolean;

  /**
   * Column type
   */
  @Prop() type!: DimensionCols | 'rowHeaders';

  /**
   * Extra properties to pass into header renderer, such as vue or react components to handle parent
   */
  @Prop() additionalData: any = {};
  // #endregion

  // #region Events

  /**
   * On initial header click
   */
  @Event({
    eventName: 'beforeheaderclick',
  })
  initialHeaderClick: EventEmitter<InitialHeaderClick>;

  /**
   * On header resize
   */
  @Event({
    eventName: 'headerresize',
  })
  headerresize: EventEmitter<ViewSettingSizeProp>;

  /**
   * On before header resize
   */
  @Event({ eventName: 'beforeheaderresize', cancelable: true })
  beforeResize: EventEmitter<ColumnRegular[]>;

  /**
   * On header double click
   */
  @Event({
    eventName: 'headerdblclick',
  })
  headerdblClick: EventEmitter<InitialHeaderClick>;

  /**
   * Before each header cell render function. Allows to override cell properties
   */
  @Event({ eventName: 'beforeheaderrender' })
  beforeHeaderRender: EventEmitter<HeaderRenderProps>;

  /**
   * Before each group header cell render function. Allows to override group header cell properties
   */
  @Event({ eventName: 'beforegroupheaderrender' })
  beforeGroupHeaderRender: EventEmitter<HeaderGroupRendererProps>;

  /**
   * After all header cells rendered. Finalizes cell rendering.
   */
  @Event({ eventName: 'afterheaderrender' })
  afterHeaderRender: EventEmitter<ProvidersColumns>;

  // #endregion

  @Element() element!: HTMLElement;

  private onResize({ width }: { width?: number }, index: number) {
    const col = this.colData[index];
    const event = this.beforeResize.emit([
      {
        ...col,
        size: width || undefined,
      },
    ]);
    if (event.defaultPrevented) {
      return;
    }
    this.headerresize.emit({ [index]: width || 0 });
  }

  private onResizeGroup(
    changedX: number,
    startIndex: number,
    endIndex: number,
  ) {
    const sizes: ViewSettingSizeProp = {};
    const change = changedX / (endIndex - startIndex + 1);
    for (let i = startIndex; i <= endIndex; i++) {
      const item = getItemByIndex(this.dimensionCol.state, i);
      sizes[i] = item.end - item.start + change;
    }
    this.headerresize.emit(sizes);
  }

  componentDidRender() {
    if (!this.layoutOnly) this.afterHeaderRender.emit(this.providers);
  }

  render() {
    const cols = this.layoutOnly ? [] : this.viewportCol.get('items');
    const range = this.selectionStore?.get('range');

    const { cells } = this.renderHeaderColumns(cols, range);
    const groupRow = this.renderGroupingColumns();
    const exposeRow =
      this.accessible && this.type !== 'rowHeaders' && cells.length > 0;

    return [
      <div key="groups" class="group-rgRow">
        {groupRow}
      </div>,
      <div
        key="columns"
        class={`${HEADER_ROW_CLASS} ${HEADER_ACTUAL_ROW_CLASS}`}
        data-rg-header-row={exposeRow ? this.headerRowIndices?.leaf : undefined}
      >
        {cells}
      </div>,
    ];
  }

  private renderHeaderColumns(
    cols: VirtualPositionItem[],
    range: RangeArea | null,
  ) {
    const columnsToRender: HeaderRenderProps[] = [];
    const renderOffset = this.viewportCol.get('renderOffset') || 0;
    const providers = this.providers;
    for (let rgCol of cols) {
      const colData = this.colData[rgCol.itemIndex];
      const props: HeaderRenderProps = {
        range,
        column: rgCol,
        data: {
          ...colData,
          index: rgCol.itemIndex,
          providers: { ...providers },
        },
        canFilter: !!this.columnFilter,
        canResize: this.canResize,
        renderOffset,
        active: this.resizeHandler,
        additionalData: this.additionalData,
        onResize: (e) => this.onResize(e, rgCol.itemIndex),
        onDblClick: (e) => this.headerdblClick.emit(e),
        onClick: (e) => this.initialHeaderClick.emit(e),
      };
      const event = this.beforeHeaderRender.emit(props);
      if (!event.defaultPrevented) {
        columnsToRender.push(event.detail);
      }
    }
    const duplicateProps = this.getDuplicateHeaderProps(columnsToRender);
    const cells = columnsToRender.map((detail) =>
      h(HeaderRenderer, {
        key: this.getHeaderCellKey(
          detail.data,
          duplicateProps,
          detail.column.itemIndex,
        ),
        ...detail,
        accessible: this.accessible && this.type !== 'rowHeaders',
        providers,
      }),
    );
    return { cells };
  }

  private renderGroupingColumns(): VNode[] {
    const visibleGroupRange = this.getVisibleGroupRange();
    return Array.from({ length: this.groupingDepth }, (_, level) =>
      this.renderGroupRow(level, visibleGroupRange),
    );
  }

  private renderGroupRow(
    level: number,
    visibleGroupRange: { start: number; end: number } | undefined,
  ) {
    const groups = this.layoutOnly ? [] : this.groups[level];
    const groupCells = (groups || [])
      .map((group) => this.renderGroupColumn(group, level, visibleGroupRange))
      .filter((cell): cell is VNode => !!cell);
    const exposeRow = this.accessible && groupCells.length > 0;

    return (
      <div
        key={`group-row-${level}`}
        class={`${HEADER_ROW_CLASS} group`}
        data-rg-header-row={
          exposeRow ? this.headerRowIndices?.groups[level] : undefined
        }
      >
        {groupCells}
      </div>
    );
  }

  private renderGroupColumn(
    group: Groups[number][number],
    level: number,
    visibleGroupRange: { start: number; end: number } | undefined,
  ) {
    const groupRange = this.getGroupIndexRange(group);
    const groupBounds = this.getGroupBounds(groupRange);
    const props: HeaderGroupRendererProps = {
      level,
      providers: this.providers,
      start: groupBounds.start,
      end: groupBounds.end,
      group,
      renderOffset: this.viewportCol.get('renderOffset') || 0,
      active: this.resizeHandler,
      canResize: this.canResize,
      additionalData: this.additionalData,
      onResize: (e) =>
        groupRange
          ? this.onResizeGroup(
              e.changedX ?? 0,
              groupRange.startIndex,
              groupRange.endIndex,
            )
          : undefined,
    };
    const event = this.beforeGroupHeaderRender.emit(props);
    if (event.defaultPrevented) {
      return;
    }

    const renderRange = this.getGroupIndexRange(event.detail.group);
    if (
      !renderRange ||
      !visibleGroupRange ||
      !isGroupInVisibleRange(
        renderRange.startIndex,
        renderRange.endIndex,
        visibleGroupRange,
      )
    ) {
      return;
    }

    if (event.detail.onResize === props.onResize) {
      event.detail.onResize = (e) =>
        this.onResizeGroup(
          e.changedX ?? 0,
          renderRange.startIndex,
          renderRange.endIndex,
        );
    }

    const renderBounds = this.getGroupBounds(renderRange);
    if (event.detail.start === props.start) {
      event.detail.start = renderBounds.start;
    }
    if (event.detail.end === props.end) {
      event.detail.end = renderBounds.end;
    }

    return h(GroupHeaderRenderer, {
      key: this.getGroupHeaderCellKey(event.detail.group, level),
      ...event.detail,
      accessible: this.accessible,
    });
  }

  private getGroupIndexRange(group: Groups[number][number]) {
    const startIndex = group.indexes[0] ?? -1;
    if (startIndex < 0) {
      return;
    }
    const endIndex = group.indexes[group.indexes.length - 1];
    return {
      startIndex,
      endIndex,
    };
  }

  private getGroupBounds(
    range: { startIndex: number; endIndex: number } | undefined,
  ) {
    if (!range) {
      return { start: 0, end: 0 };
    }
    return {
      start: getItemByIndex(this.dimensionCol.state, range.startIndex).start,
      end: getItemByIndex(this.dimensionCol.state, range.endIndex).end,
    };
  }

  private getVisibleGroupRange() {
    const visibleColumns = this.viewportCol.get('items');
    if (!visibleColumns.length) {
      return;
    }
    return visibleColumns.reduce(
      (range, column) => ({
        start: Math.min(range.start, column.itemIndex),
        end: Math.max(range.end, column.itemIndex),
      }),
      {
        start: visibleColumns[0].itemIndex,
        end: visibleColumns[0].itemIndex,
      },
    );
  }

  private getHeaderCellKey(
    column: HeaderRenderProps['data'],
    duplicateProps: Set<string>,
    itemIndex: number,
  ) {
    if (column?.prop == null) {
      return `position:${itemIndex}`;
    }
    const propKey = String(column.prop);
    if (duplicateProps.has(propKey)) {
      return `duplicate:${itemIndex}:${propKey}`;
    }
    return `property:${propKey}`;
  }

  private getDuplicateHeaderProps(columns: HeaderRenderProps[]) {
    const seenProps = new Set<string>();
    const duplicateProps = new Set<string>();

    columns.forEach(({ data }) => {
      if (data?.prop != null) {
        const propKey = String(data.prop);
        if (seenProps.has(propKey)) {
          duplicateProps.add(propKey);
        } else {
          seenProps.add(propKey);
        }
      }
    });

    return duplicateProps;
  }

  private getGroupHeaderCellKey(group: Groups[number][number], level: number) {
    return `group-${level}-${group.name}-${group.indexes.join('-')}`;
  }

  get providers(): ProvidersColumns<DimensionCols | 'rowHeaders'> {
    return {
      type: this.type,
      readonly: this.readonly,
      data: this.colData,
      viewport: this.viewportCol,
      dimension: this.dimensionCol,
      selection: this.selectionStore,
    };
  }
}

function isGroupInVisibleRange(
  groupStartIndex: number,
  groupEndIndex: number,
  visibleRange: { start: number; end: number },
) {
  return (
    groupStartIndex <= visibleRange.end && groupEndIndex >= visibleRange.start
  );
}
