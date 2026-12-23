import { useEffect } from "react";
import { tabKey } from "../../core/keys";
import type { TreeContextValue } from "./TreeContext";

// Wait for Paseo's directory to publish the new owner before navigating.
export function ChatMoves({ ctx }: { ctx: TreeContextValue }) {
  const { agentRefs, transfers, navigation } = ctx;
  useEffect(() => {
    for (const { ref, tab, dest, moved, open } of transfers.active.values()) {
      if (!moved || agentRefs.get(tabKey(dest, tab))?.key !== ref.key) continue;
      transfers.finish(ref.key);
      if (open) navigation.openAgent(ref);
    }
  }, [agentRefs, transfers.active, transfers.finish, navigation]);
  return null;
}
