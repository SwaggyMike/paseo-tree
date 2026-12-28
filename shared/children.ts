import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const child = z.object({
  id: z.string(),
  title: z.string(),
  status: z.enum(["running", "completed", "failed", "canceled"]),
});
export type Child = z.infer<typeof child>;

export const listChildren = defineRpc({
  name: "chat.children",
  input: z.object({
    host: z.string(),
    parents: z.array(z.string().min(1)).max(32),
  }),
  output: z.array(z.object({ parent: z.string(), children: z.array(child) })),
});

export const archiveChild = defineRpc({
  name: "chat.archive-child",
  input: z.object({
    host: z.string().min(1),
    parent: z.string().min(1),
    child: z.string().min(1),
  }),
  output: z.enum(["archived", "running", "unconfirmed"]),
});
