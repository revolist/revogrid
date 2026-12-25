import { isEditInput } from '../editors/edit.utils';

/** Native form controls outside a RevoGrid editor own their keyboard input. */
export function isApplicationInput(target: EventTarget | null | undefined) {
  return (
    target instanceof HTMLElement &&
    !isEditInput(target) &&
    (target.isContentEditable ||
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLButtonElement)
  );
}
