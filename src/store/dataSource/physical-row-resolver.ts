/**
 * Resolve a physical slot without depending on its position in the view.
 *
 * The optional synthetic map is for projection planning; negative IDs must not
 * be installed in a live DataStore until its consumers support them.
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
