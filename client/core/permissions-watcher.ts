import type { getPaseoClient } from "@getpaseo/plugin/client";
import { hostAgentKey } from "./keys.ts";

type AgentsApi = Pick<ReturnType<typeof getPaseoClient>["agents"], "list">;

// Watches online hosts' agent directories for pending permission prompts and
// retains only host+agent keys. Explicitly releases subscriptions on cleanup.
export function watchHostPermissions(
  hosts: readonly string[],
  getAgentsApi: (host: string) => AgentsApi,
  onChange: (pending: ReadonlySet<string>) => void,
): () => void {
  const lifetime = new AbortController();
  const signal = lifetime.signal;
  const keys = new Set<string>();
  const releases: Array<() => Promise<unknown>> = [];

  onChange(new Set());

  async function watch(host: string) {
    const agents = getAgentsApi(host);
    const options = {
      filter: { statuses: ["running", "initializing", "idle", "error"] },
      signal,
    } satisfies NonNullable<Parameters<AgentsApi["list"]>[0]>;
    const result = await agents.list({ ...options, subscribe: {} });
    const subscription = result.subscription;
    if (!subscription) return;
    if (signal.aborted) {
      await subscription.release().catch(() => {});
      return;
    }
    releases.push(() => subscription.release());

    const active = new Set<string>();
    let loading: Set<string> | undefined;

    function track(id: string, waiting: boolean): boolean {
      const key = hostAgentKey(host, id);
      if (keys.has(key) === waiting) return false;
      if (waiting) {
        keys.add(key);
        active.add(key);
      } else {
        keys.delete(key);
        active.delete(key);
      }
      return true;
    }

    function resetHost() {
      loading = undefined;
      for (const key of active) keys.delete(key);
      active.clear();
    }

    subscription.subscribe({
      snapshot({ entries, pageInfo }) {
        if (signal.aborted) return;
        resetHost();
        const seen = new Set<string>();
        for (const { agent } of entries) {
          seen.add(agent.id);
          track(agent.id, agent.pendingPermissions.length > 0);
        }
        onChange(new Set(keys));

        // A live event or a reconnect wins over an older page.
        async function loadMore() {
          let cursor = pageInfo.nextCursor;
          while (cursor && loading === seen && !signal.aborted) {
            const page = await agents.list({
              ...options,
              page: { cursor, limit: 200 },
            });
            if (signal.aborted || loading !== seen) return;
            for (const { agent } of page.entries) {
              if (!seen.has(agent.id)) {
                track(agent.id, agent.pendingPermissions.length > 0);
              }
              seen.add(agent.id);
            }
            onChange(new Set(keys));
            cursor = page.pageInfo.nextCursor;
          }
        }

        loading = seen;
        void loadMore()
          .catch(() => {})
          .finally(() => {
            if (loading === seen) loading = undefined;
          });
      },
      update(message) {
        if (signal.aborted || message.type !== "agent_update") return;
        const change = message.payload;
        const id = change.kind === "upsert" ? change.agent.id : change.agentId;
        loading?.add(id);
        if (
          track(
            id,
            change.kind === "upsert" &&
              change.agent.pendingPermissions.length > 0,
          )
        ) {
          onChange(new Set(keys));
        }
      },
      error() {
        resetHost();
        if (!signal.aborted) onChange(new Set(keys));
      },
    });
  }

  // If the directory is unavailable, the normal attention signal still works.
  for (const host of hosts) {
    void watch(host).catch(() => {});
  }

  return () => {
    lifetime.abort();
    for (const release of releases) {
      void release().catch(() => {});
    }
  };
}
