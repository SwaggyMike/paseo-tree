import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { titleTarget } from "./title-targets.ts";

export const organization = defineSettings({
  id: "organization",
  scope: "host",
  version: 1,
  schema: z.object({
    groups: z.array(z.string()).optional(),
    parents: z.record(z.string(), z.string()).optional(),
    order: z.record(z.string(), z.array(z.string())).optional(),
  }),
});

const modelId = z
  .string()
  .max(256)
  .refine((id) => !!titleTarget(id));

export const titleModels = defineRpc({
  name: "chat.title-models",
  input: z.object({}),
  output: z.array(z.object({ value: modelId, label: z.string() })),
});

// Keep obsolete model and paseoModel only for rollback. Neither opts into sharing.
export const naming = defineSettings({
  id: "titles",
  scope: "host",
  version: 1,
  schema: z.looseObject({
    primaryTitle: z.union([z.literal("chat"), modelId]).default("chat"),
    fallbackTitle: z.union([z.literal("none"), modelId]).default("none"),
    aiEnabled: z.boolean().default(false),
    enabled: z.boolean().default(false),
  }),
});

const chatTarget = z.object({
  host: z.string().min(1),
  agent: z.string().min(1),
});

export const suggestTitle = defineRpc({
  name: "chat.suggest-title",
  input: chatTarget.extend({ targets: z.array(modelId).min(1).max(2) }),
  output: z.union([
    z.object({ current: z.string().nullable(), suggestion: z.string().min(1) }),
    z.object({ error: z.string() }),
  ]),
});
export type Suggestion = z.infer<typeof suggestTitle.output>;

export const renameChat = defineRpc({
  name: "chat.rename",
  input: chatTarget.extend({
    expected: z.string().nullable().optional(),
    name: z.string().trim().min(1).max(120),
  }),
  output: z.object({ saved: z.boolean() }),
});
