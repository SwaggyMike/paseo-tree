export function ordered<T extends { key: string }>(
  items: readonly T[],
  order: readonly string[],
): T[] {
  if (!order.length || items.length < 2) return [...items];
  const rank = new Map(order.map((key, index) => [key, index]));
  return [...items].sort(
    (a, b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity),
  );
}

export function insert(
  keys: readonly string[],
  from: string,
  target: string,
  after: boolean,
): string[] {
  if (from === target || !keys.includes(from) || !keys.includes(target)) {
    return [...keys];
  }
  const next = keys.filter((k) => k !== from);
  next.splice(next.indexOf(target) + Number(after), 0, from);
  return next;
}

// A missing anchor appends to the parent row, including an empty parent.
export function place(
  keys: readonly string[],
  moving: string,
  anchor?: string,
  after = false,
): string[] {
  if (moving === anchor) return [...keys];
  const next = keys.filter((k) => k !== moving);
  const index = anchor === undefined ? -1 : next.indexOf(anchor);
  next.splice(index < 0 ? next.length : index + Number(after), 0, moving);
  return next;
}

export function regroup<T extends { key: string; hostId: string }>(
  groups: readonly {
    key: string;
    title: string | null;
    host?: string;
    items: readonly T[];
  }[],
  parents: Readonly<Record<string, string>>,
) {
  const byKey = new Map(
    groups.map((group) => [
      group.key,
      {
        ...group,
        items: [] as T[],
        host: group.items[0]?.hostId ?? group.host,
      },
    ]),
  );
  for (const group of groups) {
    for (const item of group.items) {
      const target = byKey.get(parents[item.key]);
      const parent =
        target && target.host === item.hostId ? target : byKey.get(group.key)!;
      parent.items.push(item);
    }
  }
  return [...byKey.values()];
}

export function sortPinnedFirst<T extends { key: string }>(
  items: readonly T[],
  pinned: ReadonlySet<string>,
): T[] {
  if (!pinned.size) return [...items];
  return [...items].sort(
    (a, b) => Number(pinned.has(b.key)) - Number(pinned.has(a.key)),
  );
}
