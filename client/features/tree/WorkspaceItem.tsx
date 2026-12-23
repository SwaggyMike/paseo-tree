import { familyRows, type WorkspaceRowEntry } from "../../core/rows";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useWorkspace, type WorkspaceRef } from "@getpaseo/plugin/client";

import { useTreeUi } from "./TreeUiStore";
import { insert } from "../../core/ordering";
import { toneColor } from "../../core/palette";
import { Icon } from "../../host/ui";
import { DragWeb } from "../gestures/DragWeb";

import { HeaderButton } from "./RowControls";
import { TabItem, tabIndent } from "./TabItem";
import {
  directions,
  foldKey,
  moveHere,
  workspaceRows,
  type TreeContextValue,
} from "./TreeContext";
import { TreeRow } from "./TreeRow";

// Paseo words this as if it had stopped the chat. It has not touched anything.
function explainWarning(warning: {
  code?: string;
  params?: Record<string, unknown>;
  message: string;
}) {
  if (warning.code !== "agents.running") return warning.message;
  const count = Number(warning.params?.count) || 1;
  return (
    "Nothing was archived. " +
    (count === 1 ? "A chat is" : count + " chats are") +
    " still running here."
  );
}

export function WorkspaceItem({
  ctx,
  reference,
  project,
  keys,
}: {
  ctx: TreeContextValue;
  reference: WorkspaceRef;
  project: string;
  keys: readonly string[];
}) {
  const workspace = useWorkspace(reference, (entry) => ({
    title: entry.title,
    name: entry.name,
    branch: entry.branch,
    directory: entry.directory,
    pinned: entry.pinnedAt != null,
    archiving: !!entry.archivingAt,
  }));
  const [pending, setPending] = useState(false);

  const closed = ctx.prefs.closed.includes(reference.key);
  const status = useTreeUi(ctx.ui, (state) =>
    closed ? state.attention.get(reference.key) : undefined,
  );
  const hasChildren = [...ctx.families.values()].some(
    (child) => child.parent?.source === reference.key,
  );
  const alerts = useTreeUi(ctx.ui, (state) =>
    hasChildren && !closed ? state.alerts : undefined,
  );
  if (!workspace) return null;

  const archiving = pending || workspace.archiving;
  const key = reference.key;
  const peers = ctx.pinned.size
    ? keys.filter((id) => ctx.pinned.has(id) === workspace.pinned)
    : keys;
  const colors = ctx.theme.colors;

  const state = ctx.layouts.get(key);
  const active = ctx.active.workspace?.key === key;
  const { rows, files, tabKeys } = workspaceRows(ctx, reference, closed);
  const dropKeys = () =>
    closed ? workspaceRows(ctx, reference).tabKeys : tabKeys;
  const count = rows.length + files.length;
  const name =
    workspace.title ||
    workspace.name ||
    workspace.branch ||
    workspace.directory;

  async function archiveWorkspace() {
    if (!ctx.localHost)
      throw Error("Reconnect to Paseo before archiving this workspace.");
    setPending(true);
    try {
      const moving = [...ctx.transfers.active.values()].some(
        (move) => move.source === key || move.dest === key,
      );
      const remote = reference.hostId !== ctx.localHost;
      const pending =
        !remote &&
        (await ctx.checkWorkspace({ workspace: reference.id })).pending;
      if (moving || pending)
        throw Error(
          "Wait for unfinished moves to settle before archiving this workspace. If this persists, check the move records.",
        );
      const result = await ctx.client.paseo.workspaces.ref(reference).archive();
      if (!result.archivedAt) {
        throw Error(
          result.warnings?.map(explainWarning).join("\n") ||
            result.error ||
            "Paseo blocked archive. Review warnings in the default sidebar.",
        );
      }
    } finally {
      setPending(false);
    }
  }

  function reorder(from: string, target: string, after: boolean) {
    ctx.organize({
      order: {
        ...ctx.prefs.order,
        [project]: insert(keys, from, target, after),
      },
    });
  }

  const pick =
    ctx.selection &&
    ctx.refs.has(ctx.selection.source) &&
    ctx.selection.origin !== key
      ? ctx.selection
      : null;

  return (
    <>
      <DragWeb
        web={ctx.web && !ctx.touch}
        drag={ctx.drag}
        item={{ kind: "workspace", project, key }}
        accent={colors.accent}
        disabled={archiving}
        drop={(item, after) => {
          if (item.kind === "workspace") {
            ctx.moveWorkspace(item.key, project, key, after);
          }
          if (item.kind === "tab") {
            moveHere(ctx, item, reference, dropKeys());
          }
        }}
      >
        <TreeRow
          kind="workspace"
          ctx={ctx}
          title={name}
          busy={archiving}
          status={status}
          spec={{
            id: key,
            path: workspace.directory,
            branch: workspace.branch,
            open: () => ctx.navigation.openWorkspace(reference),
            rename: (title) =>
              ctx.client.paseo.workspaces.ref(reference).setTitle(title),
            pin: {
              pinned: workspace.pinned,
              toggle: () =>
                ctx.client.paseo.workspaces
                  .ref(reference)
                  .setPinned(!workspace.pinned),
            },
            ...directions(peers, key, (to, after) => reorder(key, to, after)),
            archive: !archiving
              ? {
                  kind: "workspace",
                  detail:
                    "This archives the workspace at " +
                    workspace.directory +
                    " and every chat in it, on all devices. " +
                    "Worktrees may be removed.",
                  run: archiveWorkspace,
                }
              : undefined,
          }}
          indent={ctx.touch ? 8 : 12}
          selected={active}
          closed={closed}
          expand={archiving ? undefined : () => foldKey(ctx, key)}
          onPress={() => {
            if (pick) {
              moveHere(ctx, pick, reference, dropKeys());
              return;
            }
            foldKey(ctx, key);
          }}
          leading={
            pick ? (
              <Icon name="CornerDownRight" color={colors.accent} size={15} />
            ) : (
              <Icon
                name={closed ? "Folder" : "FolderOpen"}
                size={15}
                color={
                  toneColor(colors.surface0, ctx.prefs.tones[key]) ??
                  colors.foregroundMuted
                }
              />
            )
          }
          trailing={
            archiving ? (
              <Text style={{ color: colors.foregroundMuted }}>Archiving…</Text>
            ) : (
              <>
                {workspace.pinned && (
                  <Icon name="Pin" size={13} color={colors.foregroundMuted} />
                )}
                {ctx.homes.get(key) !== project && (
                  <HeaderButton
                    ctx={ctx}
                    label="Return to original project"
                    icon="Undo2"
                    run={() => ctx.moveWorkspace(key, ctx.homes.get(key)!)}
                  />
                )}
                <Text
                  style={[
                    styles.count,
                    {
                      fontSize: ctx.theme.fontSize?.sm ?? 12,
                      color: colors.foregroundMuted,
                    },
                  ]}
                >
                  {count}
                </Text>
                <HeaderButton
                  ctx={ctx}
                  label={"New chat in " + (ctx.prefs.labels[key] || name)}
                  icon="MessageSquarePlus"
                  run={() =>
                    ctx.newChat(reference, ctx.prefs.labels[key] || name)
                  }
                />
              </>
            )
          }
        />
      </DragWeb>
      {!archiving && !closed && (
        <>
          {familyRows(
            rows,
            ctx.agentRefs,
            ctx.families,
            alerts ?? new Map(),
            ctx.prefs.expandedChats,
          ).map(({ key: rowKey, source, tab, depth, count, folded, alert }) => (
            <TabItem
              key={rowKey}
              rowKey={rowKey}
              family={{ depth, count, folded, alert }}
              keys={tabKeys}
              ctx={ctx}
              source={source}
              dest={reference}
              tab={tab}
              focused={
                source.key === key && active && state?.focusedTabId === tab.id
              }
            />
          ))}
          {files.length > 0 && (
            <FileGroup
              ctx={ctx}
              workspace={reference}
              files={files}
              directory={workspace.directory}
              focused={active ? state?.focusedTabId : null}
            />
          )}
          {!count && (
            <DragWeb
              dropOnly
              web={ctx.web && !ctx.touch}
              drag={ctx.drag}
              item={{ kind: "workspace", project, key }}
              accent={colors.accent}
              drop={(dragging) => {
                if (dragging.kind === "tab") {
                  moveHere(ctx, dragging, reference, dropKeys());
                }
              }}
            >
              {ctx.touch ? (
                <View style={styles.emptySpacer} />
              ) : (
                <Text
                  style={[
                    styles.emptyDropHint,
                    { color: colors.foregroundMuted },
                  ]}
                >
                  Drop a chat here
                </Text>
              )}
            </DragWeb>
          )}
        </>
      )}
    </>
  );
}

function FileGroup({
  ctx,
  workspace,
  files,
  directory,
  focused,
}: {
  ctx: TreeContextValue;
  workspace: WorkspaceRef;
  files: WorkspaceRowEntry[];
  directory: string;
  focused?: string | null;
}) {
  const { key } = workspace;
  const id = "files:" + key;
  const indent = tabIndent(ctx.touch);
  const colors = ctx.theme.colors;
  const open = ctx.prefs.expandedFiles?.includes(key) ?? false;
  const keys = open ? files.map((file) => file.key) : [];
  const toggle = () =>
    ctx.save(({ expandedFiles = [] }) => ({
      expandedFiles: expandedFiles.includes(key)
        ? expandedFiles.filter((value) => value !== key)
        : [...expandedFiles, key],
    }));

  return (
    <>
      <TreeRow
        kind="tab"
        ctx={ctx}
        title="Files"
        spec={{ id }}
        indent={indent}
        inlineCount={files.length}
        closed={!open}
        expand={toggle}
        onPress={toggle}
        selected={!open && files.some(({ tab }) => tab.id === focused)}
        leading={
          <View style={styles.branchSlot}>
            <View
              style={[
                styles.branch,
                {
                  borderColor:
                    toneColor(colors.surface0, ctx.prefs.tones[id]) ??
                    colors.foregroundMuted,
                },
              ]}
            />
          </View>
        }
        trailing={
          !open && files.some(({ tab }) => tab.modified) && (
            <Icon name="Dot" size={18} color={colors.statusWarning} />
          )
        }
      />
      {open && (
        <View>
          {files.map(({ key: rowKey, source, tab }) => (
            <TabItem
              key={rowKey}
              rowKey={rowKey}
              family={{ depth: 1, count: 0, folded: false }}
              directory={directory}
              keys={keys}
              ctx={ctx}
              source={source}
              dest={workspace}
              tab={tab}
              focused={tab.id === focused}
            />
          ))}
          {/* Align the guide with the vertical stroke of the branch. */}
          <View
            pointerEvents="none"
            style={[
              styles.fileGuide,
              { left: indent + 9, backgroundColor: colors.foregroundMuted },
            ]}
          />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  count: {
    minWidth: 20,
    textAlign: "right",
  },
  branchSlot: {
    width: 17,
    paddingLeft: 7,
    paddingBottom: 10,
  },
  branch: {
    height: 12,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderBottomLeftRadius: 4,
    opacity: 0.55,
  },
  fileGuide: {
    position: "absolute",
    top: 0,
    bottom: 6,
    width: 1,
    opacity: 0.25,
  },
  emptySpacer: {
    height: 8,
  },
  emptyDropHint: {
    fontSize: 12,
    paddingLeft: 36,
    paddingVertical: 8,
  },
});
