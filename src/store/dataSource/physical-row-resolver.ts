/**
 * Resolve a physical slot without depending on its position in the view.
 *
 * The optional synthetic map resolves generated rows without adding them to
 * the data array. Negative IDs are local to the current projection.
 * The no-map overload preserves existing array-indexing semantics and types.
 */
export function resolvePhysicalItem<T>(
  source: readonly T[],
  physicalIndex: number,
): T;
export function resolvePhysicalItem<T>(
  source: readonly T[],
  physicalIndex: number,
  syntheticRows: ReadonlyMap<number, T>,
): T | undefined;
export function resolvePhysicalItem<T>(
  source: readonly T[],
  physicalIndex: number,
  syntheticRows?: ReadonlyMap<number, T>,
): T | undefined {
  if (syntheticRows && physicalIndex < 0) {
    return syntheticRows.get(physicalIndex);
  }
  return source[physicalIndex];
}
