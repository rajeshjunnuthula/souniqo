/**
 * The same items in a random order (Fisher–Yates). `random` is a number from 0 up to, not
 * including, 1; passing a fixed one makes the order predictable for tests. The original is not changed.
 */
export function shuffled<Item>(
  items: readonly Item[],
  random: () => number = Math.random,
): Item[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    const kept = result[index];
    const swapped = result[other];
    if (kept !== undefined && swapped !== undefined) {
      result[index] = swapped;
      result[other] = kept;
    }
  }
  return result;
}
