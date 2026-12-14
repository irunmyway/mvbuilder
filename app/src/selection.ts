export interface SelectionModifiers {
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}

export function selectItems<T extends string | number>(
  order: T[],
  current: T[],
  clicked: T,
  anchor: T | undefined,
  modifiers: SelectionModifiers = {},
): T[] {
  const additive = modifiers.ctrlKey || modifiers.metaKey;
  if (modifiers.shiftKey && anchor !== undefined && order.includes(anchor)) {
    const a = order.indexOf(anchor),
      b = order.indexOf(clicked);
    const range = order.slice(Math.min(a, b), Math.max(a, b) + 1);
    return order.filter(
      (id) => range.includes(id) || (additive && current.includes(id)),
    );
  }
  if (additive)
    return order.filter((id) =>
      id === clicked ? !current.includes(id) : current.includes(id),
    );
  return [clicked];
}

export const contextSelection = <T>(current: T[], clicked: T) =>
  current.includes(clicked) ? current : [clicked];
