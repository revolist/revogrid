import { type VNode } from '@stencil/core';
import type { DimensionRows, DimensionCols } from './dimension';
import type {
  ColumnProp,
  ColumnRegular,
  DataType,
  HyperFunc,
  ColumnDataSchemaModel,
  PositionItem,
} from './interfaces';

// Virtual index of row
export type RowIndex = number;
// Virtual index of row
export type ColIndex = number;

/**
 * Represents the state of the selection store.
 * It contains information about the selection range, temporary range,
 * focused cell, editing cell, last focused cell, and next cell to focus.
 */
export type SelectionStoreState = {
  range: RangeArea | null;
  /**
   * Temporary range selection area
   */
  tempRange: RangeArea | null;
  /**
   * Type of the temporary range selection
   */
  tempRangeType: string | null;
  /**
   * Focused cell coordinate
   */
  focus: Cell | null;
  /**
   * Editing cell store
   */
  edit: EditCellStore | null;
  /**
   * Last cell which was focused
   * The last real coordinate + 1
   */
  lastCell: Cell | null;
  /**
   * Next cell to focus
   */
  nextFocus: ViewportFocusRequest | null;
};

// Virtual index of row (y) and column (x)
export type RangeArea = {
  x: ColIndex;
  y: RowIndex;
  x1: ColIndex;
  y1: RowIndex;
};
export type TempRange = {
  type: string;
  area: RangeArea;
};
export type OldNewRangeMapping = {
  [newRowIndex: number]: {
    [T in ColumnProp]: {
      // new column prop
      rowIndex: number; // Virtual index of original row
      colIndex: number; // Virtual index of original col
      colProp: ColumnProp; // original column prop
    };
  };
};
export type ChangedRange = {
  type: DimensionRows;
  colType: DimensionCols;
  newRange: RangeArea; // new range to apply
  oldRange: RangeArea; // range to copy from
  mapping: OldNewRangeMapping;
  newData: {
    [newRowIndex: number]: DataType;
  };
};

/**
 * Logical focus marker captured before column viewport ownership changes.
 * Used when a selected column is pinned/unpinned so focus can be restored by
 * column prop after the column moves between rgCol, colPinStart, or colPinEnd.
 */
export type PendingColumnFocusRestore = {
  prop: ColumnProp;
  colType: DimensionCols;
  colIndex: ColIndex;
  prevStoreX: ColIndex;
  rowType: DimensionRows;
  rowIndex: RowIndex;
};

/**
 * Cell coordinates
 */
export interface Cell {
  x: ColIndex; // Virtual index of column
  y: RowIndex; // Virtual index of row
}
/** Cell focus requested in another viewport. */
export type ViewportFocusRequest = Cell & { originalEvent?: KeyboardEvent };

export type FocusedCells = {
  focus: Cell;
  end: Cell;
};
export type RangeAreaCss = {
  left: string;
  top: string;
  width: string;
  height: string;
};

export type SaveDataDetails = {
  rgRow: RowIndex; // Virtual index of row
  rgCol: ColIndex; // Virtual index of column
  type: DimensionRows;
  prop: ColumnProp;
  val: any;
  preventFocus?: boolean;
};

export type BeforeEdit = BeforeSaveDataDetails;

export type RowDragStartDetails<TModel extends DataType = DataType> = {
  cell: Cell;
  text: string;
  pos: PositionItem;
  event: MouseEvent;
  rowType: DimensionRows;
  model: TModel;
};

export interface BeforeSaveDataDetails<
  TModel extends DataType = DataType,
  TColumn extends ColumnRegular = ColumnRegular,
> extends ColumnDataSchemaModel<TModel, TColumn> {
  /**
   * Value from editor to save, not part of the model value yet
   */
  val?: any;
  /**
   * Original user input event that initiated the save/focus flow, when available.
   */
  originalEvent?: MouseEvent | TouchEvent | KeyboardEvent;
}

export type BeforeRangeSaveDataDetails<TModel extends DataType = DataType> = {
  data: { [rowIndex: number]: TModel };
  models: { [rowIndex: number]: TModel | undefined };
  type: DimensionRows;
  newRange: RangeArea | null;
  oldRange: RangeArea | null;
};

export type AfterEditEvent<TModel extends DataType = DataType> =
  | BeforeRangeSaveDataDetails<TModel>
  | BeforeSaveDataDetails<TModel>;

/**
 * Edit cell info for store
 */
export interface EditCellStore extends Cell {
  val?: any;
}
/**
 * Edit cell info for editor
 */
export type EditCell = EditCellStore & BeforeSaveDataDetails;

/**
 * Available editors in grid
 */
export type Editors = {
  [name: string]: EditorCtr;
};

/**
 * Editor component
 */
export type EditorCtr = (EditorCtrCallable | EditorCtrConstructible) & {
  /** Mount the editor when its editable cell receives focus. */
  prepareOnFocus?: boolean;
};

/**
 * Editor component callable function
 */
export type EditorCtrCallable = {
  (
    column: ColumnDataSchemaModel,
    save: (value?: any, preventFocus?: boolean) => void,
    close: (focusNext?: boolean) => void,
  ): EditorBase;
};
/**
 * Editor component constructible class
 */
export interface EditorCtrConstructible {
  new (
    column: ColumnDataSchemaModel,
    save: (value: any, preventFocus?: boolean) => void,
    close: (focusNext?: boolean) => void,
  ): EditorBase;
}

/**
 * Editor interface
 */
export interface EditorBase {
  element?: Element | null;
  editCell?: EditCell;
  /** Prepare for native input, or begin an active edit when no callback is supplied. */
  prepareForEdit?(requestEdit?: () => boolean): void;
  /**
   * Consume printable input that reached the grid while the editor mounted.
   * Return true when the editor handled the value.
   */
  appendPendingInput?(value: string): boolean;
  /**
   * Autosave usage when you want to return value for models.
   */
  getValue?(): any;
  /**
   * For Editor plugin internal usage.
   * Prevents Editor save. Manual save usage required.
   */
  beforeAutoSave?(val?: any): boolean;
  beforeUpdate?(): void;
  /**
   * Before editor got disconnected.
   * Can be triggered multiple times before actual disconnect.
   */
  beforeDisconnect?(): void;
  componentDidRender?(): void;
  disconnectedCallback?(): void;
  render(
    createElement: HyperFunc<VNode>,
    additionalData?: any,
  ): VNode | VNode[] | string | void;
}
