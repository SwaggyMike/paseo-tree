export type AttentionRecord = {
  ref: { key: string; hostId: string; id: string };
  requiresAttention: boolean;
  attentionReason: string | null;
  lastActivityAt: string;
  status?: string;
  backgroundWork?: { count: number };
};

export function activity(record: AttentionRecord): string {
  return JSON.stringify([record.lastActivityAt, record.attentionReason]);
}

// The activity in a mark that `activity` made.
export function readUpTo(mark: string | undefined): string | undefined {
  return mark && JSON.parse(mark)[0];
}

export function unreadChat(
  record: AttentionRecord,
  seen: ReadonlyMap<string, string>,
): boolean {
  return (
    record.requiresAttention &&
    (record.attentionReason === "permission" ||
      seen.get(record.ref.key) !== activity(record))
  );
}

export type Status = "permission" | "error" | "running" | "waiting" | "unread";

export function chatStatus(
  record: AttentionRecord | null,
  seen: ReadonlyMap<string, string>,
  hasPrompt: (ref: { hostId: string; id: string }) => boolean,
): Status | undefined {
  if (!record) return undefined;
  if (hasPrompt(record.ref)) return "permission";
  const unread = unreadChat(record, seen);
  if (unread && record.attentionReason === "permission") return "permission";
  if (unread && record.attentionReason === "error") return "error";
  if (record.status === "running") return "running";
  if (record.backgroundWork?.count) return "waiting";
  return unread ? "unread" : undefined;
}

const PRIORITY = ["permission", "error", "unread"] as const;

export function highestStatus(
  statuses: readonly (Status | undefined)[],
): Status | undefined {
  return PRIORITY.find((status) => statuses.includes(status));
}
