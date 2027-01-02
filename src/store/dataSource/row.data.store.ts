import type { DataType, DimensionRows } from '@type';
import { DataStore } from './data.store';

/** Changed properties by virtual row index. JavaScript normalizes numeric keys to strings. */
export type ChangedCells = ReadonlyMap<number, ReadonlySet<string>>;
type CellUpdateListener = (changes: ChangedCells) => Promise<void> | void;

export class RowDataStore extends DataStore<DataType, DimensionRows> {
  private readonly cellUpdateListeners = new Set<CellUpdateListener>();

  onCellUpdates(listener: CellUpdateListener): () => void {
    this.cellUpdateListeners.add(listener);
    return () => this.cellUpdateListeners.delete(listener);
  }

  async notifyCellUpdates(changes: ChangedCells): Promise<void> {
    await Promise.all(Array.from(this.cellUpdateListeners, listener => listener(changes)));
  }
}
