import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const moveSupport = defineRpc({
  name: "chat.move-support",
  input: z.object({}),
  output: z.boolean(),
});

export const moveOutcome = z.object({
  // moved:  the chat now belongs to the destination.
  // moving: not finished yet. Ask again with `resume`.
  // wait:   the chat is busy or unread. It can move later.
  // stays:  a move would lose something, so the chat keeps its workspace.
  // review: recovery needs verification. Never assume the move failed.
  // failed: the move did not happen. `message` says where the chat is.
  status: z.enum(["moved", "moving", "wait", "stays", "failed", "review"]),
  message: z.string().optional(),
});

export type MoveOutcome = z.infer<typeof moveOutcome>;

export const moveChat = defineRpc({
  name: "chat.move",
  input: z.object({
    host: z.string().min(1),
    agent: z.string().min(1),
    source: z.string().min(1),
    dest: z.string().min(1),
    // Activity the user has read here. Paseo only counts a chat as read when it
    // is opened in its own tab, not with "Mark as read".
    read: z.string().optional(),
    resume: z.boolean().optional(),
  }),
  output: moveOutcome,
});

export type MoveRequest = z.infer<typeof moveChat.input>;

export const checkWorkspace = defineRpc({
  name: "workspace.check",
  input: z.object({ workspace: z.string().min(1) }),
  output: z.object({ pending: z.boolean() }),
});
