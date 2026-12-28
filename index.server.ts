import {
  naming,
  organization,
  renameChat,
  suggestTitle,
  titleModels,
} from "./shared/host";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { connect, paseoHome, titleCatalog } from "./server/daemon";
import { createJournal } from "./server/journal";
import { createTitles } from "./server/titles";
import { createMover } from "./server/mover";
import { MOVE_VERSION, STOPPED } from "./server/transfer";
import { moveChat, checkWorkspace, moveSupport } from "./shared/move";
import { archiveChild, listChildren } from "./shared/children";
import { NOTE } from "./shared/note";

export default function contribute(server: PluginServerContext) {
  const mover = createMover({
    connect,
    journal: createJournal(
      join(paseoHome(), "plugin-data", "paseo-tree", "moves"),
    ),
    review: async (agent) => {
      await server.notifications.send({
        title: "Workspace Tree",
        body: "A move is unconfirmed. Check the chat and its archive in Paseo before trying again. Keep the move record for recovery.",
        key: "move-review-" + agent,
        open: { type: "agent", agentId: agent },
      });
    },
    // Notes need a request's connection. After a restart there is none yet.
    warn: async (agent) => {
      await server.notifications.send({
        title: "Workspace Tree",
        body: STOPPED,
        key: "stopped-" + agent,
        open: { type: "agent", agentId: agent },
      });
    },
  });
  // The host version is fixed for the lifetime of this plugin process.
  // The mover still checks the actual connection on every transfer.
  let supported: boolean | undefined;
  server.handle(archiveChild, async ({ host, parent, child }) => {
    const daemon = await connect();
    try {
      if (daemon.host !== host) throw Error("Wrong Paseo host.");
      return await daemon.archiveChild(parent, child);
    } finally {
      await daemon.close();
    }
  });
  server.handle(listChildren, async ({ host, parents }) => {
    const daemon = await connect();
    try {
      if (host !== daemon.host) throw Error("Wrong Paseo host.");
      const results = await Promise.allSettled(
        parents.map(async (parent) => ({
          parent,
          children: await daemon.children(parent),
        })),
      );
      return results.flatMap((r) => r.status === "fulfilled" ? [r.value] : []);
    } finally {
      await daemon.close();
    }
  });
  server.handle(moveSupport, async () => {
    if (supported !== undefined) return supported;
    const daemon = await connect();
    try {
      supported = daemon.version === MOVE_VERSION;
      return supported;
    } finally {
      await daemon.close();
    }
  });
  server.handle(moveChat, (request, { paseo }) =>
    mover.move(request, async (agent) => {
      await paseo.agents.ref(agent).timeline.append({
        ...NOTE,
        type: "plugin",
        id: randomUUID(),
        data: { text: STOPPED },
      });
    }),
  );
  server.registerSettings(organization);
  server.handle(checkWorkspace, async ({ workspace }) => ({
    pending: await mover.pending(workspace),
  }));
  const settings = server.registerSettings(naming);
  server.handle(titleModels, async (_, { paseo }) =>
    titleCatalog(await paseo.providers.snapshot()),
  );
  const titles = createTitles({
    connect,
    edit: mover.edit,
    settings: async () => {
      const state = await settings.read();
      return state.status === "ready" ? state.values : null;
    },
    notify: async (body) => {
      await server.notifications.send({
        title: "Workspace Tree · AI naming",
        body,
        key: "title-generation-error",
      });
    },
  });
  server.addHook("agent.create.after", async ({ agent }) =>
    titles.created(agent),
  );
  server.addHook("agent.archive.after", async ({ agent }) =>
    titles.cancel(agent.id),
  );
  server.addHook("agent.turn.before", ({ agent, turnId }) =>
    titles.first(agent.id, turnId).catch(() => {
      console.warn("[paseo-tree] First message title skipped.");
    }),
  );
  server.handle(suggestTitle, (request) =>
    titles.suggest(request).catch(() => ({
      error:
        "Couldn’t suggest a title. Check Workspace Tree settings or rename manually.",
    })),
  );
  server.handle(renameChat, async ({ agent, host, name, expected }) => {
    titles.cancel(agent);
    return {
      saved: await mover.edit(agent, async (daemon) => {
        if (daemon.host !== host) return false;
        const chat = await daemon.chat(agent);
        if (
          !chat ||
          chat.id !== agent ||
          chat.archivedAt ||
          (expected !== undefined && chat.title !== expected)
        )
          return false;
        await daemon.rename(agent, name);
        return (await daemon.chat(agent))?.title === name;
      }),
    };
  });
  mover.recover();
  return () => {
    titles.stop();
    mover.stop();
  };
}
