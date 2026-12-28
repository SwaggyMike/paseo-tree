import type {
  AgentRef,
  PluginClientContext,
  PluginSidebarViewProps,
  ProjectRef,
  WorkspaceRef,
} from "@getpaseo/plugin/client";
import { readUpTo, type AttentionRecord } from "../../core/attention";
import type { indexTabs } from "../../core/layout-model";
import { tabKey } from "../../core/keys";
import { place, ordered } from "../../core/ordering";

import type { Prefs, Save } from "../../core/preferences-model";
import {
  resolveWorkspaceRows,
  type Placement,
  type Families,
} from "../../core/rows";
import type { useLayouts } from "../../host/layouts";
import type { useChatTransfers } from "./ChatTransfers";
import type { TreeUiStore } from "./TreeUiStore";
import type { Dnd, DragItem } from "../gestures/DragWeb";

export type Selection = Extract<DragItem, { kind: "tab" }>;
export type PendingMove = {
  item: Selection;
  destination: string;
  agent: string;
  anchor?: string;
  after: boolean;
};
export type RecentMove = {
  item: Selection;
  dest: WorkspaceRef;
  home: WorkspaceRef;
};
export type ProjectGroup = {
  key: string;
  title: string | null;
  items: WorkspaceRef[];
  host?: string;
};

export type TreeContextValue = PluginSidebarViewProps & {
  client: PluginClientContext;
  projects: ProjectGroup[];
  pinned: ReadonlySet<string>;
  projectRefs: ReadonlyMap<string, ProjectRef>;
  prefs: Prefs;
  save: Save;
  organize: (
    patch: Partial<Pick<Prefs, "groups" | "parents" | "order">>,
  ) => Promise<boolean>;
  rename: (input: {
    host: string;
    agent: string;
    expected?: string | null;
    name: string;
  }) => Promise<{ saved: boolean }>;
  families: Families;
  layouts: ReturnType<typeof useLayouts>;
  native: ReturnType<typeof indexTabs>["native"];
  rows: ReturnType<typeof indexTabs>["rows"];
  placements: Placement[];
  archiveChild: (parent: string, child: string) => Promise<void>;
  localHost?: string;
  canMove: boolean;
  confirmMove: (move: PendingMove) => void;
  checkWorkspace: (input: {
    workspace: string;
  }) => Promise<{ pending: boolean }>;
  refs: Map<string, WorkspaceRef>;
  drag: Dnd;
  moveWorkspace: (
    id: string,
    project: string,
    anchor?: string,
    after?: boolean,
  ) => void;
  homes: Map<string, string>;
  // DOM features: tree roles, drag and drop, popovers.
  web: boolean;
  // Finger-sized targets and action sheets instead of hover and popovers.
  touch: boolean;
  // Holds the Tab stop until the user focuses another row.
  firstRow: string | undefined;
  newChat: (workspace: WorkspaceRef, name: string) => void;
  recentMove: string | null;
  recentHome: WorkspaceRef | undefined;
  transfers: ReturnType<typeof useChatTransfers>;
  showMove: (move: RecentMove) => void;
  agentRefs: ReadonlyMap<string, AgentRef>;
  byWorkspace: Map<string, readonly AgentRef[]>;
  markViewed: (record: AttentionRecord) => void;
  seen: Map<string, string>;
  ui: TreeUiStore;
  selection: Selection | null;
  choose: (selection: Selection | null) => void;
  // Persistent actionable banner (retryable errors, move selection prompt)
  report: (message: string) => void;
  // Transient user feedback (routed through Paseo useToast)
  notify: (message: string, isError?: boolean) => void;
};

export function workspaceRows(
  ctx: TreeContextValue,
  reference: WorkspaceRef,
  folded = false,
) {
  return resolveWorkspaceRows({
    folded,
    reference,
    compact: ctx.layout.compact,
    prefs: ctx.prefs,
    placements: ctx.placements,
    refs: ctx.refs,
    layoutRows: ctx.rows.get(reference.key),
    native: ctx.native,
    agentRefs: ctx.agentRefs,
    workspaceAgents: ctx.byWorkspace.get(reference.key),
  });
}

export function foldKey(ctx: TreeContextValue, key: string) {
  const { closed } = ctx.prefs;
  ctx.save({
    closed: closed.includes(key)
      ? closed.filter((entry) => entry !== key)
      : [...closed, key],
  });
}

export function directions(
  keys: readonly string[],
  key: string,
  move: (to: string, after: boolean) => void,
) {
  const index = keys.indexOf(key);
  return {
    up: index > 0 ? () => move(keys[index - 1], false) : undefined,
    down:
      index >= 0 && index < keys.length - 1
        ? () => move(keys[index + 1], true)
        : undefined,
  };
}

function onScreen(ctx: TreeContextValue, ref: AgentRef): boolean {
  if (ctx.active.agent?.key === ref.key) return true;
  const { workspace } = ctx.active;
  const state = workspace && ctx.layouts.get(workspace.key);
  const tab = state?.tabs.find((entry) => entry.id === state.focusedTabId);
  return (
    workspace?.hostId === ref.hostId &&
    tab?.panelId === "paseo/agent" &&
    tab.params.agentId === ref.id
  );
}

// Tab order with a row placed in `dest`, which is unfolded to show it.
function placeRow(
  current: Prefs,
  dest: string,
  keys: readonly string[],
  moving: string,
  anchor?: string,
  after?: boolean,
) {
  const order = current.tabOrder[dest] ?? [];
  const siblings = ordered(
    [...new Set([...keys, ...order])].map((key) => ({ key })),
    order,
  ).map((row) => row.key);
  return {
    tabOrder: {
      ...current.tabOrder,
      [dest]: place(siblings, moving, anchor, after),
    },
    closed: current.closed.filter((key) => key !== dest),
  };
}

export function moveHere(
  ctx: TreeContextValue,
  item: Selection,
  dest: WorkspaceRef,
  keys: readonly string[],
  anchor?: string,
  after = false,
  confirmedAgent?: string,
) {
  const source = ctx.refs.get(item.source);
  const moving = tabKey(item.source, item.tab);
  const native = ctx.native.get(moving);
  const ref = ctx.agentRefs.get(moving);
  if (ctx.families.has(moving) || native?.panelId === "paseo/subagent") {
    ctx.choose(null);
    ctx.notify("This chat stays with the chat that started it.");
    return;
  }
  if (!source || (!native && !ref)) {
    ctx.choose(null);
    ctx.notify("This chat or tab is no longer available.", true);
    return;
  }
  if (source.hostId !== dest.hostId) {
    ctx.notify("Choose a destination on the same host.", true);
    return;
  }
  if (
    item.origin !== dest.key &&
    (!ctx.layouts.has(source.key) || !ctx.layouts.has(dest.key))
  ) {
    ctx.notify(
      "Paseo hasn't made both workspace layouts available. No move was saved.",
      true,
    );
    return;
  }

  const changing = item.origin !== dest.key;

  if (ref && ctx.transfers.active.has(ref.key)) {
    ctx.choose(null);
    ctx.notify("This chat is still moving.", true);
    return;
  }
  ctx.choose(null);
  if (!changing) {
    ctx.save((current) =>
      placeRow(current, dest.key, keys, moving, anchor, after),
    );
    return;
  }
  if (!ref || source.hostId !== ctx.localHost) {
    ctx.notify("Only chats on this host can move between workspaces.", true);
    return;
  }
  if (!ctx.canMove) {
    ctx.notify("This host doesn’t support chat moves.", true);
    return;
  }
  if (confirmedAgent !== undefined && ref.key !== confirmedAgent) {
    ctx.notify("This chat changed. Try moving it again.", true);
    return;
  }
  if (!ctx.prefs.allowChatMoves && !confirmedAgent) {
    ctx.confirmMove({
      item,
      destination: dest.key,
      agent: ref.key,
      anchor,
      after,
    });
    return;
  }
  const name = item.label || "The chat";
  void ctx.transfers
    .start({
      ref,
      tab: item.tab,
      source: source.key,
      dest: dest.key,
      sourceId: source.id,
      destId: dest.id,
      read: readUpTo(ctx.seen.get(ref.key)),
      label: item.label,
      provider: item.provider,
      open: onScreen(ctx, ref),
    })
    .then(({ status, message = "" }) => {
      if (status === "moved") {
        ctx.save((current) => {
          const patch = placeRow(
            current,
            dest.key,
            keys,
            tabKey(dest.key, item.tab),
            anchor,
            after,
          );
          if (patch.tabOrder[source.key])
            patch.tabOrder[source.key] = patch.tabOrder[source.key].filter(
              (key) => key !== moving,
            );
          return patch;
        });
        ctx.showMove({
          item: { ...item, source: dest.key, origin: dest.key },
          dest,
          home: source,
        });
        if (message) ctx.notify(name + ". " + message, true);
        return;
      }
      const reason = message.startsWith("It ")
        ? name + message.slice(2)
        : name + ". " + message;
      if (status === "review") ctx.report(reason);
      else ctx.notify(reason, true);
    });
}
