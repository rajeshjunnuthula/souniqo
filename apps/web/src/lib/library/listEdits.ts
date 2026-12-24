/** `items` with the item `id` moved to `position` (counting from 0; past the end means the end). A copy; the original is not changed. */
export function moveItem<Item extends { id: string }>(
  items: readonly Item[],
  id: string,
  position: number,
): Item[] {
  const from = items.findIndex((item) => item.id === id);
  const moving = items[from];
  if (moving === undefined) {
    return [...items];
  }
  const rest = items.filter((item) => item.id !== id);
  const to = Math.min(Math.max(position, 0), rest.length);
  return [...rest.slice(0, to), moving, ...rest.slice(to)];
}

/** `items` without the item `id`. A copy. */
export function removeItem<Item extends { id: string }>(
  items: readonly Item[],
  id: string,
): Item[] {
  return items.filter((item) => item.id !== id);
}
