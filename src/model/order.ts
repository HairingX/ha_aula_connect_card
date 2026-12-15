/**
 * Lists kept in the order Aula sends them, woven into one.
 *
 * @packageDocumentation
 */

/** An item of one login's list, with when it is from. */
export interface Timed<T> {
  /** The item. */
  readonly item: T;
  /** When it is from, in milliseconds. */
  readonly at: number;
}

/**
 * Weaves lists into one, each kept in its own order, as merging them by taking the newest head
 * each time does, the earlier list's where two are as new: an item comes by the oldest time of it
 * and those before it in its list. Aula's order of one list is never changed by it.
 */
export function woven<T>(lists: readonly (readonly Timed<T>[])[]): Timed<T>[] {
  return lists
    .flatMap((list, index) => {
      let low = Infinity;
      return list.map((entry, position) => {
        low = Math.min(low, entry.at);
        return { entry, key: low, index, position };
      });
    })
    .sort((a, b) => b.key - a.key || a.index - b.index || a.position - b.position)
    .map(({ entry }) => entry);
}
