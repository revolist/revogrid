import type { Action } from './sequence';

/**
 * Delete chunks between the mount and the failing action. A candidate is only
 * retained after a fresh browser run reproduces the failure at its final step.
 */
export async function reduceActions(
  actions: Action[],
  reproduces: (candidate: Action[]) => Promise<boolean>,
  maxAttempts = 8,
): Promise<Action[]> {
  let reduced = actions;
  let attempts = 0;
  let chunkSize = Math.ceil((reduced.length - 2) / 2);
  while (chunkSize >= 1 && attempts < maxAttempts) {
    let removed = false;
    for (let from = 1; from + chunkSize < reduced.length; from += chunkSize) {
      if (attempts >= maxAttempts) {
        break;
      }
      const candidate = [
        ...reduced.slice(0, from),
        ...reduced.slice(from + chunkSize),
      ];
      attempts++;
      if (await reproduces(candidate)) {
        reduced = candidate;
        chunkSize = Math.min(chunkSize, reduced.length - 2);
        removed = true;
        break;
      }
    }
    if (!removed) {
      chunkSize = Math.floor(chunkSize / 2);
    }
  }
  return reduced;
}
