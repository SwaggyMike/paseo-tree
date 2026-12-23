import { useCallback, useEffect, useState } from "react";
import {
  getPaseoClient,
  type PluginHostSummary,
} from "@getpaseo/plugin/client";
import { hostAgentKey } from "../core/keys";
import { watchHostPermissions } from "../core/permissions-watcher";

// Paseo 0.22 can show a prompt while the sidebar snapshot still says running.
// Use the directory subscription for pending requests. Retain only agent IDs.
export function usePermissions(hosts: readonly PluginHostSummary[]) {
  const onlineKey = hosts
    .filter((host) => host.status === "online")
    .map((host) => host.serverId)
    .sort()
    .join("\0");

  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    const onlineHosts = onlineKey ? onlineKey.split("\0") : [];
    return watchHostPermissions(
      onlineHosts,
      (host) => getPaseoClient(host).agents,
      setPending,
    );
  }, [onlineKey]);

  return useCallback(
    (ref: { hostId: string; id: string }) =>
      pending.has(hostAgentKey(ref.hostId, ref.id)),
    [pending],
  );
}
