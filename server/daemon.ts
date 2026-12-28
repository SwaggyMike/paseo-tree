import { supportedTitleModel } from "../shared/title-targets.ts";
import { renameContext } from "./title-context.ts";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";

// Paseo has no "change this chat's workspace" call. Archiving a chat and
// importing its session into another workspace does it: same chat, same ID.
// Plugins cannot do that through their own API, so this is the one file that
// talks to the daemon directly. Recheck it after a Paseo update.

export type Chat = NonNullable<
  Awaited<ReturnType<PaseoDaemonClient["fetchAgent"]>>
>["agent"];

// `prompt` is anything the chat should answer, also from another chat.
export type Entry = { type: "prompt" | "answer" | "other"; timestamp: string };

export type Session = { provider: string; session: string; cwd: string };

export function titleCatalog({
  entries,
}: Awaited<ReturnType<PaseoDaemonClient["getProvidersSnapshot"]>>) {
  return entries.flatMap(({ provider, enabled, status, models }) => {
    if (!enabled || status !== "ready") return [];
    const name =
      provider === "claude" ? "Claude" : provider === "codex" ? "Codex" : "Pi";
    return (models ?? [])
      .filter(
        (m) => m.isSelectable !== false && supportedTitleModel(provider, m.id),
      )
      .map((m) => ({
        value: provider + "/" + m.id,
        label: name + " · " + (m.label || m.id),
      }));
  });
}

export type Daemon = {
  host: string;
  version?: string | null;
  archiveChild: (
    parent: string,
    child: string,
  ) => Promise<"archived" | "running" | "unconfirmed">;
  children: (parent: string) => Promise<import("../shared/children.ts").Child[]>;
  titleModels: () => Promise<ReturnType<typeof titleCatalog>>;
  chat: (id: string) => Promise<Chat | null>;
  rename: (id: string, name: string) => Promise<void>;
  titleMessages: (id: string, firstTurn?: string) => Promise<string[]>;
  // The latest entries of the conversation, oldest first.
  history: (id: string) => Promise<Entry[]>;
  // Every chat on the host, including archived and background ones.
  chats: () => Promise<Chat[]>;
  // Null once the workspace is archived or gone.
  directory: (workspace: string) => Promise<string | null>;
  queued: (id: string) => Promise<number>;
  scheduled: (id: string) => Promise<boolean>;
  archive: (id: string) => Promise<string>;
  restore: (id: string) => Promise<void>;
  // Returns the ID of the chat that Paseo brought back.
  adopt: (session: Session, workspace: string) => Promise<string>;
  close: () => Promise<void>;
};

export type Connect = () => Promise<Daemon>;

export const paseoHome = () =>
  process.env.PASEO_HOME || join(homedir(), ".paseo");

// The request may still have gone through, so its result is unknown.
export function lostReply(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "DaemonConnectionError" ||
      error.name === "DaemonProtocolError" ||
      error.name === "AbortError" ||
      /client closed|timed? ?out|connection (closed|lost)|socket|ECONNRESET/i.test(
        error.message,
      ))
  );
}

type HostClientModule = {
  createHostClient: (
    connection: string,
    config: {
      clientId: string;
      clientType: "cli";
      reconnect: { enabled: boolean };
    },
  ) => PaseoDaemonClient;
};

export const connect: Connect = async () => {
  // Loaded on demand from the daemon's own install, so a change there turns
  // off moves instead of the whole plugin.
  const load = createRequire(process.argv[1]);
  const { createHostClient } = load(
    "@getpaseo/client/node",
  ) as HostClientModule;
  const { ownerEndpoint } = JSON.parse(
    await readFile(join(paseoHome(), "paseo.pid"), "utf8"),
  ) as { ownerEndpoint?: unknown };
  if (typeof ownerEndpoint !== "string") {
    throw new Error("Paseo did not publish its local connection.");
  }
  const client = createHostClient(ownerEndpoint, {
    clientId: "paseo-tree-" + randomUUID(),
    clientType: "cli",
    reconnect: { enabled: false },
  });
  try {
    await client.connect();
    const info = client.getLastServerInfoMessage();
    if (!info || info.features?.unarchiveAgent !== true) {
      throw new Error("This Paseo version cannot restore an archived chat.");
    }
    return wrap(client, info.serverId, info.version);
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
};

function wrap(
  client: PaseoDaemonClient,
  host: string,
  version?: string | null,
): Daemon {
  return {
    host,
    version,
    archiveChild: async (parent, child) => {
      // Omitting subagentIds would archive every finished child.
      const result = await client.archiveProviderSubagents(parent, {
        subagentIds: [child],
        timeout: 5000,
      });
      if (result.error || result.parentAgentId !== parent) return "unconfirmed";
      if (result.skippedIds.includes(child)) return "running";
      return result.archived.some((row) => row.subagentId === child)
        ? "archived"
        : "unconfirmed";
    },
    children: async (parent) => {
      const result = await client.listProviderSubagents(parent, {
        includeArchived: false,
        timeout: 4000,
      });
      if (result.error) throw Error(result.error);
      return result.subagents
        .filter((child) => !child.archivedAt && child.parentAgentId === parent)
        .map(({ id, title, status }) => ({
          id,
          title: title?.trim() || "Subagent",
          status,
        }));
    },
    titleModels: async () => titleCatalog(await client.getProvidersSnapshot()),
    chat: async (id) => (await client.fetchAgent(id))?.agent ?? null,
    rename: (id, name) => client.updateAgent(id, { name }),
    titleMessages: async (id, firstTurn) => {
      const index = await client.listAgentTimelinePrompts(id, {
        timeout: 4000,
      });
      if (index.error || !index.prompts.length) return [];
      if (firstTurn && index.prompts.length !== 1) return [];
      const page = await client.fetchAgentTimeline(id, {
        direction: "tail",
        limit: 64,
        timeout: 4000,
      });
      if (page.error) return [];
      if (firstTurn) {
        const first = page.entries.find(
          (entry) => entry.seqStart === index.prompts[0].seq,
        );
        return first?.turnId === firstTurn &&
          first.item.type === "user_message" &&
          first.item.text.trim()
          ? [first.item.text.trim().slice(0, 1200)]
          : [];
      }
      return renameContext(index.prompts, page.entries);
    },
    history: async (id) => {
      const page = await client.fetchAgentTimeline(id, {
        direction: "tail",
        limit: 50,
      });
      if (page.error) throw new Error(page.error);
      return page.entries.map(({ item, timestamp }) => ({
        type:
          item.type === "user_message" ||
          (item.type === "tool_call" &&
            item.callId.startsWith("paseo-agent-message:"))
            ? "prompt"
            : item.type === "assistant_message"
              ? "answer"
              : "other",
        timestamp,
      }));
    },
    chats: async () => {
      const chats: Chat[] = [];
      let cursor: string | null = null;
      do {
        const page: Awaited<ReturnType<typeof client.fetchAgents>> =
          await client.fetchAgents({
            filter: { includeArchived: true },
            includeBackground: true,
            page: { limit: 200, ...(cursor ? { cursor } : {}) },
          });
        chats.push(...page.entries.map((entry) => entry.agent));
        cursor = page.pageInfo.hasMore ? page.pageInfo.nextCursor : null;
      } while (cursor);
      return chats;
    },
    directory: async (workspace) => {
      const found = await client.fetchWorkspace(workspace);
      return found?.id === workspace && !found.archivingAt
        ? found.workspaceDirectory
        : null;
    },
    queued: async (id) => (await client.listAgentQueue(id)).items.length,
    scheduled: async (id) => {
      const { schedules, error } = await client.scheduleList();
      if (error) throw new Error(error);
      return schedules.some(
        ({ status, target }) =>
          status !== "completed" &&
          target.type === "agent" &&
          target.agentId === id,
      );
    },
    archive: async (id) => (await client.archiveAgent(id)).archivedAt,
    restore: (id) => client.unarchiveAgent(id),
    adopt: async ({ provider, session, cwd }, workspace) => {
      const chat = await client.importAgent({
        providerId: provider,
        providerHandleId: session,
        cwd,
        workspaceId: workspace,
      });
      return chat.id;
    },
    close: () => client.close(),
  };
}
