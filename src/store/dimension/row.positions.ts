/**
 * Finds every position of a physical row index in a row order.
 * Build once per order; lookups then cost only the rows being looked up.
 * An order can repeat a physical index, for example detail rows.
 */
export class RowPositions {
  /** Physical index to its first position + 1; 0 means absent. */
  private readonly first: Int32Array;
  /** Repeated, negative, fractional or very sparse physical indexes. */
  private readonly extra = new Map<number, number[]>();

  constructor(order: readonly number[]) {
    let max = -1;
    for (const item of order) {
      if (item > max) max = item;
    }
    // Indexes far beyond the order length would waste memory in a dense table.
    const length = max < order.length * 2 + 1024 ? max + 1 : 0;
    this.first = new Int32Array(length);
    order.forEach((item, position) => {
      if (
        Number.isInteger(item) &&
        item >= 0 &&
        item < length &&
        this.first[item] === 0
      ) {
        this.first[item] = position + 1;
        return;
      }
      const positions = this.extra.get(item);
      if (positions) {
        positions.push(position);
      } else {
        this.extra.set(item, [position]);
      }
    });
  }

  forEach(item: number, callback: (position: number) => void) {
    const first =
      Number.isInteger(item) && item >= 0 && item < this.first.length
        ? this.first[item]
        : 0;
    if (first) callback(first - 1);
    this.extra.get(item)?.forEach(callback);
  }
}
