import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activity,
  unreadChat,
  chatStatus,
  highestStatus,
} from "../../client/core/attention.ts";
import {
  resolveWorkspaceRows,
  agentTab,
  indexFamilies,
  followParents,
} from "../../client/core/rows.ts";
import { prefsSchema } from "../../client/core/preferences-model.ts";
import { agentRowId, tabKey } from "../../client/core/keys.ts";
import { sortPinnedFirst } from "../../client/core/ordering.ts";

test("chatStatus prioritizes live prompt > permission > error > running > background > finished", () => {
  const ref = { key: "a0", hostId: "h", id: "0" };
  const base = {
    ref,
    requiresAttention: true,
    attentionReason: "finished",
    lastActivityAt: "10",
    status: "running",
    backgroundWork: { count: 1 },
  };
  const emptySeen = new Map();
  assert.equal(
    chatStatus(base, emptySeen, () => true),
    "permission",
  );
  assert.equal(
    chatStatus(
      { ...base, attentionReason: "permission" },
      emptySeen,
      () => false,
    ),
    "permission",
  );
  assert.equal(
    chatStatus({ ...base, attentionReason: "error" }, emptySeen, () => false),
    "error",
  );
  assert.equal(
    chatStatus(base, emptySeen, () => false),
    "running",
  );
  assert.equal(
    chatStatus({ ...base, status: "idle" }, emptySeen, () => false),
    "waiting",
  );
  assert.equal(
    chatStatus(
      { ...base, status: "idle", backgroundWork: { count: 0 } },
      emptySeen,
      () => false,
    ),
    "unread",
  );
  const seen = new Map([[ref.key, activity({ ...base, status: "idle" })]]);
  assert.equal(unreadChat({ ...base, status: "idle" }, seen), false);
  assert.equal(
    chatStatus(
      { ...base, status: "idle", backgroundWork: { count: 0 } },
      seen,
      () => false,
    ),
    undefined,
  );
});

test("highestStatus ranks permission above error above generic attention", () => {
  assert.equal(highestStatus(["unread", "error", "permission"]), "permission");
  assert.equal(highestStatus(["unread", "error"]), "error");
  assert.equal(highestStatus([undefined, "unread"]), "unread");
  assert.equal(highestStatus([undefined]), undefined);
});

test("open files group separately from chats, terminals and Explorer panels", () => {
  const w0 = { key: "w0", hostId: "h", id: "Alpha", kind: "workspace" };
  const a0 = { key: "a0", hostId: "h", id: "0", kind: "agent" };
  const refs = new Map([["w0", w0]]);
  const agentRefs = new Map([[tabKey("w0", agentRowId(a0)), a0]]);
  const layoutRows = new Map([
    [
      "files",
      {
        id: "files",
        panelId: "paseo/files",
        params: {},
        paneId: "main",
        title: "Files",
        modified: false,
        locations: ["workspace"],
      },
    ],
    [
      "changes",
      {
        id: "changes",
        panelId: "paseo/changes",
        params: {},
        paneId: "main",
        title: "Changes",
        modified: false,
        locations: ["workspace"],
      },
    ],
    [
      "new",
      {
        id: "new",
        panelId: "paseo/new_tab",
        params: {},
        paneId: "main",
        title: "New",
        modified: false,
        locations: ["workspace"],
      },
    ],
    [
      "doc",
      {
        id: "doc",
        panelId: "paseo/file",
        params: { path: "README.md" },
        paneId: "main",
        title: "README.md",
        modified: false,
        locations: ["workspace"],
      },
    ],
    [
      "term",
      {
        id: "term",
        panelId: "paseo/terminal",
        params: {},
        paneId: "main",
        title: "Shell",
        modified: false,
        locations: ["workspace"],
      },
    ],
    [
      "unavail",
      {
        id: "unavail",
        panelId: "removed/panel",
        params: {},
        paneId: "main",
        title: "Plugin unavailable",
        modified: false,
        locations: ["workspace"],
      },
    ],
    [
      "sub",
      {
        id: "sub",
        panelId: "paseo/subagent",
        params: { parentAgentId: "0" },
        paneId: "main",
        title: "Worker",
        modified: false,
        locations: ["workspace"],
      },
    ],
    [agentRowId(a0), agentTab(a0)],
  ]);

  // Default desktop: chats and subagents only.
  const defaultDesktop = resolveWorkspaceRows({
    reference: w0,
    compact: false,
    prefs: prefsSchema.parse({}),
    refs,
    layoutRows,
    native: new Map(),
    agentRefs,
    workspaceAgents: [a0],
  });
  assert.deepEqual(
    defaultDesktop.rows.map((r) => r.tab.id),
    ["sub", agentRowId(a0)],
  );

  assert.deepEqual(defaultDesktop.files, []);

  // Desktop with Show other tabs on (still hides built-in Files and Changes).
  const otherTabsDesktop = resolveWorkspaceRows({
    reference: w0,
    compact: false,
    prefs: prefsSchema.parse({ showOtherTabs: true }),
    refs,
    layoutRows,
    native: new Map(),
    agentRefs,
    workspaceAgents: [a0],
  });
  assert.deepEqual(
    otherTabsDesktop.rows.map((r) => r.tab.id),
    ["new", "term", "unavail", "sub", agentRowId(a0)],
  );

  assert.deepEqual(otherTabsDesktop.files.map((r) => r.tab.id), ["doc"]);
  assert.ok(!otherTabsDesktop.tabKeys.includes(tabKey("w0", "doc")));

  // Old switches cannot bring back Files or Changes.
  const allDesktop = resolveWorkspaceRows({
    reference: w0,
    compact: false,
    prefs: prefsSchema.parse({
      showOtherTabs: true,
      showFilesAndChanges: true,
    }),
    refs,
    layoutRows,
    native: new Map(),
    agentRefs,
    workspaceAgents: [a0],
  });
  assert.equal(allDesktop.rows.length, 5);
  assert.equal(allDesktop.files.length, 1);

  // Phone default: chats and subagents only.
  const phoneDefault = resolveWorkspaceRows({
    reference: w0,
    compact: true,
    prefs: prefsSchema.parse({ showFilesAndChanges: true }),
    refs,
    layoutRows,
    native: new Map(),
    agentRefs,
    workspaceAgents: [a0],
  });
  assert.deepEqual(
    phoneDefault.rows.map((r) => r.tab.id),
    ["sub", agentRowId(a0)],
  );

  // Phone with Show other tabs on still hides built-in Files, Changes, and new_tab.
  const phoneOther = resolveWorkspaceRows({
    reference: w0,
    compact: true,
    prefs: prefsSchema.parse({
      showOtherTabs: true,
      showFilesAndChanges: true,
    }),
    refs,
    layoutRows,
    native: new Map(),
    agentRefs,
    workspaceAgents: [a0],
  });
  assert.deepEqual(
    phoneOther.rows.map((r) => r.tab.id),
    ["term", "unavail", "sub", agentRowId(a0)],
  );
  assert.deepEqual(phoneOther.files.map((r) => r.tab.id), ["doc"]);
});

test("resolveWorkspaceRows drops open tabs of chats archived on another device", () => {
  const w0 = { key: "w0", hostId: "h", id: "Alpha", kind: "workspace" };
  const w1 = { key: "w1", hostId: "h", id: "Beta", kind: "workspace" };
  const live = { key: "a0", hostId: "h", id: "0", kind: "agent" };
  const gone = { key: "a1", hostId: "h", id: "1", kind: "agent" };
  const tabs = new Map([live, gone].map((a) => [agentRowId(a), agentTab(a)]));
  const input = {
    compact: true,
    refs: new Map([
      ["w0", w0],
      ["w1", w1],
    ]),
    native: new Map([...tabs].map(([id, tab]) => [tabKey("w0", id), tab])),
    agentRefs: new Map([[tabKey("w0", agentRowId(live)), live]]),
  };
  const ids = (extra) =>
    resolveWorkspaceRows({ ...input, ...extra }).rows.map((r) => r.tab.id);

  assert.deepEqual(
    ids({
      reference: w0,
      prefs: prefsSchema.parse({}),
      layoutRows: tabs,
      workspaceAgents: [live],
    }),
    [agentRowId(live)],
  );
  // The same goes for a chat that was moved to another workspace.
  const links = [live, gone].map((a) => ({
    source: "w0",
    tab: agentRowId(a),
    dest: "w1",
  }));
  assert.deepEqual(
    ids({
      reference: w1,
      prefs: prefsSchema.parse({}),
      placements: links,
      layoutRows: undefined,
      workspaceAgents: [],
    }),
    [agentRowId(live)],
  );
});

test("sortPinnedFirst keeps pinned workspaces first while preserving relative order", () => {
  const items = [{ key: "a" }, { key: "b" }, { key: "c" }, { key: "d" }];
  const sorted = sortPinnedFirst(items, new Set(["c", "a"]));
  assert.deepEqual(
    sorted.map((item) => item.key),
    ["a", "c", "b", "d"],
  );
});

test("children follow their parent during transfer, including nested children and native panels", () => {
  const parent = { key: "p", id: "0" },
    child = { key: "c", id: "1" },
    nested = { key: "g", id: "2" };
  const families = indexFamilies(
    new Map([["one", [parent, child, nested]]]),
    new Map([
      [
        "one",
        new Map([
          [
            "panel",
            { panelId: "paseo/subagent", params: { parentAgentId: "1" } },
          ],
        ]),
      ],
    ]),
    new Map([
      ["c", "p"],
      ["g", "c"],
    ]),
  );
  const link = { source: "one", tab: agentRowId(parent), dest: "two" };
  const refs = new Map([
    ["one", { hostId: "host" }],
    ["two", { hostId: "host" }],
  ]);
  const display = followParents([link], families, refs);
  assert.deepEqual(
    display.map((x) => x.dest),
    ["two", "two", "two", "two"],
  );
  assert.deepEqual(followParents([], families, refs), []);
});
