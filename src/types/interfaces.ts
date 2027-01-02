import type { VNode } from '@stencil/core';

import type {
  DimensionCols,
  DimensionRows,
  DimensionColPin,
  DimensionType,
  MultiDimensionType,
} from './dimension';

import type {
  Cell,
  EditorCtr,
  FocusedCells,
  OldNewRangeMapping,
  RangeArea,
  SelectionStoreState,
} from './selection';
import type { Observable } from '../utils';
import type { JSXBase } from '@stencil/core/internal';
import type { BlankSemantics } from '../plugins/filter/filter.types';

export type Nullable<T> = {
  [P in keyof T]: T[P] | null;
};

/**
 * Advanced column data schema model.
 * Used for transpassing data to cell renderer and editor.
 */
type ModelValueByProp<
  TModel extends DataType,
  TProp extends ColumnProp,
> = TProp extends keyof TModel ? TModel[TProp] : any;

export interface ColumnDataSchemaModel<
  TModel extends DataType = DataType,
  TColumn extends ColumnRegular = ColumnRegular,
  TProp extends ColumnProp = TColumn['prop'],
> {
  /**
   * Column prop used for mapping value to cell from data source model/row
   */
  prop: TProp;
  /**
   * Row data object
   */
  model: TModel;
  /**
   * Column data object
   */
  column: TColumn;
  /**
   * Virtual index of the row in the viewport
   */
  rowIndex: number;
  /**
   * Virtual index of the column in the viewport
   */
  colIndex: number;
  /**
   * Column type based on viewport
   */
  colType: DimensionCols;
  /**
   * Row type based on viewport
   */
  type: DimensionRows;
  /**
   * Row models based on viewport
   */
  data: TModel[];
  /**
   * Current cell data value
   * Mapped from model through column property like model['prop']
   */
  value?: ModelValueByProp<TModel, TProp>;
}
/**
 * Template property for each cell, extends the column data schema model.
 * Additionally, it provides access to the providers injected into the template.
 */
export interface CellTemplateProp<
  TModel extends DataType = DataType,
  TColumn extends ColumnRegular = ColumnRegular,
  TProp extends ColumnProp = TColumn['prop'],
> extends ColumnDataSchemaModel<TModel, TColumn, TProp> {
  /**
   * Providers injected into the template
   * Also to get grouping depth
   */
  providers: Providers;
}
/**
 * The ReadOnlyFormat type is a boolean value or a function that takes ColumnDataSchemaModel
 * as a parameter and returns a boolean value.
 *
 * If it is a boolean value, it represents whether the cell in question is read-only.
 * If it is a function, it returns whether the cell in question is read-only based on the provided
 * ColumnDataSchemaModel.
 */
export type ReadOnlyFormat<
  TModel extends DataType = DataType,
  TColumn extends ColumnRegular = ColumnRegular,
> = boolean | ((params: ColumnDataSchemaModel<TModel, TColumn>) => boolean);
export type RowDrag<
  TModel extends DataType = DataType,
  TColumn extends ColumnRegular = ColumnRegular,
> = boolean | ((params: ColumnDataSchemaModel<TModel, TColumn>) => boolean);
/**
 * `ColumnGrouping` type is used to define a grouping in a column.
 */
export interface ColumnGrouping<T = any> {
  /**
   * An array of objects that represent the children of the grouping.
   */
  children: (ColumnGrouping<T> | ColumnRegular)[];
  /**
   * A `DataFormat` object that represents the name of the grouping.
   */
  name: DataFormat<T>;
}
/**
 * Configuration for header inner template properties
 */
export interface ColumnProperties {
  /**
   * Header inner template
   * Function/component to render custom header content
   */
  columnTemplate?: ColumnTemplateFunc;
  /**
   * Header Cell properties
   * Custom function/component to render header properties
   */
  columnProperties?: ColPropertiesFunc;
}
/**
 * Type that represents a collection of column types.
 * The keys are the names of the column types and the values are the corresponding column type objects.
 */
export type ColumnTypes = {
  /**
   * The name of the column type.
   */
  [name: string]: ColumnType;
};

/**
 * Interface for custom cell renderer.
 */
export interface CellTemplate<TModel extends DataType = DataType> {
  // TODO: Add Promise support for template and all custom function so user will be able to use async render on the light speed
  (
    createElement: HyperFunc<VNode>,
    props: CellTemplateProp<TModel>,
    additionalData?: any,
  ): any;
}
/**
 * Interface for regular column definition.
 * Regular column can be any column that is not a grouping column.
 */
export interface ColumnType<
  TModel extends DataType = DataType,
> extends ColumnProperties {
  /**
   * Represents whether the column or cell is read-only.
   * Can be a boolean or a function that returns a boolean.
   * The function receives column data as a parameter.
   */
  readonly?: ReadOnlyFormat<TModel>;
  /**
   * Represents the default column size.
   */
  size?: number;
  /**
   * Represents the minimal column size.
   * This property cannot be less than cell padding
   * in order to keep performance on top and minimize DOM elements number.
   */
  minSize?: number;
  /**
   * Represents the maximum column size.
   */
  maxSize?: number;
  /**
   * Represents a custom editor defined in editors property.
   * Can be a string or an editor constructor function.
   */
  editor?: string | EditorCtr;
  /**
   * Represents cell properties for custom styling, classes, and events.
   */
  cellProperties?: PropertiesFunc<TModel>;
  /**
   * Represents the cell template for custom rendering.
   */
  cellTemplate?: CellTemplate<TModel>;
  /**
   * Represents the cell compare function for custom sorting.
   */
  cellCompare?: CellCompareFunc<TModel>;

  /**
   * Represents the cell value parse function for custom parsing.
   * Currently only used for filtering.
   */
  cellParser?: (
    model: TModel,
    column: ColumnRegular<ColumnProp, TModel>,
  ) => any;
}
export type Order = 'asc' | 'desc' | undefined;

/**
 * Structured filter configuration for an individual column.
 */
export interface ColumnFilterOption {
  /** Filter family, or ordered filter families, available to the column. */
  type: string | string[];
  /**
   * Preferred operator shown when the column has no filter conditions, or false
   * to disable the draft.
   */
  default?: string | false;
}

/**
 * Interface for regular column definition.
 * Regular column can be any column that is not a grouping column.
 *
 */
/**
 * ColumnRegular interface represents regular column definition.
 * Regular column can be any column that is not a grouping column.
 */
export interface ColumnRegular<
  P extends ColumnProp = ColumnProp,
  TModel extends DataType = DataType,
> extends ColumnType<TModel> {
  /**
   * Column prop used for mapping value to cell from data source model/row, used for indexing.
   */
  prop: P;
  /**
   * Column pin 'colPinStart'|'colPinEnd'.
   */
  pin?: DimensionColPin;
  /**
   * Column header text.
   */
  name?: any;
  /**
   * Column size would be changed based on space left.
   */
  autoSize?: boolean;
  /**
   * Filter. Require filter plugin to be installed and activated through grid config filter.
   */
  filter?: boolean | string | string[] | ColumnFilterOption;
  /** Partial column override for the grid-level blank filtering policy. */
  blankSemantics?: BlankSemantics;
  /**
   * Is column can be sorted, check cellCompare function for custom sorting.
   */
  sortable?: boolean;
  /**
   * Sort order.
   */
  order?: Order;
  /**
   * Is cell in column or individual can be dragged.
   */
  rowDrag?: RowDrag<TModel>;
  /**
   * Represents type defined in columnTypes property through grid config.
   */
  columnType?: string;
  /**
   * Function called before column applied to the store.
   */
  beforeSetup?(rgCol: ColumnRegular<P, TModel>): void;
  /**
   * Additional properties can be added to the column definition.
   */
  [key: string]: any;
}

export type ColumnData = (ColumnGrouping | ColumnRegular)[];
/**
 * Column template property.
 * Contains extended properties for column.
 */
export interface ColumnTemplateProp<
  P extends ColumnProp = ColumnProp,
> extends ColumnRegular<P> {
  /**
   * Providers injected into the template.
   */
  providers: ProvidersColumns;
  /**
   * Index of the column, used for mapping value to cell from data source model/row.
   */
  index: number;
}

export type ColumnPropProp = ColumnGrouping | ColumnTemplateProp;
// Column prop used for mapping value to cell from data source model/row, used for indexing.
export type ColumnProp = string | number;

export type DataFormat<T = any> = T;

/**
 * Additional properties applied to the cell.
 * Contains properties for custom cell rendering.
 */
export type CellProps = JSXBase.HTMLAttributes<HTMLDivElement> & {
  className?: JSXBase.HTMLAttributes<HTMLDivElement>['class'];
  // Additional properties for custom cell rendering
  [attr: string]: string | number | object | boolean | undefined;
};

/**
 * Providers for columns which are going to be injected into each header renderer
 */
export interface ProvidersColumns<
  T = DimensionCols | 'rowHeaders',
> extends Omit<Providers<T>, 'data' | 'columns' | 'colType'> {
  /**
   * Column data source store
   */
  data: ColumnRegular[];
}

/**
 * Providers for grid which are going to be injected into each cell template
 */
export interface Providers<T = DimensionRows> {
  /**
   * Dimension type (e.g. row or column)
   */
  type: T;
  /**
   * Dimension type (e.g. row or column)
   */
  colType: DimensionCols | 'rowHeaders';
  /**
   * Flag indicating if grid is in readonly mode
   */
  readonly: boolean;
  /**
   * Data source store
   */
  data: Observable<DataSourceState<any, any>>;
  /**
   * Column data source store
   */
  columns: Observable<DataSourceState<ColumnRegular, DimensionCols>>;
  /**
   * Viewport store
   */
  viewport: Observable<ViewportState>;
  /**
   * Dimension store
   */
  dimension: Observable<DimensionSettingsState>;
  /**
   * Selection store
   */
  selection: Observable<SelectionStoreState>;
}
/**
 * `HyperFunc` is a function that takes an HTML tag or component, and returns a
 * JSX element. This function is used to create JSX elements in a context where
 * JSX is not valid.
 */
export interface HyperFunc<T> {
  // (tag: any): T;
  (tag: any): T;
}

/**
 * `HyperFunc` is a function that takes an HTML tag or component, and returns a
 * JSX element. This function is used to create JSX elements in a context where
 * JSX is not valid.
 */
export type VNodeResponse =
  | (VNode | string | number)
  | (VNode | string | number)[]
  | null
  | undefined;

/**
 * `HyperFunc` is a function that takes an HTML tag or component, and returns a
 * JSX element. This function is used to create JSX elements in a context where
 * JSX is not valid.
 */
export interface HyperFunc<T> {
  (tag: any, data: any): T;
}
/**
 * `HyperFunc` is a function that takes an HTML tag or component, and returns a
 * JSX element. This function is used to create JSX elements in a context where
 * JSX is not valid.
 */
export interface HyperFunc<T> {
  (tag: any, text: string): T;
}

/**
 * `HyperFunc` is a function that takes an HTML tag or component, and returns a
 * JSX element. This function is used to create JSX elements in a context where
 * JSX is not valid.
 */
export interface HyperFunc<T> {
  (sel: any, children: Array<T | undefined | null>): T;
}

/**
 * `HyperFunc` is a function that takes an HTML tag or component, and returns a
 * JSX element. This function is used to create JSX elements in a context where
 * JSX is not valid.
 */
export interface HyperFunc<T> {
  (sel: any, data: any, text: string): T;
}

/**
 * `HyperFunc` is a function that takes an HTML tag or component, and returns a
 * JSX element. This function is used to create JSX elements in a context where
 * JSX is not valid.
 */
export interface HyperFunc<T> {
  (sel: any, data: any, children: Array<T | undefined | null>): T;
}

/**
 * `HyperFunc` is a function that takes an HTML tag or component, and returns a
 * JSX element. This function is used to create JSX elements in a context where
 * JSX is not valid.
 */
export interface HyperFunc<T> {
  (sel: any, data: any, children: T): T;
}

/**
 * `ExtraNodeFuncConfig` is a configuration object for `External nodes rendered in grid in HTMLRevogrExtraElement`.
 */
export interface ExtraNodeFuncConfig {
  refresh: () => void;
}

/**
 * `FocusTemplateFunc` is a function that takes an HTML tag or component, and
 * returns a JSX element. This function is used to create JSX elements in a
 * context where JSX is not valid.
 */
export type FocusTemplateFunc = (
  createElement: HyperFunc<VNode>,
  detail: FocusRenderEvent,
) => any;

/**
 * `CellCompareFunc` is a function that takes the column property to compare,
 * the data of the first cell, and the data of the second cell. It returns a
 * number indicating the relative order of the two cells.
 */
export type CellCompareFunc<TModel extends DataType = DataType> = (
  // The column property to compare.
  prop: ColumnProp,
  // The data of the first cell.
  a: TModel,
  // The data of the second cell.
  b: TModel,
) => number;
export type ColumnTemplateFunc = (
  createElement: HyperFunc<VNode>,
  props: ColumnTemplateProp,
  additionalData?: any,
) => any;
export type PropertiesFunc<TModel extends DataType = DataType> = (
  props: CellTemplateProp<TModel>,
) => CellProps | void | undefined;
export type ColPropertiesFunc = (
  props: ColumnPropProp,
) => CellProps | void | undefined;
/**
 * Represents a generic row data object used internally by the grid.
 *
 * @typeParam D - Value type for all properties (defaults to `any`).
 * @typeParam K - Column property keys (defaults to `ColumnProp`).
 *
 * For type-safe usage, define your own row interface and pass it
 * directly as the data source. Use `ColumnRegular` generics to
 * bind column definitions to your row type:
 * ```ts
 * type MyRow = { id: number; name: string };
 * const source: MyRow[] = [{ id: 1, name: 'Alice' }];
 * const columns: ColumnRegular<keyof MyRow, MyRow>[] = [
 *   { prop: 'id', name: 'ID' },
 *   { prop: 'name', name: 'Name' },
 * ];
 * ```
 */
export type DataType<D = any, K extends ColumnProp = ColumnProp> = {
  [T in K]: DataFormat<D>;
};

export type DataLookup<T = any, K extends ColumnProp = ColumnProp> = {
  [rowIndex: number]: DataType<T, K>;
};
/**
 * `RowDefinition` is a type that represents a row definition in the
 * viewport.
 */
export type RowDefinition = {
  /**
   * The type of the row.
   */
  type: DimensionRows;
  /**
   * The size of the row.
   */
  size: number;
  /**
   * The index of the row.
   */
  index: number;
};
export interface RowHeaders extends ColumnRegular {}
/**
 * `ViewPortResizeEvent` is an object that contains information about a resize
 * event in the viewport.
 */
export type ViewPortResizeEvent = {
  /* The dimension of the viewport being resized. */
  dimension: DimensionType;
  /* The new size of the viewport. */
  size: number;
  /* Indicates whether the resize event is for a row header. */
  rowHeader?: boolean;
};

/**
 * `ViewPortScrollEvent` is an object that contains information about a scroll
 * event in the viewport.
 */
export type ViewPortScrollEvent<D = DimensionType> = {
  /**
   * The dimension of the viewport being scrolled.
   */
  dimension: D;
  /**
   * The coordinate of the scroll event.
   */
  coordinate: number;
  /**
   * The change in coordinate between scroll events.
   */
  delta?: number;
  /**
   * Indicates whether the scroll event occurred outside the viewport.
   */
  outside?: boolean;
};

/**
 * `InitialHeaderClick` represents the information needed to handle a click
 * event on the initial column header.
 */
export type InitialHeaderClick = {
  /**
   * The index of the column header that was clicked.
   */
  index: number;
  /**
   * The original mouse event that triggered the click.
   */
  originalEvent: MouseEvent;
  /**
   * The clicked column, if the header render hook provided column data.
   */
  column: ColumnRegular | null | undefined;
  providers: ProvidersColumns;
};

/**
 * `Range` is an object that represents a range of values.
 */
export type Range = {
  /**
   * The start of the range.
   */
  start: number;
  /**
   * The end of the range.
   */
  end: number;
};

/**
 * `ViewportStateItems` is an object that represents the items in a viewport
 * along with their corresponding range.
 */
export type ViewportStateItems = {
  /**
   * The items in the viewport.
   */
  items: VirtualPositionItem[];
} & Range;

/**
 * `ViewportState` is an object that represents the state of a viewport.
 */
export interface ViewportState extends ViewportStateItems {
  /**
   * The number of real items in the viewport.
   */
  realCount: number;
  /**
   * The virtual size of the viewport.
   */
  virtualSize: number;

  /**
   * The client size of the viewport.
   * Usually it's same as virtual size.
   * Until virtualization is not disabled.
   */
  clientSize: number;

  /**
   * Difference between logical coordinate and browser-safe rendered coordinate.
   * Internal scroll virtualization offset used when content exceeds browser
   * native scroll size limits.
   */
  renderOffset?: number;
}

/**
 * `ViewSettingSizeProp` is a record that maps column or row indexes to their
 * corresponding sizes.
 */
export type ViewSettingSizeProp = Record<string, number>;

/**
 * `VirtualPositionItem` is an object that represents a virtual position item
 * in the viewport.
 */
export interface VirtualPositionItem extends PositionItem {
  /**
   * The size of the virtual position item.
   */
  size: number;
}
export type DataSourceState<
  T extends DataType | ColumnRegular,
  ST extends DimensionRows | DimensionCols,
> = {
  /**
   * List of indices for visible items in the grid
   */
  items: number[];
  /**
   * List of indices for visible items in the grid, even if they are trimmed
   * Update this collection if you want to change items order
   */
  proxyItems: number[];
  /**
   * Actual data array
   */
  source: T[];
  /**
   * Grouping information
   */
  groupingDepth: number;
  groups: Record<any, any>;
  /**
   * Dimension type, can be rows or columns depending on context
   */
  type: ST;
  /**
   * Info for trimming or filtering the data, to hide entities from visible data source
   */
  trimmed: Record<any, any>;
};
export interface PositionItem {
  itemIndex: number;
  start: number;
  end: number;
}
/**
 * Object containing information about calculated dimensions.
 * Used for both columns and rows.
 */
export interface DimensionCalc {
  /**
   * Array of indexes of visible items.
   */
  indexes: number[];

  /**
   * Count of visible items.
   */
  count: number;

  /**
   * Array of indexes of visible items.
   * Used for mapping items to their position in DOM.
   */
  positionIndexes: number[];

  /**
   * Mapping of position to item.
   * Used for mapping position in DOM to item.
   */
  positionIndexToItem: {
    /**
     * Position in DOM.
     */
    [position: number]: PositionItem;
  };

  /**
   * Mapping of index to item.
   * Used for mapping index in data source to item.
   */
  indexToItem: {
    /**
     * Index in data source.
     */
    [index: number]: PositionItem;
  };

  /**
   * Object containing information about trimmed data.
   * Used for hiding entities from visible data source.
   */
  trimmed: { [index: number]: number } | null;

  /**
   * Object containing size for each visible item.
   * provider stores only changed sizes, not all of them
   * same as indexes but for sizes and positions
   * virtual item index to size
   */
  sizes: ViewSettingSizeProp;
}
/**
 * Represents the settings state of a dimension.
 * It extends the calculation properties of a dimension.
 * It also includes the real size and origin item size of the dimension.
 */
export interface DimensionSettingsState extends DimensionCalc {
  /**
   * Represents the real size of the dimension.
   */
  realSize: number;

  /**
   * Represents the origin item size of the dimension.
   */
  originItemSize: number;

  /**
   * Internal render offset applied when logical scroll space is compressed into
   * a browser-safe physical scroll range.
   */
  renderOffset?: number;
}

/**
 * Represents the mapping of dimension types to their corresponding observable stores.
 */
export type DimensionStores = {
  [T in MultiDimensionType]: Observable<DimensionSettingsState>;
};

/**
 * Represents the mapping of dimension types to their corresponding observable stores for the viewport.
 */
export type ViewportStores = {
  [T in MultiDimensionType]: Observable<ViewportState>;
};

/**
 * Represents the event object that is emitted when the drag operation starts.
 */
export interface DragStartEvent<
  TModel extends DataType = DataType,
  TColumn extends ColumnRegular = ColumnRegular,
> {
  /**
   * Represents the original mouse event that triggered the drag operation.
   */
  originalEvent: MouseEvent;

  /**
   * Represents the model of the column being dragged.
   */
  model: ColumnDataSchemaModel<TModel, TColumn>;
}

/**
 * Represents the event object that is emitted before cell rendering.
 * It includes information about the dimension type, column, row, and model.
 */
export interface BeforeCellRenderEvent<T = any> extends AllDimensionType {
  /**
   * Represents the column being rendered.
   */
  column: VirtualPositionItem;

  /**
   * Represents the row being rendered.
   */
  row: VirtualPositionItem;

  /**
   * Represents the model being rendered.
   */
  model: T;
}

/**
 * Represents the event object that is emitted before row rendering.
 * It includes information about the dimension type, data item, item, and node.
 */
export interface BeforeRowRenderEvent<T = any> extends Pick<
  AllDimensionType,
  'rowType'
> {
  /** Column viewport rendering the row, including the row-header viewport. */
  colType: DimensionCols | 'rowHeaders';
  /**
   * Represents the data item being rendered.
   */
  model: T;

  /**
   * Represents the item being rendered.
   */
  item: VirtualPositionItem;

  /**
   * Represents the node being rendered.
   */
  node: VNode;
}

/**
 * Represents the event object that is emitted after rendering.
 * It includes information about the dimension type.
 */
export type AfterRendererEvent = {
  /**
   * Represents the type of dimension being rendered.
   */
  type: DimensionType;
};

/**
 * Represents the mapping of dimension types to their corresponding dimension types.
 */
export interface AllDimensionType {
  /**
   * Represents the dimension type for rows.
   */
  rowType: DimensionRows;

  /**
   * Represents the dimension type for columns.
   */
  colType: DimensionCols;
}

/**
 * Represents the event object that is emitted when applying focus.
 * It includes information about the dimension type and focused cells.
 */
export interface ApplyFocusEvent extends AllDimensionType, FocusedCells {}

/**
 * Represents the event object that is emitted before focus rendering.
 * It includes information about the dimension type and range area.
 */
export interface FocusRenderEvent extends AllDimensionType {
  /**
   * Represents the range area of the focus.
   */
  range: RangeArea;

  rowDimension: DimensionSettingsState;

  colDimension: DimensionSettingsState;

  /**
   * Changes for the next cell to focus. @example { y: -1 }
   */
  next?: Partial<Cell>;

  /**
   * Original user input event that initiated the focus/range change, when available.
   */
  originalEvent?: MouseEvent | TouchEvent | KeyboardEvent;
}

export interface FocusAfterRenderEvent<
  TModel extends DataType = DataType,
> extends AllDimensionType {
  model?: TModel;
  column?: ColumnRegular;
  /**
   * Virtual index of the row in the viewport
   */
  rowIndex: number;
  /**
   * Virtual index of the column in the viewport
   */
  colIndex: number;
}
/**
 * Represents the event object that is emitted when scrolling occurs.
 * The `type` property indicates the type of dimension (row or column) being scrolled.
 * The `coordinate` property represents the current scroll position in that dimension.
 */
export type ScrollCoordinateEvent = {
  /**
   * Represents the type of dimension being scrolled.
   * Possible values are 'rgRow' and 'rgCol'.
   */
  type: DimensionType;

  /**
   * Represents the current scroll position in the specified dimension.
   * The value is a number representing the coordinate in pixels.
   */
  coordinate: number;
};

/** Range paste. */
export interface RangeClipboardPasteEvent<
  TModel extends DataType = DataType,
> extends AllDimensionType {
  data: { [rowIndex: number]: TModel };
  models: { [rowIndex: number]: TModel | undefined };
  range: RangeArea | null;
}

/** Range copy. */
export interface RangeClipboardCopyEventProps<
  T = any,
> extends AllDimensionType {
  data: DataFormat<T>[][];
  range: RangeArea;
  mapping: OldNewRangeMapping;
}

/** Clipboard behavior configuration. */
export interface ClipboardConfig {
  /**
   * When true, pasting a single clipboard cell fills the selected range.
   * Requires range selection to be enabled on the grid.
   */
  rangeFill?: boolean;
}

export interface AdditionalData {
  /**
   * Additional data for grid and plugins
   */
  [key: string]: any;
}
