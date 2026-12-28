import { useMemo } from "react";
import {
  useAgents,
  useProjects,
  useWorkspaces,
  type AgentRef,
  type PluginClientContext,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";

import { agentRowId, tabKey } from "../../core/keys";
import { indexTabs } from "../../core/layout-model";
import { indexFamilies } from "../../core/rows";
import { useChildren } from "./useChildren";
import { useLayouts } from "../../host/layouts";
// Keep host subscriptions and indexes independent of menu and drag state.
export function useTreeData(
  client: PluginClientContext,
  host?: string,
  selected?: AgentRef | null,
) {
  const { children, archiveChild } = useChildren(
    host,
    selected && selected.hostId === host ? selected.id : undefined,
  );
  const agents = useAgents({
    where: (agent) => !agent.background,
    groupBy: (agent) => agent.workspace.key,
  });
  const details = useAgents({
    where: (agent) => !agent.background && Boolean(agent.parentAgent),
    groupBy: (agent) => agent.parentAgent!.key,
  });
  const workspaceGroups = useWorkspaces({
    where: (workspace) => !workspace.background,
    orderBy: "name",
    groupBy: (workspace) => ({
      key: workspace.project?.key ?? "unfiled:" + workspace.hostId,
      title: workspace.projectDisplayName ?? "Other workspaces",
    }),
  });
  const pinnedList = useWorkspaces({
    where: (workspace) => workspace.pinnedAt != null,
  });
  const projectList = useProjects({
    groupBy: (p) => ({ key: p.ref.key, title: p.displayName }),
  });
  const groups = useMemo(() => {
    const existing = new Set(workspaceGroups.map((g) => g.key));
    return [
      ...workspaceGroups,
      ...projectList
        .filter((ref) => !existing.has(ref.key))
        .map((group) => ({
          key: group.key,
          title: group.title,
          items: [] as WorkspaceRef[],
          host: group.items[0].hostId,
        })),
    ];
  }, [workspaceGroups, projectList]);

  const pinned = useMemo(
    () => new Set(pinnedList.map((workspace) => workspace.key)),
    [pinnedList],
  );
  const projectRefs = useMemo(
    () =>
      new Map(
        projectList.map((project) => [project.key, project.items[0]] as const),
      ),
    [projectList],
  );
  const { refs, homes } = useMemo(() => {
    const refs = new Map<string, WorkspaceRef>();
    const homes = new Map<string, string>();
    for (const group of groups) {
      for (const workspace of group.items) {
        refs.set(workspace.key, workspace);
        homes.set(workspace.key, group.key);
      }
    }
    return { refs, homes };
  }, [groups]);
  const layouts = useLayouts(client, refs);
  const byWorkspace = useMemo(
    () => new Map(agents.map((group) => [group.key, group.items])),
    [agents],
  );
  const agentRefs = useMemo(
    () =>
      new Map(
        agents.flatMap((group) =>
          group.items.map(
            (agent) => [tabKey(group.key, agentRowId(agent)), agent] as const,
          ),
        ),
      ),
    [agents],
  );
  const { native, aliases, rows, legacyPanel } = useMemo(
    () => indexTabs(layouts, byWorkspace, host, children),
    [layouts, byWorkspace, host, children],
  );

  const families = useMemo(() => {
    const parents = new Map<string, string>();
    for (const group of details) {
      for (const agent of group.items) parents.set(agent.key, group.key);
    }
    return indexFamilies(byWorkspace, rows, parents);
  }, [byWorkspace, rows, details]);

  return {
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
  };
}
