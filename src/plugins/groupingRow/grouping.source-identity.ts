import type { DataType } from '@type';
import { UNKNOWN_GROUP_SOURCE_OCCURRENCE } from './grouping.source-identity.constants';

/** Private occurrence provenance, indexed by the grouped store's physical slots. */
export class GroupingSourceIdentity {
  private origin?: readonly DataType[];
  private baseline: Array<DataType | undefined> = [];
  private models: readonly DataType[] = [];
  private indexes = new Float64Array();
  private collecting = false;

  clear(): void {
    this.origin = undefined;
    this.baseline = [];
    this.models = [];
    this.indexes = new Float64Array();
    this.collecting = false;
  }

  /** Capture Core's original store snapshot; validate the requested slot lazily. */
  begin(
    origin: readonly DataType[] | undefined,
    baseline: readonly DataType[],
  ): void {
    try {
      if (!origin || Object.getPrototypeOf(origin) !== Array.prototype)
        return this.clear();
      if (
        Object.hasOwn(origin, Symbol.iterator) ||
        origin.length !== baseline.length
      )
        return this.clear();
    } catch {
      return this.clear();
    }
    this.origin = origin;
    this.baseline = new Array(baseline.length);
    this.models = [];
    this.indexes = new Float64Array();
    this.collecting = true;
  }

  /** The filtered array is an owned dense snapshot, so it needs no source reread. */
  seed(origin: readonly DataType[], rows: readonly DataType[]): void {
    if (!this.hasOrigin(origin)) return;
    this.baseline = Array.prototype.slice.call(rows);
    this.collecting = false;
  }

  hasOrigin(origin: readonly DataType[] | undefined): boolean {
    return !!origin && origin === this.origin;
  }

  resolve(
    origin: readonly DataType[] | undefined,
    row: DataType,
    physicalIndex: number,
  ): number | undefined {
    if (!origin) return;
    if (this.origin === origin && this.models[physicalIndex] === row) {
      const index = this.indexes[physicalIndex];
      if (index >= 0) return index;
    }
    if (this.origin === origin && this.collecting) {
      this.baseline[physicalIndex] = row;
      return physicalIndex;
    }
    return undefined;
  }

  get(
    origin: readonly DataType[] | undefined,
    row: DataType,
    physicalIndex: number,
  ): number | null | undefined {
    if (!origin) return;
    if (this.origin !== origin) return;
    if (this.models[physicalIndex] !== row) return null;
    const index = this.indexes[physicalIndex];
    if (!(index >= 0)) return null;
    try {
      const slot = Object.getOwnPropertyDescriptor(origin, index);
      if (
        slot &&
        Object.hasOwn(slot, 'value') &&
        slot.value === this.baseline[index]
      )
        return index;
    } catch {
      // Provenance is optional; unusual source objects must not break grouping.
    }
    return null;
  }

  recordGrouped(
    origin: readonly DataType[] | undefined,
    rows: readonly DataType[],
    indexes: readonly number[] | undefined,
  ): void {
    if (!this.hasOrigin(origin)) return this.clear();
    if (!indexes || indexes.length !== rows.length) return this.clear();
    this.origin = origin;
    this.models = rows.slice();
    this.indexes = Float64Array.from(indexes);
    this.collecting = false;
  }

  recordFlat(
    origin: readonly DataType[] | undefined,
    rows: readonly DataType[],
    indexes: readonly (number | undefined)[],
  ): void {
    if (!this.hasOrigin(origin)) return this.clear();
    this.origin = origin;
    this.models = rows.slice();
    this.indexes = Float64Array.from(
      indexes,
      index => index ?? UNKNOWN_GROUP_SOURCE_OCCURRENCE,
    );
    this.collecting = false;
  }
}
