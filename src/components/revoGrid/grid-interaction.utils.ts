import type { BeforeSaveDataDetails, DataType } from '@type';
import type { DataProvider } from '../../services/data.provider';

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
