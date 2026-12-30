import { EDIT_INPUT_WR } from '../../utils/consts';
import { EditorCtrConstructible } from '@type';
// is edit input
export function isEditInput(el?: HTMLElement) {
  // A grid embedded in a custom editor owns its own inputs and cells.
  return (
    el
      ?.closest(`.${EDIT_INPUT_WR}, revo-grid`)
      ?.classList.contains(EDIT_INPUT_WR) ?? false
  );
}

// Type guard for EditorCtrConstructible
export function isEditorCtrConstructible(
  editor: any,
): editor is EditorCtrConstructible {
  return typeof editor === 'function' && typeof editor.prototype === 'object';
}
