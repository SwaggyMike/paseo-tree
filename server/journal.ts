import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

// One file per chat that is between two workspaces, written before the chat is
// archived. If the plugin stops halfway, the next start checks the receipt.
const recordSchema = z.object({
  agent: z.guid(),
  // Older records have no host or archive receipt. Never guess their owner.
  host: z.string().optional(),
  requestedAt: z.string().optional(),
  review: z.boolean().optional(),
  provider: z.string(),
  session: z.string(),
  cwd: z.string(),
  source: z.string(),
  dest: z.string(),
  // Time of the last entry in the conversation before the move.
  since: z.string().optional(),
  // Set once our own archive is confirmed.
  archivedAt: z.string().optional(),
  // A message arrived right before the archive, which stops its run.
  interrupted: z.boolean().optional(),
});

export type MoveRecord = z.infer<typeof recordSchema>;

export type Journal = {
  read: (agent: string) => Promise<MoveRecord | null>;
  write: (record: MoveRecord) => Promise<void>;
  clear: (agent: string) => Promise<void>;
  list: () => Promise<{ records: MoveRecord[]; damaged: boolean }>;
};

export function createJournal(directory: string): Journal {
  const file = (agent: string) =>
    join(directory, z.guid().parse(agent) + ".json");

  async function load(path: string): Promise<MoveRecord | null> {
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
    const record = recordSchema.parse(JSON.parse(text));
    if (file(record.agent) !== path) throw Error("Move record ID mismatch");
    return record;
  }

  return {
    read: (agent) => load(file(agent)),
    write: async (record) => {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const path = file(record.agent);
      await writeFile(path + ".tmp", JSON.stringify(record), {
        mode: 0o600,
        flush: true,
      });
      await rename(path + ".tmp", path);
    },
    clear: (agent) => rm(file(agent), { force: true }),
    list: async () => {
      const names = await readdir(directory).catch((error) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      const records: MoveRecord[] = [];
      let damaged = false;
      for (const name of names) {
        if (!name.endsWith(".json")) continue;
        try {
          const record = await load(join(directory, name));
          if (record) records.push(record);
        } catch {
          // A damaged record must neither be overwritten nor prevent recovery of its peers.
          damaged = true;
        }
      }
      return { records, damaged };
    },
  };
}
