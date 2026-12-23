import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const file = z.object({
  host: z.string().min(1),
  workspace: z.string().min(1),
  path: z.string().min(1),
});

// Omit expected to preview. Only the explicit confirmation sends it back.
export const trashFile = defineRpc({
  name: "file.trash",
  input: file.extend({ expected: z.string().min(1).optional() }),
  output: z.union([
    z.object({ version: z.string(), destination: z.string() }),
    z.object({ removed: z.literal(true) }),
    z.object({ error: z.string() }),
  ]),
});
export type FileRequest = z.infer<typeof trashFile.input>;
export type FileResult = z.infer<typeof trashFile.output>;
