import { useState } from "react";
import { Text } from "react-native";
import {
  useAgent,
  type PluginLayoutTab,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import {
  chatStatus,
  highestStatus,
  type Status,
  unreadChat,
} from "../../core/attention";
import { useTreeUi } from "./TreeUiStore";
import { toneColor } from "../../core/palette";
import { Icon } from "../../host/ui";
import { Mark } from "../../ui/Mark";
import { DragWeb } from "../gestures/DragWeb";

import { MoveTargets } from "./MoveTargets";
import { HeaderButton } from "./RowControls";
import {
  directions,
  moveHere,
  type Selection,
  type TreeContextValue,
} from "./TreeContext";
import { TreeRow } from "./TreeRow";
import { fileActions } from "./fileActions";

export function tabIndent(touch: boolean, depth = 0) {
  return (touch ? 60 : 38) + Math.min(depth, 5) * (touch ? 8 : 14);
}

export function TabItem({
  ctx,
  source,
  dest,
  tab,
  keys,
  rowKey: id,
  focused,
  family,
  directory,
}: {
  ctx: TreeContextValue;
  source: WorkspaceRef;
  dest: WorkspaceRef;
  keys: readonly string[];
  rowKey: string;
  tab: PluginLayoutTab;
  focused: boolean;
  directory?: string;
  family: { depth: number; count: number; folded: boolean; alert?: Status };
}) {
  const colors = ctx.theme.colors;
  const agent =
    tab.panelId === "paseo/agent"
      ? tab.params.agentId
      : tab.panelId === "paseo/subagent"
        ? tab.params.parentAgentId
        : null;
  const childId = tab.panelId === "paseo/subagent" ? tab.params.subagentId : null;
  const ref = ctx.agentRefs.get(id);
  const locked = ctx.families.has(id) || tab.panelId === "paseo/subagent";
  const chat = useAgent(ref ?? "", (entry) => ({
    ref: entry.ref,
    title: entry.title,
    provider: entry.provider,
    model: entry.model,
    cwd: entry.cwd,
    status: entry.status,
    requiresAttention: entry.requiresAttention,
    attentionReason: entry.attentionReason,
    lastActivityAt: entry.requiresAttention ? entry.lastActivityAt : "",
    waiting: entry.backgroundWork?.count ?? 0,
  }));
  const [archiving, setArchiving] = useState(false);
  const transfer = ref && ctx.transfers.active.get(ref.key);
  const provider = chat?.provider ?? transfer?.provider;
  const rowId = ref?.key ?? id;

  const title =
    tab.title ||
    chat?.title ||
    transfer?.label ||
    chat?.provider ||
    String(tab.params.path || tab.panelId.split("/").pop());

  const item: Selection = {
    kind: "tab",
    source: source.key,
    tab: tab.id,
    origin: dest.key,
    file: tab.panelId === "paseo/file",
    chat: ctx.canMove && typeof agent === "string",
    label: ctx.prefs.labels[rowId] || title,
    provider,
  };

  const goTo = (home: WorkspaceRef) => () =>
    moveHere(ctx, item, home, ctx.prefs.tabOrder[home.key] ?? []);
  const recent = !locked && ctx.recentMove === id;
  const undo =
    recent && ctx.recentHome && ctx.refs.has(ctx.recentHome.key)
      ? goTo(ctx.recentHome)
      : undefined;
  const prompt = useTreeUi(
    ctx.ui,
    (state) => state.alerts.get(rowId) === "permission",
  );
  const status = chatStatus(
    chat && { ...chat, backgroundWork: { count: chat.waiting } },
    ctx.seen,
    () => prompt,
  );
  const busy = archiving || transfer !== undefined;
  const picked =
    ctx.selection?.source === source.key && ctx.selection.tab === tab.id;

  const iconName =
    tab.panelId === "paseo/terminal"
      ? "Terminal"
      : tab.panelId === "paseo/file"
        ? "FileText"
        : "PanelsTopLeft";

  return (
    <DragWeb
      web={ctx.web && !ctx.touch}
      drag={ctx.drag}
      item={item}
      dropOnly={locked}
      disabled={busy}
      accent={colors.accent}
      drop={(dragging, after) => {
        if (dragging.kind === "tab") {
          moveHere(ctx, dragging, dest, keys, id, after);
        }
      }}
    >
      <TreeRow
        kind="tab"
        ctx={ctx}
        title={title}
        busy={busy}
        status={highestStatus([family.alert, status]) ?? status}
        depth={family.depth}
        closed={family.folded}
        expand={
          !busy && family.count
            ? () =>
                ctx.save(({ expandedChats }) => ({
                  expandedChats: expandedChats.includes(id)
                    ? expandedChats.filter((key) => key !== id)
                    : [...expandedChats, id],
                }))
            : undefined
        }
        spec={{
          id: rowId,
          path: chat?.cwd,
          file: item.file
            ? fileActions(ctx, source, directory, tab)
            : undefined,
          agent: chat?.ref,
          model: chat?.model,
          provider,
          rename:
            ref && ref.hostId === ctx.localHost
              ? async (name, expected) => {
                  if (!name) throw Error("Enter a chat name.");
                  if (transfer)
                    throw Error("Wait for this chat to finish moving.");
                  const result = await ctx.rename({
                    host: ref.hostId,
                    agent: ref.id,
                    expected,
                    name,
                  });
                  if (!result.saved)
                    throw Error(
                      expected !== undefined
                        ? "Could not save. Reopen the chat to check its current name."
                        : "Could not rename this chat. Check the connection and try again.",
                    );
                }
              : undefined,
          markRead:
            chat &&
            unreadChat(chat, ctx.seen) &&
            chat.attentionReason !== "permission" &&
            !prompt
              ? () => ctx.markViewed(chat)
              : undefined,
          move:
            locked ||
            !ctx.canMove ||
            !ref ||
            ref.hostId !== ctx.localHost ? undefined : (
              <MoveTargets ctx={ctx} item={item} />
            ),
          undo,
          ...(!locked &&
            directions(keys, id, (to, after) =>
              moveHere(ctx, item, dest, keys, to, after),
            )),
          archive:
            typeof childId === "string" && childId &&
            typeof agent === "string" && agent &&
            source.hostId === ctx.localHost && !busy
              ? {
                  kind: "chat",
                  detail: "This archives only this finished subagent on all devices.",
                  run: async () => {
                    setArchiving(true);
                    try {
                      await ctx.archiveChild(agent, childId);
                      const layout = ctx.client.workspaceLayout(source.id);
                      for (const open of layout.get().tabs) {
                        if (
                          open.panelId === "paseo/subagent" &&
                          open.params.parentAgentId === agent &&
                          open.params.subagentId === childId
                        ) layout.close(open.id);
                      }
                    } finally {
                      setArchiving(false);
                    }
                  },
                }
              : chat && !archiving && !transfer
              ? {
                  kind: "chat",
                  detail:
                    "This archives the chat on all devices. Running work may stop, queued messages may be lost and open child chats may be archived.",
                  confirm: async () => {
                    if (
                      prompt ||
                      chat.status === "running" ||
                      chat.status === "initializing" ||
                      chat.waiting ||
                      family.count ||
                      [...ctx.families.values()].some(
                        (child) => child.parent?.key === id,
                      )
                    )
                      return true;
                    const handle = ctx.client.paseo.agents.ref(chat.ref);
                    const [latest, queue] = await Promise.all([
                      handle.refresh(),
                      handle.queue.list({ timeout: 3000 }),
                    ]);
                    const agent = latest?.agent;
                    return (
                      !agent ||
                      !!agent.archivedAt ||
                      agent.status === "running" ||
                      agent.status === "initializing" ||
                      !!agent.activeTurn ||
                      !!agent.nextTurnPending ||
                      !!agent.pendingPermissions.length ||
                      queue.items.length > 0
                    );
                  },
                  run: async () => {
                    setArchiving(true);
                    try {
                      await ctx.client.paseo.agents.ref(chat.ref).archive();
                    } finally {
                      setArchiving(false);
                    }
                  },
                }
              : undefined,
        }}
        indent={tabIndent(ctx.touch, family.depth) + (item.file ? 8 : 0)}
        selected={
          picked ||
          focused ||
          (ref !== undefined && ctx.active.agent?.key === ref.key)
        }
        leading={
          typeof agent === "string" ? (
            <Mark
              tone={ctx.prefs.tones[rowId]}
              id={"provider:" + provider}
              provider={provider}
              hostId={source.hostId}
              colors={colors}
              options={ctx.prefs}
            />
          ) : (
            <Icon
              name={iconName}
              size={15}
              color={
                toneColor(colors.surface0, ctx.prefs.tones[rowId]) ??
                colors.foregroundMuted
              }
            />
          )
        }
        trailing={
          <>
            {family.count > 0 && (
              <Text style={{ color: colors.foregroundMuted }}>
                {family.count}
              </Text>
            )}
            {tab.modified && (
              <Icon name="Dot" size={18} color={colors.statusWarning} />
            )}
            {transfer && (
              <Text
                style={[
                  { fontSize: ctx.theme.fontSize?.sm ?? 12 },
                  { color: colors.foregroundMuted },
                ]}
              >
                Moving
              </Text>
            )}
            {!busy && undo && (
              <HeaderButton
                ctx={ctx}
                label="Undo move"
                icon="Undo2"
                run={undo}
              />
            )}
          </>
        }
        onPress={() => {
          try {
            if (ctx.selection && !picked) {
              if (item.file) return;
              moveHere(ctx, ctx.selection, dest, keys, id, true);
              return;
            }
            if (ref) {
              ctx.navigation.openAgent(ref);
            } else {
              const layout = ctx.client.workspaceLayout(source.id);
              if (tab.panelId === "paseo/subagent" && tab.id.startsWith("provider-child:"))
                layout.open({ panelId: tab.panelId, params: tab.params });
              else layout.focus(tab.id);
              ctx.navigation.openWorkspace(source);
            }
            if (chat) ctx.markViewed(chat);
          } catch {
            ctx.notify("Tab no longer available.", true);
          }
        }}
      />
    </DragWeb>
  );
}
