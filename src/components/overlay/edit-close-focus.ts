import type { Cell, SelectionStoreState } from '@type';
import type { Observable } from '../../utils';
import { DATA_COL, DATA_ROW } from '../../utils/consts';
import { DATA_SLOT } from '../revoGrid/viewport.helpers';

interface FocusContext {
  element: HTMLElement;
  selectionStore: Observable<SelectionStoreState>;
}

interface PendingFocus {
  editor: HTMLRevogrEditElement;
  selectionStore: Observable<SelectionStoreState>;
  cell: Cell;
  focus: SelectionStoreState['focus'];
  range: SelectionStoreState['range'];
}

/** Restore browser focus after editor teardown without reselecting a cell. */
export class EditCloseFocus {
  private pending?: PendingFocus;

  clear() {
    this.pending = undefined;
  }

  /**
   * Enter can save at the final row without a next focus target. The text
   * editor may already have blurred to the body while handing off its value.
   */
  prepareForClose(context: FocusContext, editor?: HTMLRevogrEditElement) {
    this.pending = this.capture(context, editor, true);
  }

  private capture(
    { element, selectionStore }: FocusContext,
    editor: HTMLRevogrEditElement | undefined,
    allowBody = false,
  ): PendingFocus | undefined {
    const edit = selectionStore.get('edit');
    const root = element.getRootNode();
    const focusRoot = root instanceof ShadowRoot ? root : element.ownerDocument;
    const active = focusRoot.activeElement;
    if (
      !edit ||
      !editor ||
      (!editor.contains(active) &&
        !(
          allowBody &&
          element.ownerDocument.activeElement === element.ownerDocument.body
        ))
    ) {
      return;
    }
    return {
      editor,
      selectionStore,
      cell: edit,
      focus: selectionStore.get('focus'),
      range: selectionStore.get('range'),
    };
  }

  async cancel(
    context: FocusContext,
    editor: HTMLRevogrEditElement | undefined,
    closeEdit: () => Promise<void>,
  ) {
    const { element, selectionStore } = context;
    const edit = selectionStore.get('edit');
    const pending = this.capture(context, editor);

    await editor?.cancelChanges();
    if (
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

  restoreAfterRender(context: FocusContext) {
    const pending = this.pending;
    if (!pending) {
      return;
    }
    this.clear();

    const { editor, selectionStore, cell, focus, range } = pending;
    const { element } = context;
    const document = element.ownerDocument;
    if (
      element.isConnected &&
      !editor.isConnected &&
      context.selectionStore === selectionStore &&
      !selectionStore.get('edit') &&
      selectionStore.get('focus') === focus &&
      selectionStore.get('range') === range &&
      document.activeElement === document.body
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
