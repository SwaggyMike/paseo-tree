import { useLayoutEffect } from "react";
import {
  useAgent,
  useWorkspaceLayout,
  type AgentRef,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { unreadChat } from "../../core/attention";

import type { TreeContextValue } from "./TreeContext";

// Follow the focused tab even when the project or workspace is collapsed.
// Only watch a layout while it contains a potentially unread conversation.
export function VisibleReply({
  ctx,
  workspace,
  candidates,
}: {
  ctx: TreeContextValue;
  workspace: WorkspaceRef;
  candidates: readonly AgentRef[];
}) {
  const id = useWorkspaceLayout(workspace.id, (state) => {
    const tab = state.tabs.find((entry) => entry.id === state.focusedTabId);

    if (tab?.panelId === "paseo/agent") return tab.params.agentId;
    if (!tab && ctx.active.agent?.hostId === workspace.hostId) {
      return ctx.active.agent.id;
    }
    return undefined;
  });

  const ref = candidates.find(
    (agent) => agent.hostId === workspace.hostId && agent.id === id,
  );
  const chat = useAgent(ref ?? "");

  const { seen, markViewed } = ctx;
  useLayoutEffect(() => {
    if (
      !chat ||
      chat.attentionReason !== "finished" ||
      chat.status === "running" ||
      !unreadChat(chat, seen)
    ) {
      return;
    }
    const doc = document;
    const acknowledge = () => {
      if (doc.visibilityState === "visible" && doc.hasFocus()) {
        markViewed(chat);
      }
    };
    acknowledge();
    doc.defaultView?.addEventListener("focus", acknowledge);
    doc.addEventListener("visibilitychange", acknowledge);
    return () => {
      doc.defaultView?.removeEventListener("focus", acknowledge);
      doc.removeEventListener("visibilitychange", acknowledge);
    };
  }, [chat, seen, markViewed]);

  return null;
}
