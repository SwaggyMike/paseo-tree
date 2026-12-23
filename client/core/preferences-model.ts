import { z } from "zod";

// Preserve retired display options on save for rollback to 0.9.6.
export const prefsSchema = z.looseObject({
  labels: z.record(z.string(), z.string()).default({}),
  icons: z.record(z.string(), z.string()).default({}),
  tones: z.record(z.string(), z.string()).default({}),
  allowChatMoves: z.boolean().optional(),
  showOtherTabs: z.boolean().default(false),
  expandedChats: z.array(z.string()).default([]),
  expandedFiles: z.array(z.string()).optional(),
  closed: z.array(z.string()).default([]),
  groups: z.array(z.string()).default([]),
  parents: z.record(z.string(), z.string()).default({}),
  tabOrder: z.record(z.string(), z.array(z.string())).default({}),
  order: z.record(z.string(), z.array(z.string())).default({}),
  // Retain the exact legacy payload, including parked pane IDs.
  cleanup: z.array(z.unknown()).default([]),
  moves: z.array(z.unknown()).default([]),
  links: z.array(z.unknown()).default([]),
});
export type Prefs = z.infer<typeof prefsSchema>;
export function needsRecovery(values: Prefs) {
  return Boolean(
    values.links.length || values.moves.length || values.cleanup.length,
  );
}
export const RECOVERY_HELP =
  "This device has unfinished shortcuts. Use Workspace Tree 0.9.6 to return them and finish cleanup before upgrading. Your settings are unchanged.";

export type Edit = (current: Prefs) => Partial<Prefs>;
export type Save = (change: Edit | Partial<Prefs>) => void;

const RECORD_FIELDS = [
  "labels",
  "icons",
  "tones",
  "parents",
  "order",
  "tabOrder",
] as const;

export function patchEdit(before: Prefs, patch: Partial<Prefs>): Edit {
  return (current) => {
    const result: Partial<Prefs> = { ...patch };
    for (const field of RECORD_FIELDS) {
      const next = patch[field];
      if (!next) continue;
      const base = before[field];
      const merged: Record<string, string | string[]> = { ...current[field] };
      for (const key of new Set([...Object.keys(base), ...Object.keys(next)])) {
        if (base[key] === next[key]) continue;
        if (key in next) merged[key] = next[key];
        else delete merged[key];
      }
      Object.assign(result, { [field]: merged });
    }
    if (patch.closed) {
      const removed = new Set(
        before.closed.filter((key) => !patch.closed!.includes(key)),
      );
      const added = patch.closed.filter((key) => !before.closed.includes(key));
      result.closed = [
        ...new Set([
          ...current.closed.filter((key) => !removed.has(key)),
          ...added,
        ]),
      ];
    }
    return result;
  };
}

export function applyEdits(values: Prefs, edits: readonly Edit[]): Prefs {
  return edits.reduce((prefs, edit) => ({ ...prefs, ...edit(prefs) }), values);
}
