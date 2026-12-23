import type { AgentRef } from "@getpaseo/plugin/client";

export const CHAT_PANEL = "paseo-tree/conversation";

// Persisted format: keep JSON tuple keys for backward compatibility with saved device settings.
export function tabKey(source: string, id: string): string {
  return JSON.stringify([source, id]);
}

export function agentRowId(ref: Pick<AgentRef, "key">): string {
  return "agent-ref:" + ref.key;
}

export function hostAgentKey(hostId: string, agentId: string): string {
  return hostId + "\0" + agentId;
}
