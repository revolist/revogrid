import type { BeforeSaveDataDetails, Cell, DataType } from '@type';
import type { DataProvider } from '../../services/data.provider';
import { isClear } from '../../utils/key.utils';
import { GROUP_EXPAND_BTN } from '../../plugins/groupingRow/grouping.const';
import { isEditInput } from '../editors/edit.utils';

// Pinned overlays may share a clear key only within its owning grid.
// Keep both references weak so a retained event cannot keep a detached grid alive.
const handledClearEvents = new WeakMap<Element, WeakSet<KeyboardEvent>>();

export function didHandleClear(
  event: KeyboardEvent,
  grid: Element | null,
): boolean {
  return grid !== null && (handledClearEvents.get(grid)?.has(event) ?? false);
}

export function consumeClearKey(
  event: KeyboardEvent,
  grid: Element | null,
): void {
  if (grid) {
    let events = handledClearEvents.get(grid);
    if (!events) {
      events = new WeakSet<KeyboardEvent>();
      handledClearEvents.set(grid, events);
    }
    events.add(event);
  }
  event.preventDefault();
}

// Events from an editor's nested grid bubble through the outer overlay.
// Only the emitting component should update its own selection and draft.
export function onDirectEvent<T extends Event>(handle: (event: T) => void) {
  return (event: T) => {
    if (event.target === event.currentTarget) {
      handle(event);
    }
  };
}

export function getOverlayCell(overlay: HTMLElement, cell: Cell) {
  return overlay.querySelector<HTMLElement>(
    `:scope > revogr-data > [data-rgrow="${cell.y}"] > [data-rgcol="${cell.x}"]`,
  );
}

export function ownsGridInteraction(event: Event, grid: HTMLElement): boolean {
  const nearestGrid = event
    .composedPath()
    .find(
      (target) =>
        target instanceof HTMLElement && target.localName === 'revo-grid',
    );
  return nearestGrid === grid;
}

export function ownsEditorInteraction(
  event: Event,
  grid: HTMLElement,
): boolean {
  const path = event.composedPath();
  // Walk inward from the grid to distinguish its editor from another grid.
  for (let index = path.indexOf(grid) - 1; index >= 0; index--) {
    const target = path[index];
    if (!(target instanceof HTMLElement)) {
      continue;
    }
    if (target.localName === 'revogr-edit') {
      return true;
    }
    if (target.localName === 'revo-grid') {
      return false;
    }
  }
  return false;
}

function isGroupExpandButton(target: EventTarget): boolean {
  return (
    target instanceof HTMLButtonElement &&
    target.classList.contains(GROUP_EXPAND_BTN)
  );
}

function isGroupExpandButtonActivation(
  event: KeyboardEvent,
  path: EventTarget[],
): boolean {
  return (
    (event.key === 'Enter' || event.key === ' ') &&
    path.some(isGroupExpandButton)
  );
}

function isGridKeyboardArea(target: EventTarget): target is HTMLElement {
  return (
    target instanceof HTMLElement &&
    (target.localName === 'revogr-header' || target.localName === 'revo-grid')
  );
}

function shouldLeaveClearKeyToTarget(target: EventTarget | undefined): boolean {
  return (
    target instanceof HTMLElement &&
    !isEditInput(target) &&
    (target.isContentEditable || target.matches('input, textarea, select'))
  );
}

export function shouldLeaveKeyDownToTarget(
  event: KeyboardEvent,
  grid: Element | null,
): boolean {
  const path = event.composedPath();
  if (isGroupExpandButtonActivation(event, path)) {
    // The button's native activation already toggles the group.
    return true;
  }
  const keyboardArea = path.find(isGridKeyboardArea);
  if (keyboardArea && keyboardArea !== grid) {
    return true;
  }
  return (
    isClear(event.code) &&
    (!keyboardArea || shouldLeaveClearKeyToTarget(path[0]))
  );
}

export function isCurrentEditTarget(
  currentProvider: DataProvider | undefined,
  editProvider: DataProvider,
  { rowIndex, type }: BeforeSaveDataDetails,
  editedModel: DataType,
): boolean {
  // The edit uses a virtual row index that can be remapped before the write.
  return (
    currentProvider === editProvider &&
    editProvider.getModel(rowIndex, type) === editedModel
  );
}
