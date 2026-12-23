import { StyleSheet, Text, View } from "react-native";
import { useWorkspace, type WorkspaceRef } from "@getpaseo/plugin/client";

import { fills } from "../../core/palette";

import { Action } from "../../ui/ActionButton";
import {
  moveHere,
  workspaceRows,
  type RecentMove,
  type Selection,
  type TreeContextValue,
} from "./TreeContext";

function useWorkspaceName(ctx: TreeContextValue, ref: WorkspaceRef) {
  const name = useWorkspace(
    ref,
    (workspace) =>
      workspace.title ||
      workspace.name ||
      workspace.branch ||
      workspace.directory,
  );
  return name && (ctx.prefs.labels[ref.key] || name);
}

export function MoveTargets({
  ctx,
  item,
}: {
  ctx: TreeContextValue;
  item: Selection;
}) {
  const source = ctx.refs.get(item.source);
  const groups = ctx.projects
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (workspace) =>
          workspace.key !== item.origin &&
          workspace.hostId === source?.hostId &&
          ctx.layouts.has(workspace.key),
      ),
    }))
    .filter((group) => group.items.length);

  const colors = ctx.theme.colors;
  if (!ctx.layouts.has(item.source) || !groups.length) {
    return (
      <Text
        style={[
          { fontSize: ctx.theme.fontSize?.base ?? 14 },
          { color: colors.foreground },
        ]}
      >
        No other workspace is available on this host.
      </Text>
    );
  }

  return (
    <>
      <Text
        style={{
          color: colors.foregroundMuted,
          fontSize: ctx.theme.fontSize?.sm ?? 12,
        }}
      >
        Wait for the move to finish before sending messages on any device.
        Queued messages can be lost.
      </Text>
      {groups.map((group) => (
        <View key={group.key}>
          <Text
            style={[
              styles.groupTitle,
              { fontSize: ctx.theme.fontSize?.sm ?? 12 },
              { color: colors.foregroundMuted },
            ]}
          >
            {ctx.prefs.labels[group.key] || group.title || "Other workspaces"}
          </Text>
          {group.items.map((dest) => (
            <MoveTarget key={dest.key} ctx={ctx} item={item} dest={dest} />
          ))}
        </View>
      ))}
    </>
  );
}

function MoveTarget({
  ctx,
  item,
  dest,
}: {
  ctx: TreeContextValue;
  item: Selection;
  dest: WorkspaceRef;
}) {
  const name = useWorkspaceName(ctx, dest);
  if (!name) return null;

  return (
    <Action
      touch={ctx.touch}
      colors={ctx.theme.colors}
      title={name}
      run={() => {
        ctx.ui.showPopup("");
        moveHere(ctx, item, dest, workspaceRows(ctx, dest).tabKeys);
      }}
    />
  );
}

export function MoveNotice({
  ctx,
  recent,
}: {
  ctx: TreeContextValue;
  recent: RecentMove;
}) {
  const { item, dest } = recent;
  const name = useWorkspaceName(ctx, dest);
  const home = ctx.refs.get(recent.home.key);
  if (!name || !home) return null;
  const colors = ctx.theme.colors;
  return (
    <View style={[styles.notice, { backgroundColor: fills(colors).control }]}>
      <Text
        accessibilityLiveRegion="polite"
        numberOfLines={2}
        style={[
          styles.noticeText,
          { fontSize: ctx.theme.fontSize?.base ?? 14 },
          { color: colors.foreground },
        ]}
      >
        {"Moved to "}
        {name}
      </Text>
      <Action
        touch
        title="Undo move"
        colors={colors}
        run={() => {
          moveHere(
            ctx,
            { ...item, origin: dest.key },
            home,
            workspaceRows(ctx, home).tabKeys,
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  groupTitle: {
    padding: 9,

    fontWeight: "600",
  },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    minHeight: 44,
    borderRadius: 6,
  },
  noticeText: {
    flex: 1,
  },
});
