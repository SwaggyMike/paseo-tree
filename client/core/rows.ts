import { highestStatus, type Status } from "./attention.ts";
import type {
  AgentRef,
  PluginLayoutTab,
  WorkspaceRef,
} from "@getpaseo/plugin/client";

import { agentRowId, tabKey } from "./keys.ts";
import { ordered } from "./ordering.ts";
import type { Prefs } from "./preferences-model.ts";

export function agentTab(ref: AgentRef): PluginLayoutTab {
  return {
    id: agentRowId(ref),
    panelId: "paseo/agent",
    params: { agentId: ref.id },
    paneId: null,
    modified: false,
    title: "",
    locations: ["workspace"],
  };
}

export type Placement = { source: string; dest: string; tab: string };
export type PendingMove = {
  ref: AgentRef;
  tab: string;
  source: string;
  dest: string;
};

// Paseo archives a chat for a moment while it moves. Show it at its new place
// the whole time instead of letting it disappear.
export function showPending(
  agentRefs: ReadonlyMap<string, AgentRef>,
  pending: Iterable<PendingMove>,
): { links: Placement[]; agentRefs: ReadonlyMap<string, AgentRef> } {
  const shown: Placement[] = [];
  const refs = new Map(agentRefs);
  for (const { ref, tab, source, dest } of pending) {
    if (refs.has(tabKey(dest, tab))) {
      refs.delete(tabKey(source, tab));
      continue;
    }
    refs.set(tabKey(source, tab), ref);
    shown.push({ source, tab, dest });
  }
  return { links: shown, agentRefs: refs };
}

export type WorkspaceRowEntry = {
  key: string;
  tab: PluginLayoutTab;
  source: WorkspaceRef;
};

export type WorkspaceRowsInput = {
  folded?: boolean;
  reference: WorkspaceRef;
  compact: boolean;
  prefs: Pick<Prefs, "showOtherTabs" | "tabOrder">;
  placements?: Placement[];
  refs: ReadonlyMap<string, WorkspaceRef>;
  layoutRows: ReadonlyMap<string, PluginLayoutTab> | undefined;
  native: ReadonlyMap<string, PluginLayoutTab>;
  agentRefs: ReadonlyMap<string, AgentRef>;
  workspaceAgents: readonly AgentRef[] | undefined;
};

export function resolveWorkspaceRows(input: WorkspaceRowsInput): {
  rows: WorkspaceRowEntry[];
  files: WorkspaceRowEntry[];
  tabKeys: string[];
} {
  const { reference, compact, prefs, refs, agentRefs } = input;
  const key = reference.key;
  const placements = input.placements ?? [];
  const outgoing = placements.filter((link) => link.source === key);
  // A chat belongs to its workspace whether or not a tab is open for it, so
  // chats come from the agent list and only other tabs come from the layout.
  const entries = new Map<string, PluginLayoutTab>();
  for (const [id, tab] of input.layoutRows ?? []) {
    if (!agentRefs.has(tabKey(key, id))) entries.set(id, tab);
  }
  for (const agent of input.workspaceAgents ?? []) {
    entries.set(agentRowId(agent), agentTab(agent));
  }
  for (const link of outgoing) {
    if (refs.has(link.dest)) entries.delete(link.tab);
  }

  const items: WorkspaceRowEntry[] = [...entries].map(([id, tab]) => ({
    key: tabKey(key, id),
    tab,
    source: reference,
  }));

  for (const link of placements) {
    if (link.dest !== key) continue;
    const source = refs.get(link.source);
    const id = tabKey(link.source, link.tab);
    const ref = agentRefs.get(id);
    const tab = ref ? agentTab(ref) : input.native.get(id);
    if (source && tab) items.push({ key: id, tab, source });
  }

  // Default to chats and subagents; other workspace tabs opt in via showOtherTabs.
  const visible = items.filter(({ key: id, tab }) => {
    // Repos owns its Explorer panel and diff tab. Leave both in the layout.
    if (
      tab.panelId === "paseo/files" ||
      tab.panelId === "paseo/changes" ||
      tab.panelId === "paseo-repos/repos" ||
      tab.panelId === "paseo-repos/review"
    ) {
      return false;
    }
    if (tab.panelId === "paseo/new_tab") {
      return !compact && prefs.showOtherTabs;
    }
    // A tab can stay open here after its chat was archived on another device.
    if (tab.panelId === "paseo/agent") return agentRefs.has(id);
    if (tab.panelId === "paseo/subagent") return true;
    return prefs.showOtherTabs;
  });

  // Keep the saved order intact, with separate reorder targets in each group.
  const sorted = input.folded
    ? visible
    : ordered(visible, prefs.tabOrder[key] ?? []);
  const rows: WorkspaceRowEntry[] = [];
  const files: WorkspaceRowEntry[] = [];
  for (const row of sorted) {
    if (row.tab.panelId === "paseo/file") files.push(row);
    else rows.push(row);
  }
  return { rows, files, tabKeys: rows.map((row) => row.key) };
}

type Location = { source: string; tab: string; key: string };
export type Families = ReadonlyMap<
  string,
  Location & { parent?: Location; agent?: string }
>;

// Both Paseo agents and native subagent panels are children. Key every
// relationship by its original row, independent of any device shortcuts.
export function indexFamilies(
  byWorkspace: ReadonlyMap<string, readonly AgentRef[]>,
  layouts: ReadonlyMap<string, ReadonlyMap<string, PluginLayoutTab>>,
  parents: ReadonlyMap<string, string>,
): Families {
  const locations = new Map<string, Location>();
  const families = new Map<
    string,
    Location & { parent?: Location; agent?: string }
  >();
  for (const [source, agents] of byWorkspace) {
    for (const ref of agents) {
      const tab = agentRowId(ref);
      locations.set(ref.key, { source, tab, key: tabKey(source, tab) });
    }
  }
  for (const [source, agents] of byWorkspace) {
    for (const ref of agents) {
      const parent = parents.get(ref.key);
      if (!parent) continue;
      const row = locations.get(ref.key)!;
      families.set(row.key, {
        ...row,
        agent: ref.id,
        parent: locations.get(parent),
      });
    }
    for (const [tab, panel] of layouts.get(source) ?? []) {
      if (panel.panelId !== "paseo/subagent") continue;
      const parent = agents.find(
        (ref) => ref.id === panel.params.parentAgentId,
      );
      const key = tabKey(source, tab);
      families.set(key, {
        source,
        tab,
        key,
        parent: parent && locations.get(parent.key),
      });
    }
  }
  return families;
}

export function followParents(
  links: Placement[],
  families: Families,
  refs: ReadonlyMap<string, WorkspaceRef>,
) {
  if (!families.size) return links;
  const destinations = new Map(
    links
      .filter((l) => refs.has(l.dest))
      .map((l) => [tabKey(l.source, l.tab), l.dest]),
  );
  const result = [...links];
  for (const child of families.values()) {
    if (!child.parent) continue;
    let root = child.parent;
    const seen = new Set([child.key]);
    while (!seen.has(root.key)) {
      const parent = families.get(root.key)?.parent;
      if (!parent) break;
      seen.add(root.key);
      root = parent;
    }
    if (seen.has(root.key)) continue;
    const dest = destinations.get(root.key) ?? root.source;
    if (
      dest !== child.source &&
      refs.get(dest)?.hostId === refs.get(child.source)?.hostId
    ) {
      result.push({ source: child.source, tab: child.tab, dest });
    }
  }
  return result;
}

export function familyRows(
  rows: WorkspaceRowEntry[],
  refs: ReadonlyMap<string, AgentRef>,
  families: Families,
  alerts: ReadonlyMap<string, Status>,
  expanded: readonly string[],
) {
  const visibleKeys = new Set(rows.map((row) => row.key));
  const children = new Map<string | undefined, WorkspaceRowEntry[]>();
  for (const row of rows) {
    const key = families.get(row.key)?.parent?.key;
    const parent = key && visibleKeys.has(key) ? key : undefined;
    const group = children.get(parent) ?? [];
    group.push(row);
    children.set(parent, group);
  }
  const seen = new Set<string>();
  const result: (WorkspaceRowEntry & {
    depth: number;
    count: number;
    folded: boolean;
    alert?: Status;
  })[] = [];
  function visit(
    row: WorkspaceRowEntry,
    depth: number,
    visible: boolean,
  ): Status | undefined {
    if (seen.has(row.key)) return;
    seen.add(row.key);
    const kids = children.get(row.key) ?? [];
    const folded = kids.length > 0 && !expanded.includes(row.key);
    const item: (typeof result)[number] = {
      ...row,
      depth,
      folded,
      count: kids.length,
    };
    if (visible) result.push(item);
    const statuses = kids.map((kid) =>
      visit(kid, depth + 1, visible && !folded),
    );
    const ref = refs.get(row.key);
    if (folded) item.alert = highestStatus(statuses);
    return highestStatus([...statuses, ref && alerts.get(ref.key)]);
  }
  for (const root of children.get(undefined) ?? []) visit(root, 0, true);
  // Bad or cyclic parent data still has a visible root.
  for (const row of rows) if (!seen.has(row.key)) visit(row, 0, true);
  return result;
}
