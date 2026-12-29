import type {
  AgentRef,
  PluginLayoutTab,
  PluginWorkspaceLayoutState,
} from "@getpaseo/plugin/client";
import type { Child } from "../../shared/children.ts";
import { CHAT_PANEL, agentRowId, tabKey } from "./keys.ts";

export type TabAlias = { tab: string; key: string; row: string };

export function indexTabs(
  layouts: ReadonlyMap<string, PluginWorkspaceLayoutState>,
  agents: ReadonlyMap<string, readonly AgentRef[]>,
  host?: string,
  children?: ReadonlyMap<string, Child[]>,
) {
  let legacyPanel = false;
  const native = new Map<string, PluginLayoutTab>();
  const rows = new Map<string, Map<string, PluginLayoutTab>>();
  const aliases = new Map<string, TabAlias>();

  for (const [source, state] of layouts) {
    const entries = new Map<string, PluginLayoutTab>();
    rows.set(source, entries);
    const byId = new Map(agents.get(source)?.map((agent) => [agent.id, agent]));
    for (const tab of state.tabs) {
      // Paseo retains the last New tab when it closes Explorer. The tab
      // stays in tabs, but its pane leaves panes until Explorer reopens.
      if (
        tab.panelId === "paseo/new_tab" &&
        tab.paneId !== null &&
        !state.panes.some((pane) => pane.id === tab.paneId)
      ) {
        continue;
      }
      if (tab.panelId === CHAT_PANEL) {
        legacyPanel = true;
        continue;
      }
      const ref =
        tab.panelId === "paseo/agent" &&
        typeof tab.params.agentId === "string" &&
        byId.get(tab.params.agentId);
      const id = ref ? agentRowId(ref) : tab.id;
      const key = tabKey(source, id);
      if (ref) {
        aliases.set(tabKey(source, tab.id), { tab: id, key, row: ref.key });
      }
      if (!native.has(key) || tab.id === state.focusedTabId) {
        native.set(key, tab);
        entries.set(id, tab);
      }
    }
  }
  // Native panels take precedence. Rows discovered without a tab never
  // touch the device layout until the user clicks one.
  if (host && children) for (const [source, refs] of agents) {
    const entries = rows.get(source) ?? new Map<string, PluginLayoutTab>();
    const open = new Set([...entries.values()]
      .filter((tab) => tab.panelId === "paseo/subagent")
      .map(({ params }) => JSON.stringify([params.parentAgentId, params.subagentId])));
    for (const ref of refs) {
      if (ref.hostId !== host) continue;
      for (const child of children.get(ref.id) ?? []) {
        const identity = JSON.stringify([ref.id, child.id]);
        if (open.has(identity)) continue;
        const id = "provider-child:" + identity;
        const tab: PluginLayoutTab = {
          id, panelId: "paseo/subagent", paneId: null,
          params: { parentAgentId: ref.id, subagentId: child.id },
          title: child.title, modified: false, locations: ["workspace"],
        };
        entries.set(id, tab);
        native.set(tabKey(source, id), tab);
        rows.set(source, entries);
      }
    }
  }
  return { native, aliases, rows, legacyPanel };
}

type SavedTabData = {
  tabOrder: Record<string, string[]>;
  labels: Record<string, string>;
  tones: Record<string, string>;
  icons: Record<string, string>;
};

// Resolve old keys only with a positive match. An offline workspace is not deleted.
export function migrateTabs<T extends SavedTabData>(
  prefs: T,
  aliases: ReadonlyMap<string, TabAlias>,
): T {
  let next = prefs;
  const update = (patch: Partial<SavedTabData>) => {
    next = { ...next, ...patch };
  };

  for (const field of ["labels", "icons", "tones"] as const) {
    const values = { ...prefs[field] };
    let changed = false;
    for (const old of Object.keys(values)) {
      const alias = aliases.get(old);
      if (!alias) continue;
      values[alias.row] ??= values[old];
      delete values[old];
      changed = true;
    }
    if (changed) update({ [field]: values });
  }

  for (const [workspace, order] of Object.entries(prefs.tabOrder)) {
    if (order.some((key) => aliases.has(key))) {
      const keys = order.map((key) => aliases.get(key)?.key ?? key);
      update({
        tabOrder: { ...next.tabOrder, [workspace]: [...new Set(keys)] },
      });
    }
  }

  return next;
}
