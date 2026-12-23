export type RowTarget = "next" | "previous" | "first" | "last" | "parent" | "child";

const level = (row: HTMLElement) => Number(row.getAttribute("aria-level"));

export function focusRow(from: HTMLElement, to: RowTarget) {
  const tree = from.closest('[role="tree"]');
  if (!tree) return;
  const rows = Array.from(
    tree.querySelectorAll<HTMLElement>('[role="treeitem"]'),
  );
  const index = rows.indexOf(from);
  const target = {
    next: () => rows[index + 1],
    previous: () => rows[index - 1],
    first: () => rows[0],
    last: () => rows[rows.length - 1],
    child: () => {
      const next = rows[index + 1];
      return next && level(next) > level(from) ? next : undefined;
    },
    parent: () =>
      rows
        .slice(0, index)
        .reverse()
        .find((row) => level(row) < level(from)),
  }[to]();
  // Plain focus() may recenter the list. Scroll only as far as needed.
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "nearest" });
}
