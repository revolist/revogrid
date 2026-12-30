import { getSourceItem, type DSourceState } from '@store';
import type {
  Cell,
  ColumnRegular,
  DataType,
  DimensionCols,
  DimensionRows,
  SelectionStoreState,
} from '@type';
import type { Observable } from '../../utils';
import { DATA_COL, DATA_ROW } from '../../utils/consts';
import { DATA_SLOT } from '../revoGrid/viewport.helpers';

interface FocusContext {
  element: HTMLElement;
  selectionStore: Observable<SelectionStoreState>;
  colData: Observable<DSourceState<ColumnRegular, DimensionCols>>;
  dataStore: Observable<DSourceState<DataType, DimensionRows>>;
}

interface PendingFocus {
  editor: HTMLRevogrEditElement;
  selectionStore: Observable<SelectionStoreState>;
  cell: Cell;
  focus: SelectionStoreState['focus'];
  range: SelectionStoreState['range'];
  row: DataType;
  column: ColumnRegular;
}

/** Restore browser focus after keyboard cancellation without reselecting a cell. */
export class EditCancelFocus {
  private pending?: PendingFocus;
  private generation = 0;

  clear() {
    this.generation += 1;
    this.pending = undefined;
  }

  async cancel(
    context: FocusContext,
    editor: HTMLRevogrEditElement | undefined,
    closeEdit: () => Promise<void>,
  ) {
    const { element, selectionStore } = context;
    const edit = selectionStore.get('edit');
    if (!edit) {
      return;
    }
    this.clear();
    const generation = this.generation;
    const pending = editor && this.capture(context, editor, edit);

    await editor?.cancelChanges();
    if (
      generation !== this.generation ||
      !element.isConnected ||
      context.selectionStore !== selectionStore ||
      selectionStore.get('edit') !== edit
    ) {
      return;
    }
    // Moving focus before teardown can trigger a custom editor's blur-save.
    this.pending = pending;
    await closeEdit();
  }

  private capture(
    { element, selectionStore, dataStore, colData }: FocusContext,
    editor: HTMLRevogrEditElement,
    cell: Cell,
  ): PendingFocus | undefined {
    const root = element.getRootNode();
    const focusRoot = root instanceof ShadowRoot ? root : element.ownerDocument;
    if (!editor.contains(focusRoot.activeElement)) {
      return;
    }
    return {
      editor,
      selectionStore,
      cell,
      focus: selectionStore.get('focus'),
      range: selectionStore.get('range'),
      row: getSourceItem(dataStore, cell.y),
      column: getSourceItem(colData, cell.x),
    };
  }

  restoreAfterRender(context: FocusContext) {
    const pending = this.pending;
    if (!pending) {
      return;
    }
    this.pending = undefined;

    const { editor, selectionStore, cell, focus, range, row, column } = pending;
    const { element } = context;
    const document = element.ownerDocument;
    if (
      element.isConnected &&
      !editor.isConnected &&
      context.selectionStore === selectionStore &&
      !selectionStore.get('edit') &&
      selectionStore.get('focus') === focus &&
      selectionStore.get('range') === range &&
      document.activeElement === document.body &&
      // The visual index may have been reassigned by sorting or source updates.
      getSourceItem(context.dataStore, cell.y) === row &&
      getSourceItem(context.colData, cell.x) === column
    ) {
      const target = element.querySelector<HTMLElement>(
        `:scope > revogr-data[slot="${DATA_SLOT}"] > [${DATA_ROW}="${cell.y}"] > [${DATA_COL}="${cell.x}"]`,
      );
      if (!target) {
        return;
      }
      // Allow programmatic focus even when the accessibility plugin is disabled.
      if (!target.hasAttribute('tabindex')) {
        target.tabIndex = -1;
      }
      target.focus({ preventScroll: true });
    }
  }
}
