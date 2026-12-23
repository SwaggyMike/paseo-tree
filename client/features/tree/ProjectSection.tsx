import { useTreeUi } from "./TreeUiStore";
import { useState } from "react";
import { RenameForm } from "../menus/RenameForm";
import { Action } from "../../ui/ActionButton";
import { StyleSheet, View } from "react-native";
import { highestStatus } from "../../core/attention";
import { toneColor } from "../../core/palette";
import { Icon, Modal, ProjectIcon } from "../../host/ui";
import { ErrorBoundary } from "../../ui/ErrorBoundary";
import { DragWeb } from "../gestures/DragWeb";
import {
  directions,
  foldKey,
  type ProjectGroup,
  type TreeContextValue,
} from "./TreeContext";
import { HeaderButton } from "./RowControls";
import { TreeRow } from "./TreeRow";
import { WorkspaceItem } from "./WorkspaceItem";

export function ProjectSection({
  ctx,
  group,
  groupKeys,
  reorderProject,
}: {
  ctx: TreeContextValue;
  group: ProjectGroup;
  groupKeys: readonly string[];
  reorderProject: (from: string, to: string, after: boolean) => void;
}) {
  const [creating, setCreating] = useState(false);
  const colors = ctx.theme.colors;
  const closed = ctx.prefs.closed.includes(group.key);
  const items = group.items;
  const ids = items.map((workspace) => workspace.key);
  const toggle = () => foldKey(ctx, group.key);
  const status = useTreeUi(ctx.ui, (state) =>
    closed
      ? highestStatus(ids.map((id) => state.attention.get(id)))
      : undefined,
  );
  const [saving, setSaving] = useState(false);
  const projectRef = ctx.projectRefs.get(group.key);
  const displayName = group.title || "Other workspaces";
  const customTone = ctx.prefs.tones[group.key];

  const leading = projectRef ? (
    <View
      style={{
        borderBottomWidth: customTone ? 2 : 0,
        borderColor: toneColor(colors.surface0, customTone),
        paddingBottom: customTone ? 1 : 0,
      }}
    >
      <ProjectIcon project={projectRef} displayName={displayName} size={16} />
    </View>
  ) : (
    <Icon
      name={closed ? "Folder" : "FolderOpen"}
      size={15}
      color={toneColor(colors.surface0, customTone) ?? colors.foregroundMuted}
    />
  );

  return (
    <ErrorBoundary
      fallbackColor={colors.foregroundMuted}
      label={"Could not display " + displayName}
    >
      <View style={styles.section}>
        <DragWeb
          drag={ctx.drag}
          web={ctx.web && !ctx.touch}
          item={{ kind: "project", key: group.key }}
          accent={colors.accent}
          drop={(item, after) => {
            if (item.kind === "tab") {
              if (closed) toggle();
              ctx.choose(item);
              ctx.report("Choose a workspace or chat in this project.");
            }
            if (item.kind === "workspace") {
              ctx.moveWorkspace(item.key, group.key);
            }
            if (item.kind === "project") {
              reorderProject(item.key, group.key, after);
            }
          }}
        >
          <TreeRow
            kind="project"
            ctx={ctx}
            title={displayName}
            spec={{
              id: group.key,
              ...directions(groupKeys, group.key, (to, after) =>
                reorderProject(group.key, to, after),
              ),
            }}
            status={status}
            indent={0}
            expand={toggle}
            closed={closed}
            onPress={toggle}
            leading={leading}
            trailing={
              <>
                {projectRef && (
                  <HeaderButton
                    ctx={ctx}
                    label={
                      "New workspace in " +
                      (ctx.prefs.labels[group.key] || displayName)
                    }
                    icon="FolderPlus"
                    run={() => {
                      ctx.ui.hideArchive();
                      setCreating(true);
                    }}
                  />
                )}
              </>
            }
          />
        </DragWeb>
        {creating && projectRef && (
          <Modal
            open
            title={
              "New workspace in " + (ctx.prefs.labels[group.key] || displayName)
            }
            onOpenChange={(open) => {
              if (!saving) setCreating(open);
            }}
          >
            <Modal.Content>
              <RenameForm
                colors={colors}
                touch={ctx.touch}
                hint="Creates an empty workspace in this project. No files change."
                initial=""
                saving={saving}
                setSaving={setSaving}
                action="Create workspace"
                cancel={() => setCreating(false)}
                submit={async (title) => {
                  if (!title) throw Error("Enter a workspace name.");
                  await ctx.client.paseo.projects
                    .ref(projectRef)
                    .createWorkspace({ title });
                  setCreating(false);
                  if (closed) toggle();
                }}
              />
              <Action
                title="Set up a worktree instead"
                disabled={saving}
                touch={ctx.touch}
                colors={colors}
                run={() => {
                  setCreating(false);
                  ctx.navigation.openProject(projectRef);
                }}
              />
            </Modal.Content>
          </Modal>
        )}
        {!closed &&
          items.map((workspace) => (
            <WorkspaceItem
              key={workspace.key}
              ctx={ctx}
              reference={workspace}
              project={group.key}
              keys={ids}
            />
          ))}
      </View>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingTop: 5,
  },
});
