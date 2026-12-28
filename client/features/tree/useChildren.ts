import { useEffect, useRef, useState } from "react";
import { useAgents, useRpc } from "@getpaseo/plugin/client";
import { archiveChild as archiveRequest, listChildren, type Child } from "../../../shared/children";

// Keep the last good list across brief failures.
export function useChildren(host?: string, selected?: string) {
  const archive = useRpc(archiveRequest);
  const [revision, refreshList] = useState(0);
  const list = useRpc(listChildren);
  const groups = useAgents({
    where: (a) => !a.background && a.ref.hostId === host,
    groupBy: (a) => a.status || "idle",
  });
  const signature = JSON.stringify(groups.map(({ key, items }) => [
    key, items.map((ref) => ref.id).sort(),
  ]));
  const cache = useRef(new Map<string, Child[]>());
  const pending = useRef(new Set<string>());
  const [snapshot, setSnapshot] = useState({ host, rows: cache.current });
  useEffect(() => {
    cache.current = new Map();
    pending.current.clear();
  }, [host]);
  useEffect(() => {
    if (!host) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const states: [string, string[]][] = JSON.parse(signature);
    const all = states.flatMap(([, ids]) => ids);
    const active = states.flatMap(([status, ids]) =>
      status === "running" || status === "initializing" ? ids : [],
    );
    // The provider may publish its final children after the parent goes idle.
    // Recheck those parents once more, including across intervening renders.
    for (const id of active) pending.current.add(id);
    const current = new Set(all);
    for (const id of pending.current) {
      if (!current.has(id)) pending.current.delete(id);
    }
    const refresh = async (ids: string[], delayed = false) => {
      const next = new Map(cache.current);
      const retry = new Set(ids);
      for (let i = 0; i < ids.length; i += 32) {
        try {
          const batch = ids.slice(i, i + 32);
          const results = await list({ host, parents: batch });
          if (!alive) return;
          for (const { parent, children } of results) {
            retry.delete(parent);
            next.set(parent, children);
            if (delayed && !active.includes(parent)) pending.current.delete(parent);
          }
        } catch {
          break;
        }
      }
      if (!alive) return;
      for (const id of next.keys()) if (!current.has(id)) next.delete(id);
      if (JSON.stringify([...next]) !== JSON.stringify([...cache.current])) {
        cache.current = next;
        setSnapshot({ host, rows: next });
      }
      const live = new Set(pending.current);
      for (const [id, rows] of next)
        if (rows.some((child) => child.status === "running")) live.add(id);
      if (retry.size || live.size) {
        timer = setTimeout(
          () => void refresh([...new Set([...live, ...retry])], true),
          live.size ? 5000 : 30000,
        );
      }
    };
    // Prioritize the visible chat. Revisiting one also picks up children
    // created on another device while the sidebar was idle.
    const first = new Set<string>();
    if (selected && current.has(selected)) first.add(selected);
    for (const id of pending.current) first.add(id);
    for (const id of all) if (!cache.current.has(id)) first.add(id);
    void refresh([...first]);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [host, signature, list, revision, selected]);

  async function archiveChild(parent: string, child: string) {
    if (!host) throw Error("Reconnect to Paseo to archive this subagent.");
    const result = await archive({ host, parent, child });
    if (result === "running")
      throw Error("Wait for this subagent to finish before archiving it.");
    if (result !== "archived")
      throw Error("Paseo could not confirm the subagent archive.");
    const rows = new Map(cache.current);
    rows.set(parent, (rows.get(parent) ?? []).filter((row) => row.id !== child));
    cache.current = rows;
    setSnapshot({ host, rows });
    // Cancel any list request that began before the archive.
    refreshList((value) => value + 1);
  }
  return {
    children: snapshot.host === host ? snapshot.rows : undefined,
    archiveChild,
  };
}
