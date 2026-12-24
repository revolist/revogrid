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

/** Restore browser focus after keyboard cancellation without reselecting a cell. */
export class EditCancelFocus {
  private pending?: PendingFocus;

  clear() {
    this.pending = undefined;
  }

  async cancel(
    context: FocusContext,
    editor: HTMLRevogrEditElement | undefined,
    closeEdit: () => Promise<void>,
  ) {
    const { element, selectionStore } = context;
    const edit = selectionStore.get('edit');
    const focus = selectionStore.get('focus');
    const range = selectionStore.get('range');
    const root = element.getRootNode();
    const focusRoot = root instanceof ShadowRoot ? root : element.ownerDocument;
    const previousActive = focusRoot.activeElement;

    await editor?.cancelChanges();
    if (
      !element.isConnected ||
      context.selectionStore !== selectionStore ||
      selectionStore.get('edit') !== edit
    ) {
      return;
    }
    if (edit && editor?.contains(previousActive)) {
      // Moving focus before teardown can trigger a custom editor's blur-save.
      this.pending = { editor, selectionStore, cell: edit, focus, range };
    }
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
