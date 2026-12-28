import { organization, renameChat } from "../../../shared/host";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  useHosts,
  useAgents,
  useRpc,
  useSettings,
  type AgentRef,
  type PluginClientContext,
  type PluginSidebarViewProps,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import {
  activity,
  highestStatus,
  unreadChat,
  type AttentionRecord,
  type Status,
} from "../../core/attention";
import { agentRowId, tabKey } from "../../core/keys";
import { migrateTabs } from "../../core/layout-model";
import {
  insert,
  ordered,
  place,
  regroup,
  sortPinnedFirst,
} from "../../core/ordering";
import { fills } from "../../core/palette";
import { showPending, followParents } from "../../core/rows";
import { useTreeData } from "./useTreeData";
import { usePermissions } from "../../host/permissions";
import { isTouchUi, isWebPlatform } from "../../host/platform";
import { usePreferences } from "../../host/preferences";
import { Loading, Modal, ScrollView, useToast } from "../../host/ui";
import { Action, DialogButtons } from "../../ui/ActionButton";
import type { DragItem } from "../gestures/DragWeb";
import { NewChatModal } from "../new-chat/NewChatModal";
import { ChatMoves } from "./ChatMoves";
import { useChatTransfers } from "./ChatTransfers";
import { checkWorkspace, moveSupport } from "../../../shared/move";
import { RECOVERY_HELP } from "../../core/preferences-model";

import { MoveNotice } from "./MoveTargets";
import { ProjectSection } from "./ProjectSection";
import { HeaderButton } from "./RowControls";
import {
  foldKey,
  moveHere,
  workspaceRows,
  type PendingMove,
  type RecentMove,
  type Selection,
  type TreeContextValue,
} from "./TreeContext";
import { createTreeUiStore } from "./TreeUiStore";
import { VisibleReply } from "./VisibleReply";

// Hold acknowledgments across sidebar remounts while the daemon catches up.
const readByClient = new WeakMap<PluginClientContext, Map<string, string>>();

export function TreeView(
  props: PluginSidebarViewProps & { client: PluginClientContext },
) {
  const preferencesState = usePreferences();
  const settings = preferencesState.state;
  const toast = useToast();
  const shared = useSettings(organization);
  const rename = useRpc(renameChat);
  const [restore, setRestore] = useState<string[] | null>(null);
  const [frozen, freeze] = useState<React.ReactNode>(null);

  const [confirm, setConfirm] = useState<"reset" | "discard" | null>(null);
  const [localHost, setHost] = useState<string>();
  const check = useRpc(checkWorkspace);
  const supportsMoves = useRpc(moveSupport);
  const [canMove, setCanMove] = useState(false);
  const [pendingMove, confirmMove] = useState<PendingMove | null>(null);
  const hosts = useHosts();
  const online = hosts
    .filter((host) => host.status === "online")
    .map((host) => host.serverId)
    .join("\0");
  useEffect(() => {
    setCanMove(false);
    if (!online) return;
    let alive = true;
    void supportsMoves({})
      .then((ok) => {
        if (alive) setCanMove(ok);
      })
      .catch(() => {});
    void props.client.paseo.hosts
      .list()
      .then(({ self }) => {
        if (alive) setHost(self.serverId);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [props.client, online, supportsMoves]);
  const [creating, setCreating] = useState<{
    workspace: WorkspaceRef;
    name: string;
  } | null>(null);
  const [recent, setRecent] = useState<RecentMove | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [notice, setNotice] = useState("");
  const [seen, setSeen] = useState(
    () => readByClient.get(props.client) ?? new Map<string, string>(),
  );
  const ui = useMemo(() => createTreeUiStore(), []);
  const drag = useRef<DragItem | null>(null);

  const transfers = useChatTransfers(props.client);

  useEffect(() => {
    if (!recent) return;
    const timer = setTimeout(() => setRecent(null), 5000);
    return () => clearTimeout(timer);
  }, [recent]);

  function notify(message: string, isError = false) {
    if (isError) toast.error(message);
    else toast.show(message);
  }

  function newChat(workspace: WorkspaceRef, name: string) {
    ui.showPopup("");
    setSelection(null);
    setNotice("");
    setCreating({ workspace, name });
  }

  function choose(nextSelection: Selection | null) {
    setSelection(nextSelection);
    setNotice("");
  }

  const {
    archiveChild,
    groups,
    pinned,
    projectRefs,
    refs,
    homes,
    layouts,
    byWorkspace,
    agentRefs,
    native,
    legacyPanel,
    aliases,
    rows,
    families,
  } = useTreeData(props.client, online ? localHost : undefined, props.active.agent);
  useEffect(() => {
    const item = drag.current;
    if (!frozen || !item) return;
    const exists =
      item.kind === "project"
        ? groups.some((g) => g.key === item.key)
        : refs.has(item.kind === "tab" ? item.source : item.key);
    if (!exists) {
      drag.current = null;
      freeze(null);
    }
  }, [frozen, groups, refs]);

  const local = legacyPanel ? null : preferencesState.values;
  const sharedValues = shared.status === "ready" ? shared.values : undefined;
  const values = useMemo(
    () => (local && sharedValues ? { ...local, ...sharedValues } : local),
    [local, sharedValues],
  );
  const migrated = useMemo(
    () => (values ? migrateTabs(values, aliases) : null),
    [values, aliases],
  );
  const migrating = migrated !== values;

  useEffect(() => {
    if (migrating && migrated && !preferencesState.busy) {
      preferencesState.save((current) => migrateTabs(current, aliases));
    }
  }, [
    migrating,
    migrated,
    preferencesState.busy,
    preferencesState.save,
    aliases,
  ]);

  const sorted = useMemo(
    () =>
      migrated
        ? ordered(regroup(groups, migrated.parents), migrated.groups).map(
            (group) => ({
              ...group,
              items: sortPinnedFirst(
                ordered(group.items, migrated.order[group.key] ?? []),
                pinned,
              ),
            }),
          )
        : [],
    [groups, migrated?.parents, migrated?.groups, migrated?.order, pinned],
  );

  const shown = useMemo(() => {
    const pending = showPending(agentRefs, transfers.active.values());
    return { ...pending, links: followParents(pending.links, families, refs) };
  }, [agentRefs, transfers.active, families, refs]);

  const markViewed = useCallback(
    (record: AttentionRecord) => {
      if (
        !unreadChat(record, seen) ||
        record.attentionReason === "permission"
      ) {
        return;
      }
      const next = new Map(readByClient.get(props.client) ?? seen);
      next.delete(record.ref.key);
      next.set(record.ref.key, activity(record));
      if (next.size > 500) next.delete(next.keys().next().value!);
      readByClient.set(props.client, next);
      setSeen(next);
    },
    [props.client, seen],
  );

  const web = isWebPlatform(props.layout);
  const touch = isTouchUi(props.layout);
  const recentMove =
    recent && !props.layout.compact
      ? tabKey(recent.item.source, recent.item.tab)
      : null;

  const colors = props.theme.colors;

  const confirmation = confirm && (
    <Modal
      open
      title={confirm === "reset" ? "Reset settings?" : "Discard changes?"}
      onOpenChange={(open) => {
        if (!open) setConfirm(null);
      }}
    >
      <Modal.Content>
        <Text style={{ color: colors.foreground }}>
          {confirm === "reset"
            ? "This removes this device’s labels, icons, colors, tab order, expansion and any shortcut recovery records. Back up settings first. Chats and workspaces stay in Paseo."
            : "This removes all unsaved sidebar changes on this device. Completed chat moves stay in Paseo."}
        </Text>
        <DialogButtons
          touch={touch}
          title={confirm === "reset" ? "Reset" : "Discard"}
          colors={colors}
          danger
          cancel={() => setConfirm(null)}
          run={() => {
            if (confirm === "reset") preferencesState.reset();
            else preferencesState.discard();
            setConfirm(null);
          }}
        />
      </Modal.Content>
    </Modal>
  );
  if (legacyPanel || preferencesState.blocked)
    return (
      <View style={styles.errorState}>
        <Text style={{ color: colors.statusWarning }}>{RECOVERY_HELP}</Text>
        <Action
          touch={touch}
          colors={colors}
          title="Use default sidebar"
          run={() => void props.client.sidebarView.selectDefault()}
        />
      </View>
    );
  if (settings.status === "loading") {
    return (
      <View style={styles.loadingState}>
        <Loading />
      </View>
    );
  }

  if (settings.status !== "ready") {
    return (
      <View style={styles.errorState}>
        {confirmation}
        <Text style={{ color: colors.foregroundMuted }}>
          {settings.status === "invalid"
            ? "Your sidebar settings on this device can't be read. Back up settings before resetting."
            : settings.error}
        </Text>
        <View style={styles.errorActions}>
          <Action
            touch={touch}
            title="Retry"
            colors={colors}
            run={preferencesState.retry}
          />
          {settings.status === "invalid" && (
            <Action
              touch={touch}
              title="Reset settings"
              colors={colors}
              danger
              run={() => setConfirm("reset")}
            />
          )}
        </View>
      </View>
    );
  }

  if (!migrated) return null;

  const prefs = migrated;
  const keys = sorted.map((group) => group.key);

  async function organize(
    patch: Partial<Pick<typeof prefs, "groups" | "parents" | "order">>,
  ) {
    if (shared.status !== "ready" || shared.saving) {
      notify("Wait for the shared order to load or finish saving.", true);
      return false;
    }
    const saved = await shared
      .save({ ...shared.values, ...patch }, shared.revision)
      .catch(() => false);
    if (!saved) {
      void shared.reload();
      notify("Could not save the shared order. Check it and try again.", true);
    }
    return saved;
  }

  async function moveWorkspace(
    id: string,
    project: string,
    anchor?: string,
    after?: boolean,
  ) {
    const target = sorted.find((group) => group.key === project);
    if (!target || target.host !== refs.get(id)?.hostId) {
      notify("Choose a project on the same host.", true);
      return;
    }
    if (anchor && pinned.has(anchor) !== pinned.has(id)) {
      notify(
        "Pinned workspaces stay above unpinned workspaces. Change the pin first.",
      );
      return;
    }
    const parents = { ...prefs.parents };
    if (homes.get(id) === project) delete parents[id];
    else parents[id] = project;
    const ids = target.items.map((workspace) => workspace.key);
    const order = Object.fromEntries(
      Object.entries(prefs.order).map(([groupKey, list]) => [
        groupKey,
        list.filter((entry) => entry !== id),
      ]),
    );
    order[project] = place(ids, id, anchor, after);
    if (!(await organize({ parents, order }))) return;
    if (prefs.closed.includes(project)) {
      preferencesState.save(({ closed }) => ({
        closed: closed.filter((key) => key !== project),
      }));
    }
  }

  const ctx: TreeContextValue = {
    ...props,
    archiveChild,
    rename,
    organize,
    families,
    checkWorkspace: check,
    localHost,
    canMove,
    confirmMove,
    projects: sorted,
    pinned,
    projectRefs,
    prefs,
    placements: shown.links,
    save: preferencesState.save,
    layouts,
    native,
    rows,

    refs,
    drag,
    homes,
    web,
    touch,
    firstRow: keys[0],
    newChat,
    recentMove,
    recentHome: recent?.home,
    transfers,
    showMove: setRecent,

    byWorkspace,
    agentRefs: shown.agentRefs,
    seen,
    markViewed,
    ui,
    selection,
    choose,
    report: setNotice,
    notify,
    moveWorkspace,
  };

  const connecting = hosts.some(
    (host) => host.status === "idle" || host.status === "connecting",
  );
  const expandAll =
    props.layout.compact && keys.every((key) => prefs.closed.includes(key));
  const reorderProject = (from: string, to: string, after: boolean) =>
    organize({ groups: insert(keys, from, to, after) });

  const bannerMessage =
    (preferencesState.failed
      ? settings.saveError || "Could not save your last change on this device."
      : null) ||
    notice ||
    (selection ? "Choose a workspace or a chat to place this one beside." : "");

  const treeContent = (
    <>
      {!groups.length &&
        (connecting ? (
          <View style={styles.loadingState}>
            <Loading />
          </View>
        ) : (
          <View style={styles.emptyState}>
            <Text style={{ color: colors.foregroundMuted }}>
              {hosts.some((host) => host.status === "online")
                ? "No workspaces yet. Add a project in the default sidebar first."
                : "This host is offline. Your workspaces return when it reconnects."}
            </Text>
            <Action
              touch={touch}
              colors={colors}
              title="Use default sidebar"
              run={() => void props.client.sidebarView.selectDefault()}
            />
          </View>
        ))}
      {sorted.map((group) => (
        <ProjectSection
          key={group.key}
          ctx={ctx}
          group={group}
          groupKeys={keys}
          reorderProject={reorderProject}
        />
      ))}
    </>
  );

  return (
    <View style={styles.root}>
      {confirmation}
      {pendingMove && (
        <Modal
          open
          title="Allow chat moves on this device?"
          onOpenChange={(open) => {
            if (!open) confirmMove(null);
          }}
        >
          <Modal.Content>
            <Text style={{ color: colors.foreground }}>
              Moving a chat changes its workspace on all devices. Wait for each
              move or Undo to finish before sending messages on any device.
              Queued messages can be lost.
            </Text>
            <DialogButtons
              touch={touch}
              title="Allow and move"
              colors={colors}
              cancel={() => confirmMove(null)}
              run={() => {
                confirmMove(null);
                const dest = refs.get(pendingMove.destination);
                if (!dest)
                  return notify(
                    "The destination is no longer available.",
                    true,
                  );
                ctx.save({ allowChatMoves: true });
                // Recheck the latest rows and agent before starting the transfer.
                moveHere(
                  ctx,
                  pendingMove.item,
                  dest,
                  workspaceRows(ctx, dest).tabKeys,
                  pendingMove.anchor,
                  pendingMove.after,
                  pendingMove.agent,
                );
              }}
            />
          </Modal.Content>
        </Modal>
      )}
      <ChatMoves ctx={ctx} />
      <AttentionTracker ctx={ctx} />
      {creating && (
        <NewChatModal
          touch={touch}
          key={creating.workspace.key}
          workspace={creating.workspace}
          name={creating.name}
          openWorkspace={() => {
            setCreating(null);
            ctx.navigation.openWorkspace(creating.workspace);
          }}
          options={prefs}
          colors={colors}
          notify={notify}
          agents={byWorkspace.get(creating.workspace.key) ?? []}
          close={() => setCreating(null)}
          open={(agent) => {
            setCreating(null);
            if (prefs.closed.includes(creating.workspace.key)) {
              foldKey(ctx, creating.workspace.key);
            }
            ctx.navigation.openAgent(agent);
          }}
        />
      )}
      <View style={styles.header}>
        <Text
          numberOfLines={1}
          style={[
            styles.headerTitle,
            {
              fontSize: props.theme.fontSize?.sm ?? 12,
              color: colors.foregroundMuted,
            },
          ]}
        >
          Workspaces · {refs.size}
        </Text>
        <HeaderButton
          ctx={ctx}
          icon="Settings"
          label="Workspace Tree settings"
          run={() => {
            ui.showPopup("");
            props.client.openSettings("appearance");
          }}
        />
        {!expandAll && (
          <HeaderButton
            ctx={ctx}
            icon="ChevronsDownUp"
            label="Collapse all"
            run={() => {
              if (keys.some((key) => !prefs.closed.includes(key)))
                setRestore(prefs.closed);
              ctx.save({ closed: [...keys, ...refs.keys()] });
            }}
          />
        )}
        {(!props.layout.compact || expandAll) && (
          <HeaderButton
            ctx={ctx}
            icon="ChevronsUpDown"
            label={restore ? "Restore expansion" : "Expand all"}
            run={() => {
              ctx.save({ closed: restore ?? [] });
              setRestore(null);
            }}
          />
        )}
        {!props.layout.compact && (
          <HeaderButton
            ctx={ctx}
            icon="PanelLeft"
            label="Use default sidebar"
            run={() => void props.client.sidebarView.selectDefault()}
          />
        )}
        {props.layout.compact && (
          <HeaderButton
            ctx={ctx}
            icon="X"
            label="Close sidebar"
            run={props.dismiss}
          />
        )}
      </View>
      {shared.status !== "ready" && shared.status !== "loading" && (
        <View style={styles.banner}>
          <Text style={[styles.bannerText, { color: colors.statusDanger }]}>
            Could not load the workspace order.
          </Text>
          <HeaderButton
            ctx={ctx}
            label="Retry shared order"
            icon="RefreshCw"
            run={() => void shared.reload()}
          />
        </View>
      )}
      {!bannerMessage && props.layout.compact && recent && (
        <MoveNotice ctx={ctx} recent={recent} />
      )}
      {Boolean(bannerMessage) && (
        <View
          style={[styles.banner, { backgroundColor: fills(colors).control }]}
        >
          <Text
            style={[
              styles.bannerText,
              {
                fontSize: props.theme.fontSize?.sm ?? 12,
                color: colors.foreground,
              },
            ]}
          >
            {bannerMessage}
          </Text>
          {preferencesState.failed && (
            <HeaderButton
              ctx={ctx}
              label="Retry"
              icon="RefreshCw"
              run={preferencesState.retry}
            />
          )}
          <HeaderButton
            ctx={ctx}
            label={
              preferencesState.failed ? "Discard unsaved changes" : "Dismiss"
            }
            icon="X"
            run={() => {
              ctx.choose(null);
              if (preferencesState.failed) setConfirm("discard");
            }}
          />
        </View>
      )}
      <ScrollView
        onScroll={web ? () => ui.hideArchive() : undefined}
        onScrollBeginDrag={web ? undefined : () => ui.hideArchive()}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
      >
        {web ? (
          <div
            role="tree"
            aria-label="Workspaces"
            onDragStart={() => {
              if (drag.current) freeze(treeContent);
            }}
            onDragEnd={() => freeze(null)}
            onDropCapture={() => freeze(null)}
          >
            {frozen ?? treeContent}
          </div>
        ) : (
          treeContent
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: 5,
  },
  loadingState: {
    flex: 1,
    minHeight: 120,
    position: "relative",
  },
  errorState: {
    padding: 12,
    gap: 8,
  },
  errorActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 8,
  },
  headerTitle: {
    flex: 1,
    fontWeight: "400",
  },
  banner: {
    borderRadius: 6,
    padding: 7,
    flexDirection: "row",
    alignItems: "center",
  },
  bannerText: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  emptyState: {
    padding: 12,
  },
});

// Keep attention updates out of the expanded tree. Only a folded ancestor
// or a chat whose prompt changed needs a new selection.
function AttentionTracker({ ctx }: { ctx: TreeContextValue }) {
  const { refs, seen, ui } = ctx;
  const hasPrompt = usePermissions(useHosts());
  const details = useAgents({
    where: (agent) =>
      !agent.background && (hasPrompt(agent.ref) || unreadChat(agent, seen)),
    groupBy: (agent) => {
      const status =
        hasPrompt(agent.ref) || agent.attentionReason === "permission"
          ? "permission"
          : agent.attentionReason === "error"
            ? "error"
            : "unread";
      return {
        key: status + ":" + agent.workspace.key,
        title: agent.workspace.key,
      };
    },
  });
  const { attention, candidates, alerts } = useMemo(() => {
    const attention = new Map<string, Status>();
    const alerts = new Map<string, Status>();
    const candidates: AgentRef[] = [];
    const links = new Map(
      ctx.placements
        .filter((link) => refs.has(link.dest))
        .map((link) => [tabKey(link.source, link.tab), link.dest]),
    );
    for (const group of details) {
      const key = group.title!;
      const status = group.key.split(":")[0] as Status;
      for (const agent of group.items) {
        alerts.set(agent.key, status);
        const dest = links.get(tabKey(key, agentRowId(agent))) ?? key;
        attention.set(dest, highestStatus([attention.get(dest), status])!);
        if (
          dest === ctx.active.workspace?.key ||
          key === ctx.active.workspace?.key
        ) {
          candidates.push(agent);
        }
      }
    }
    return { attention, candidates, alerts };
  }, [ctx.placements, details, refs, ctx.active.workspace?.key]);

  useEffect(() => ui.setAttention(attention, alerts), [ui, attention, alerts]);
  return ctx.web && ctx.active.workspace && candidates.length ? (
    <VisibleReply
      ctx={ctx}
      workspace={ctx.active.workspace}
      candidates={candidates}
    />
  ) : null;
}
