import React from "react";
import { createRoot } from "react-dom/client";
import contribute from "../index.client.tsx";
import { PluginClientStateProvider } from "sdk/client-state.js";
import { PluginWorkspaceLayoutProvider } from "sdk/workspace-layout.js";
import { MockToastHost } from "./mock.jsx";
window.metrics = { subscriptions: 0, opens: 0, focus: 0, route: 0, reads: 0 };
let workspaces = ["Alpha", "Beta", "Gamma"].map((name, i) => ({
  id: name,
  name,
  hostId: "host",
  ref: { key: "w" + i, hostId: "host", id: name, kind: "workspace" },
  project: { key: i < 2 ? "P" : "Q" },
  projectDisplayName: i < 2 ? "Projects" : "Experiments",
  indicator: "running",
  directory: "/home/" + name,
  branch: i === 0 ? "release" : null,
  pinnedAt: null,
}));
const layouts = Object.fromEntries(
  workspaces.map(({ id }, i) => {
    const updates = new Set();

    let state = {
      panes: [{ id: "main", kind: "main" }],
      tabs: [
        {
          id: "tab" + i,
          title: ["Plan the release", "Review changes", "New task"][i],
          panelId: "paseo/agent",
          paneId: "main",
          locations: ["workspace", "explorer"],
          params: { agentId: i.toString() },
        },
      ],
      focusedTabId: "tab" + i,
    };
    if (!i)
      state.tabs.push({
        id: "read",
        title: "README.md",
        panelId: "paseo/file",
        params: { path: "README.md" },
      });
    function publish(changes) {
      state = { ...state, ...changes };
      for (const fn of updates) fn();
    }
    return [
      id,
      {
        get: () => {
          window.metrics.reads++;
          return state;
        },
        move: () => {
          throw Error("Unexpected pane move");
        },
        close: (tab) => {
          const target = state.tabs.find((entry) => entry.id === tab);
          if (target?.panelId === "paseo/subagent") {
            publish({ tabs: state.tabs.filter((entry) => entry !== target) });
            return;
          }
          if (target?.panelId !== "paseo/file")
            throw Error("Unexpected tab close");
          window.closedFile = [id, tab];
          if (!target.modified)
            publish({ tabs: state.tabs.filter((entry) => entry !== target) });
        },
        open: (target, options) => {
          if (target.panelId === "paseo/subagent") {
            window.openedChild = target;
            publish({ tabs: [...state.tabs, { ...target, id: "real-child", title: "Spawned" }] });
            return;
          }
          if (target.panelId !== "paseo/files")
            throw Error("Unexpected tab copy");
          window.revealedFile = [id, target, options];
        },
        explorer: { show: () => (window.explorer = id) },
        available: (online) =>
          publish({ panes: online ? [{ id: "main", kind: "main" }] : [] }),
        setPanes: (panes) => publish({ panes }),
        removeTab: (id) => {
          publish({ tabs: state.tabs.filter((tab) => tab.id !== id) });
        },
        publish: (tab) => {
          publish({ tabs: [...state.tabs, tab] });
        },
        subscribe: (fn) => {
          updates.add(fn);
          window.metrics.subscriptions++;
          return () => {
            updates.delete(fn);
            window.metrics.subscriptions--;
          };
        },
        focus: (t) => {
          window.metrics.focus++;
          window.focused = t;
          publish({ focusedTabId: t });
        },
      },
    ];
  }),
);
let agents = ["claude", "codex", "pi"].map((provider, i) => ({
  provider,
  title: ["First", "Second", "Third"][i],
  model: ["claude-sonnet-test", "gpt-test", "test/model"][i],
  cwd: workspaces[i].directory + "/src",
  workspace: workspaces[i].ref,
  hostId: "host",
  ref: { key: "a" + i, hostId: "host", id: String(i) },
  lastActivityAt: "1",
  requiresAttention: !i,
  attentionReason: "finished",
}));
if (window.unsupportedProvider) agents[1].provider = "antigravity";
window.layouts = layouts;
if (window.phone) {
  for (const layout of Object.values(layouts)) {
    for (const panel of ["files", "changes", "new_tab"]) {
      layout.publish({
        id: panel,
        panelId: "paseo/" + panel,
        title: panel,
        params: {},
      });
    }
  }
  layouts.Beta.get().tabs = layouts.Beta.get().tabs.filter(
    (t) => t.panelId !== "paseo/agent",
  );
  layouts.Gamma.publish({
    id: "shell",
    panelId: "paseo/terminal",
    title: "Shell",
    params: {},
  });
}
if (window.multiHost) {
  for (const i of [1, 2]) {
    // The plugin host has no layout for a workspace on another server.
    const unavailable = {
      panes: [],
      tabs: [],
      focusedPaneId: null,
      focusedTabId: null,
    };
    layouts[workspaces[i].id].get = () => unavailable;
    workspaces[i].hostId =
      workspaces[i].ref.hostId =
      agents[i].ref.hostId =
      agents[i].hostId =
        "remote";
  }
}
const listeners = new Set();
window.suggestTitle = async ({ agent, targets }) => {
  window.sentTargets = targets;
  window.suggestions = (window.suggestions || 0) + 1;
  if (window.holdSuggestion)
    await new Promise((done) => (window.finishSuggestion = done));
  if (window.failSuggestion) return { error: "Model unavailable." };
  return {
    current: agents.find((a) => a.ref.id === agent).title,
    suggestion: "Garden planning",
  };
};
window.renameChat = async ({ agent, name, host, expected }) => {
  if (
    expected !== undefined &&
    (window.staleTitle ||
      agents.find((a) => a.ref.id === agent).title !== expected)
  )
    return { saved: false };
  window.expectedTitle = expected;
  if (host !== "host") throw Error("Wrong host");
  if (window.holdRename)
    await new Promise((done) => (window.finishRename = done));
  agents = agents.map((a) => (a.ref.id === agent ? { ...a, title: name } : a));
  window.renamedChat = [agent, name];
  listeners.forEach((fn) => fn());
  return { saved: true };
};
window.child = () => {
  agents = agents.map((a, i) =>
    i === 1
      ? {
          ...a,
          parentAgent: agents[0].ref,
          workspace: agents[0].workspace,
          requiresAttention: true,
          attentionReason: "permission",
        }
      : a,
  );
  listeners.forEach((fn) => fn());
};
window.work = (id, status, count = 0) => {
  agents = agents.map((a, i) =>
    i === id
      ? { ...a, status, backgroundWork: { count }, requiresAttention: false }
      : a,
  );
  listeners.forEach((fn) => fn());
};
// Paseo archives the chat, imports it elsewhere, then lists it there.
window.moveCalls = [];
window.moveChat = async (request) => {
  window.moveCalls.push(request);
  if (window.moveOffline) throw Error("Plugin has no server part");
  const answer = window.moveAnswer?.(request);
  if (answer) return answer;
  const index = agents.findIndex((a) => a.ref.id === request.agent);
  const agent = agents[index];
  const dest = workspaces.find((w) => w.id === request.dest);
  if (agent.workspace.id === dest.id) return { status: "moved" };
  if (agent.status === "running")
    return {
      status: "wait",
      message: "It is still running.",
      title: agent.title,
    };
  if (agent.requiresAttention && !(request.read >= agent.lastActivityAt))
    return {
      status: "wait",
      message: "It has a reply you have not read.",
      title: agent.title,
    };
  const publish = (next) => {
    agents = next;
    listeners.forEach((fn) => fn());
  };
  publish(agents.filter((a) => a !== agent));
  if (window.holdMove) await new Promise((done) => (window.finishMove = done));
  if (window.failMove) {
    publish(agents.toSpliced(index, 0, agent));
    return {
      status: "failed",
      message: "Paseo could not move it. It is where it was.",
    };
  }
  publish(agents.toSpliced(index, 0, { ...agent, workspace: dest.ref }));
  return { status: "moved" };
};
window.owner = (id) =>
  agents.find((a) => a.ref.id === String(id))?.workspace.id ?? null;
window.clearReply = () => {
  agents = agents.map((a) => ({ ...a, requiresAttention: false }));
  listeners.forEach((fn) => fn());
};
window.reply = (id, reason = "finished") => {
  agents = agents.map((a, i) =>
    i === id
      ? {
          ...a,
          lastActivityAt: String(Number(a.lastActivityAt) + 1),
          requiresAttention: true,
          attentionReason: reason,
        }
      : a,
  );
  listeners.forEach((fn) => fn());
};
window.hiddenReply = () => {
  agents = [
    ...agents,
    {
      ...agents[0],
      ref: { id: "3", hostId: "host", key: "a3" },
      title: "Hidden reply",
      lastActivityAt: "7",
      requiresAttention: true,
      attentionReason: "finished",
    },
  ];
  listeners.forEach((fn) => fn());
};
window.created = [];
window.testHost = (host) => ({
  agents: {
    list: async ({ signal }) => ({
      subscription: {
        subscribe(observer) {
          observer.snapshot({ entries: [], pageInfo: {} });
          window.promptFor = (id, waiting) => {
            if (!signal.aborted)
              observer.update({
                type: "agent_update",
                payload: {
                  kind: "upsert",
                  agent: {
                    id: String(id),
                    pendingPermissions: waiting ? [{}] : [],
                  },
                },
              });
          };
        },
        release: async () => {},
      },
    }),
  },
  config: {
    get: async () => ({
      config: {
        agentProfiles: window.noProfiles
          ? []
          : [
              {
                id: "neon",
                name: "Gemini Neon",
                provider: "antigravity",
                model: "gemini-4-neon",
                modeId: "auto",
              },
              {
                id: "astra",
                name: "Astra",
                provider: "codex",
                model: "gpt-6.3-astra",
              },
            ],
      },
    }),
  },
  workspaces: {
    ref: (id) => ({
      agents: {
        create: async (request) => {
          window.created.push({ host, id, request });
          if (window.rejectCreation) throw Error("Unavailable");
          const ref = { key: "a3", id: "3", hostId: host };
          setTimeout(() => {
            agents = [
              ...agents,
              {
                ...agents[1],
                ref,
                workspace: workspaces.find((w) => w.id === id).ref,
                title: "Blank chat",
              },
            ];
            listeners.forEach((fn) => fn());
          }, 100);
          return { id: ref.id };
        },
      },
    }),
  },
});
window.archived = [];
window.titles = [];
window.workspaceArchiveCalls = 0;

const projects = [
  {
    ref: { key: "P", hostId: "host", id: "P", kind: "project" },
    hostId: "host",
    displayName: "Projects",
    rootPath: "/home/projects",
    kind: "git",
    iconRevision: null,
  },
  {
    ref: { key: "Q", hostId: "host", id: "Q", kind: "project" },
    hostId: "host",
    displayName: "Experiments",
    rootPath: "/home/experiments",
    kind: "git",
    iconRevision: null,
  },
];

if (window.emptyProject)
  projects.push({
    ...projects[0],
    ref: { ...projects[0].ref, key: "Z", id: "Z" },
    displayName: "Empty",
  });
window.disappear = () => {
  workspaces = workspaces.slice(1);
  agents = agents.slice(1);
  listeners.forEach((fn) => fn());
};
const src = {
  subscribe: (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  getSnapshot: () => ({
    workspaces,
    agents,
    projects: window.hostStatus ? [] : projects,
    terminals: [],
  }),
  // Paseo's sidebar spans every host, so a bare ID never resolves there.
  getAgent: (r) =>
    typeof r === "string"
      ? null
      : (agents.find((a) => a.ref.id === r.id) ?? null),
  getProject: (r) => projects.find((p) => p.ref.key === (r?.key ?? r)) ?? null,
  getWorkspace: (r) =>
    typeof r === "string"
      ? null
      : (workspaces.find((w) => w.id === r.id) ?? null),
};
if (window.chatsWithoutTabs) {
  agents[1].workspace = agents[0].workspace;
  layouts.Alpha.get().tabs = [];
  layouts.Beta.get().tabs = [];
}
if (window.existingExplorer) layouts.Beta.get().tabs[0].paneId = "side";
window.pane = (id) =>
  layouts[id].get().tabs.find((t) => t.panelId === "paseo/agent")?.paneId;
window.views = (id) =>
  layouts[id].get().tabs.filter((t) => t.panelId === "paseo-tree/conversation")
    .length;
if (window.hostStatus) workspaces = agents = [];
let App, Settings, open;
contribute({
  addTimelineRenderer: (v) => (window.note = v),
  addSettingsScreen: (v) => (Settings = v.Component),
  openSettings: (id) => open(id),
  paseo: {
    hosts: { list: async () => ({ self: { serverId: "host" } }) },
    projects: {
      ref: (ref) => ({
        createWorkspace: async (data) => {
          window.folder = [ref.id, data];
        },
      }),
    },
    agents: {
      ref: (ref) => ({
        refresh: async () => ({
          agent: {
            ...agents.find((a) => a.ref.key === ref.key),
            pendingPermissions: [],
          },
        }),
        queue: { list: async () => ({ items: window.queued ? [{}] : [] }) },
        archive: async () => {
          if (window.rejectArchive) throw Error("Archive blocked");
          if (window.holdArchive)
            await new Promise((done) => (window.finishArchive = done));
          window.archived.push(ref.id);
          return { archivedAt: "2026-12-21" };
        },
      }),
    },
    workspaces: {
      ref: (ref) => ({
        setTitle: async (title) => {
          if (window.rejectTitle) throw Error("Host disconnected");
          window.titles.push([ref.id, title]);
          workspaces = workspaces.map((w) =>
            w.ref.key === ref.key ? { ...w, title } : w,
          );
          listeners.forEach((fn) => fn());
          return { title };
        },
        setPinned: async (pinned) => {
          const pinnedAt = pinned ? "2026-12-21" : null;
          workspaces = workspaces.map((w) =>
            w.ref.key === ref.key ? { ...w, pinnedAt } : w,
          );
          listeners.forEach((fn) => fn());
          return { pinnedAt };
        },
        archive: async () => {
          window.workspaceArchiveCalls++;
          if (window.runningWarning)
            return {
              archivedAt: null,
              warnings: [
                {
                  code: "agents.running",
                  params: { count: 1 },
                  message: "1 agent is still running and will be stopped.",
                },
              ],
            };
          if (window.allowWorkspaceArchive) return { archivedAt: "2026-12-21" };
          return { archivedAt: null, error: "Workspace blocked" };
        },
      }),
    },
  },
  workspaceLayout: (id) => layouts[id],
  addSidebarView: (v) => (App = v.Component),
  addCommandCenterItem: () => {},
  sidebarView: { selectDefault: () => (window.defaultSelected = true) },
});
const theme = {
  colors: {
    statusSuccess: "#35c264",
    statusWarning: "#db932e",
    border: "#3e4452",
    statusDanger: "#f7796d",
    surface0: "#2E3440",
    surface1: "#383e49",
    surface2: "#434c5e",
    accent: "#88c0d0",
    accentForeground: "#2e3440",
    foreground: "#eceff4",
    foregroundMuted: "#aeb7c8",
    ...window.themeColors,
  },
};
function Shell() {
  const [active, setActive] = React.useState({
    workspace: { key: "w1", hostId: "host", id: "Beta", kind: "workspace" },
    agent: null,
  });
  const layoutStore = layouts[active.workspace.id];
  const layout = React.useSyncExternalStore(
    layoutStore.subscribe,
    layoutStore.get,
  );
  // Paseo stops reporting an agent as active once its native tab loses focus.
  const agentTab = layout.tabs.find(
    (t) => t.panelId === "paseo/agent" && t.params.agentId === active.agent?.id,
  );
  const current =
    agentTab && agentTab.id !== layout.focusedTabId
      ? { ...active, agent: null }
      : active;
  const [screen, set] = React.useState("");
  const [epoch, reset] = React.useState(0);
  window.remount = () => reset((n) => n + 1);
  const form = {
    platform: window.phone ? "android" : "web",
    compact: !!window.phone || !!window.compactWeb,
  };
  open = set;
  if (screen === "appearance")
    return (
      <div>
        <button aria-label="Back" onClick={() => set("")}>
          Back
        </button>
        <Settings theme={theme} layout={form} />
      </div>
    );
  return (
    <>
      <App
        key={epoch}
        active={current}
        layout={form}
        dismiss={() => (window.dismissed = true)}
        theme={theme}
        navigation={{
          openProject: (ref) => (window.openedProject = ref),
          // Paseo routes to the chat's own workspace and focuses its native tab.
          openAgent: (r) => {
            const { workspace } = agents.find((a) => a.ref.id === r.id);
            const layout = layouts[workspace.id];
            const tab = layout
              .get()
              .tabs.find(
                (t) => t.panelId === "paseo/agent" && t.params.agentId === r.id,
              );
            window.openedAgent = r.id;
            window.opened = workspace.id;
            if (tab) layout.focus(tab.id);
            setActive({ workspace, agent: r });
          },
          openWorkspace: (w) => {
            window.metrics.route++;
            window.opened = w.id;
            setActive({ workspace: w, agent: null });
          },
        }}
      />
      <MockToastHost />
    </>
  );
}
createRoot(document.getElementById("root")).render(
  <PluginClientStateProvider source={src}>
    <PluginWorkspaceLayoutProvider source={{ layout: (id) => layouts[id] }}>
      {window.noteData ? (
        <window.note.Component
          theme={theme}
          item={{
            type: "plugin",
            kind: window.note.kind,
            version: window.note.version,
            data: window.note.schema.parse(window.noteData),
          }}
        />
      ) : (
        <Shell />
      )}
    </PluginWorkspaceLayoutProvider>
  </PluginClientStateProvider>,
);
