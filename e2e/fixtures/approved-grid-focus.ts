import type { Cell, ColumnProp } from '@revolist/revogrid';

interface FocusRequest {
  gridId: string;
  row: number;
  column: number;
  field: ColumnProp;
  approved: boolean;
}

/** Navigate to an approved coordinate in the current main pane. */
export async function focusApprovedCell(request: FocusRequest): Promise<Cell> {
  const { gridId, approved, row, column, field } = request;
  if (approved !== true) {
    throw new Error('The application did not approve grid focus.');
  }
  const grid = document.getElementById(gridId) as HTMLRevoGridElement | null;
  if (grid?.localName !== 'revo-grid' || !(await grid.isGridReady())) {
    throw new Error('The target grid is unavailable.');
  }
  if (!Number.isSafeInteger(row) || !Number.isSafeInteger(column) || row < 0 || column < 0) {
    throw new Error('Grid coordinates must be nonnegative integers.');
  }

  const [rows, columns] = await Promise.all([
    grid.getSourceStore(),
    grid.getColumnStore(),
  ]);
  const columnIndex = columns.get('items')[column];
  const targetColumn = columns.get('source')[columnIndex];
  if (row >= rows.get('items').length || columns.get('source')[columnIndex]?.prop !== field) {
    throw new Error('The approved cell is outside the current view.');
  }

  const cell = { x: column, y: row };
  await grid.setCellsFocus(cell, cell);
  await grid.scrollToRow(row);
  await grid.scrollToColumnIndex(column);
  const focused = await grid.getFocused();
  if (focused?.cell.x !== column || focused.cell.y !== row || focused.column?.prop !== field) {
    throw new Error('The requested cell did not receive logical focus.');
  }
  return cell;
}
