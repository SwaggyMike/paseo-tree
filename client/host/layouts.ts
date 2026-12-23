import { useMemo, useSyncExternalStore } from "react";
import type {
  PluginClientContext,
  PluginWorkspaceLayoutState,
  WorkspaceRef,
} from "@getpaseo/plugin/client";

export function useLayouts(
  client: PluginClientContext,
  refs: ReadonlyMap<string, WorkspaceRef>,
): Map<string, PluginWorkspaceLayoutState> {
  const store = useMemo(() => {
    // The global sidebar cannot resolve a bare workspace ID via useWorkspace.
    // The layout API is installation-scoped. Never guess when hosts share an ID.
    const counts = new Map<string, number>();
    for (const workspace of refs.values()) {
      counts.set(workspace.id, (counts.get(workspace.id) ?? 0) + 1);
    }
    const layouts = [...refs.values()]
      .filter((workspace) => counts.get(workspace.id) === 1)
      .map(
        (workspace) =>
          [workspace.key, client.workspaceLayout(workspace.id)] as const,
      );

    let snapshot = new Map<string, PluginWorkspaceLayoutState>();
    function refresh(changed: typeof layouts) {
      let next = snapshot;
      for (const [key, layout] of changed) {
        const state = layout.get();
        // Unavailable or still loading means no panes. A real workspace
        // has a main pane even before the first tab is created.
        const available = state.panes.length ? state : undefined;
        if (snapshot.get(key) === available) continue;
        if (next === snapshot) next = new Map(snapshot);
        if (available) next.set(key, available);
        else next.delete(key);
      }
      snapshot = next;
    }

    refresh(layouts);
    function subscribe(notify: () => void) {
      const stops = layouts.map((entry) =>
        entry[1].subscribe(() => {
          refresh([entry]);
          notify();
        }),
      );
      // Catch changes between render and subscription, including remounts.
      refresh(layouts);
      return () => stops.forEach((stop) => stop());
    }

    return { read: () => snapshot, subscribe };
  }, [client, refs]);

  return useSyncExternalStore(store.subscribe, store.read, store.read);
}
