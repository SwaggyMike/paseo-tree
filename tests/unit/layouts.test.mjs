import { test } from "node:test";
import assert from "node:assert/strict";
import { indexTabs, migrateTabs } from "../../client/core/layout-model.ts";
import { CHAT_PANEL, agentRowId, tabKey } from "../../client/core/keys.ts";

test("indexTabs maps agent tabs to stable agentRowId, prefers focused tab, and skips CHAT_PANEL", () => {
  const agent = { key: "a0", hostId: "h", id: "0", kind: "agent" };
  const layouts = new Map([
    [
      "w0",
      {
        panes: [{ id: "main", kind: "main" }],
        focusedPaneId: "main",
        focusedTabId: "t2",
        explorer: { visible: false },
        tabs: [
          {
            id: "t1",
            panelId: "paseo/agent",
            params: { agentId: "0" },
            paneId: "main",
            title: "First",
            modified: false,
            locations: ["workspace"],
          },
          {
            id: "t2",
            panelId: "paseo/agent",
            params: { agentId: "0" },
            paneId: "main",
            title: "Focused duplicate",
            modified: false,
            locations: ["workspace"],
          },
          {
            id: "plugin-tab",
            panelId: CHAT_PANEL,
            params: { chatId: "9", origin: "w1", label: "Moved" },
            paneId: "main",
            title: "Moved",
            modified: false,
            locations: ["workspace"],
          },
          {
            id: "file1",
            panelId: "paseo/file",
            params: { path: "README.md" },
            paneId: "main",
            title: "README.md",
            modified: false,
            locations: ["workspace"],
          },
        ],
      },
    ],
  ]);
  const agents = new Map([["w0", [agent]]]);
  const { native, aliases, rows, legacyPanel } = indexTabs(layouts, agents);
  assert.equal(legacyPanel, true);
  const stable = agentRowId(agent);
  assert.equal(native.get(tabKey("w0", stable))?.id, "t2");
  assert.equal(rows.get("w0")?.has("plugin-tab"), false);
  assert.equal(rows.get("w0")?.get("file1")?.title, "README.md");
  assert.deepEqual(aliases.get(tabKey("w0", "t1")), {
    tab: stable,
    key: tabKey("w0", stable),
    row: "a0",
  });
});

test("migrateTabs rewrites legacy tab keys, preserves parked metadata, and leaves offline links intact", () => {
  const oldKey = tabKey("w0", "tab0");
  const stable = "agent-ref:a0";
  const stableKey = tabKey("w0", stable);
  const aliases = new Map([
    [oldKey, { tab: stable, key: stableKey, row: "a0" }],
  ]);
  const prefs = {
    labels: { [oldKey]: "Custom", [tabKey("offline", "tab9")]: "Offline" },
    icons: { [oldKey]: "Star" },
    tones: { [oldKey]: "pi" },
    tabOrder: { w1: [oldKey, stableKey, tabKey("w1", "file1")] },
    links: [
      {
        source: "w0",
        tab: "tab0",
        dest: "w1",
        parked: { id: "tab0", pane: "main" },
      },
      { source: "w0", tab: stable, dest: "w1" },
      { source: "offline", tab: "tab9", dest: "w1" },
    ],
  };
  const next = migrateTabs(prefs, aliases);
  assert.deepEqual(next.labels, {
    a0: "Custom",
    [tabKey("offline", "tab9")]: "Offline",
  });
  assert.deepEqual(next.icons, { a0: "Star" });
  assert.deepEqual(next.tones, { a0: "pi" });
  assert.deepEqual(next.tabOrder.w1, [stableKey, tabKey("w1", "file1")]);
  assert.equal(next.links.length, 3);
  assert.deepEqual(next.links[0].parked, { id: "tab0", pane: "main" });
  assert.equal(next.links[2].source, "offline");
  // Idempotent on second call
  assert.equal(migrateTabs(next, aliases), next);
});
