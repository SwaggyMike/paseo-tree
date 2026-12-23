import { z } from "zod";

// A remark that Workspace Tree leaves in a chat's own history.
export const NOTE = { kind: "note", version: 1 } as const;

export const noteData = z.object({ text: z.string() });
