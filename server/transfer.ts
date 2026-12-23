import { realpath } from "node:fs/promises";
import type { MoveOutcome, MoveRequest } from "../shared/move";
import { lostReply, type Chat, type Daemon, type Entry } from "./daemon";
import type { Journal, MoveRecord } from "./journal";

export const MOVE_VERSION = "0.22.0";
const PARENT = "paseo.parent-agent-id";

const SECOND_LOOK_MS = 500;
export const STOPPED =
  "A message arrived during the move and may have been stopped. Send it again if it has no answer.";

// Leaves a warning in the chat itself, where the sender sees it on any device.
export type Warn = (agent: string) => Promise<void>;

const wait = (message: string): MoveOutcome => ({ status: "wait", message });
const stays = (message: string): MoveOutcome => ({ status: "stays", message });
const failed = (message: string): MoveOutcome => ({
  status: "failed",
  message,
});

const running = (chat: Chat) =>
  chat.status === "running" ||
  chat.status === "initializing" ||
  Boolean(chat.activeTurn || chat.nextTurnPending);

// Archiving stops a run and marks the chat as read, so neither may be at stake.
export function busyReason(chat: Chat, read?: string): string | null {
  if (chat.pendingPermissions.length) return "It is waiting for your answer.";
  if (running(chat)) return "It is still running. Move it when it finishes.";
  if (chat.backgroundWork?.count) return "It still has background work.";
  if (chat.waitingOn) return "It is waiting for another chat.";
  if (chat.requiresAttention && !hasRead(chat, read))
    return "It has an unread reply. Open it, then move it.";
  if (!chat.persistence?.sessionId) return "It has no messages yet.";
  return null;
}

function hasRead(chat: Chat, read?: string): boolean {
  return (
    read !== undefined &&
    chat.attentionReason !== "permission" &&
    Date.parse(chat.attentionTimestamp ?? "") <= Date.parse(read)
  );
}

// Paseo can take a message in the instant before an archive and then stop it.
// The history has it, while the chat's own fields can miss it. A message that was
// still queued leaves no trace, so a chat only moves when the user asks for it.
function unanswered(
  history: readonly Entry[],
  since: string,
  chat: Chat,
): boolean {
  const added = history.filter(({ timestamp }) => timestamp > since);
  return added.some(({ type }, index) => {
    if (type !== "prompt") return false;
    const rest = added.slice(index + 1);
    const next = rest.findIndex((entry) => entry.type === "prompt");
    if (next < 0 && running(chat)) return false;
    return !rest
      .slice(0, next < 0 ? undefined : next)
      .some((entry) => entry.type === "answer");
  });
}

async function sameDirectory(one: string, other: string) {
  const [first, second] = await Promise.all(
    [one, other].map((path) => realpath(path).catch(() => path)),
  );
  return first === second;
}

// Permanent reasons first, so a running chat already hears about them.
async function blocker(
  daemon: Daemon,
  chat: Chat,
  { source, dest, read }: MoveRequest,
): Promise<MoveOutcome | null> {
  if (chat.background || chat.internal)
    return stays("It is a background chat.");
  if (chat.labels[PARENT]) return stays("Another chat started it.");
  if (
    chat.providerUnavailable ||
    !chat.provider ||
    (chat.persistence?.provider && chat.persistence.provider !== chat.provider)
  )
    return stays("Its provider is not available for moves.");

  const [origin, directory, chats, scheduled, queued] = await Promise.all([
    daemon.directory(source),
    daemon.directory(dest),
    daemon.chats(),
    daemon.scheduled(chat.id),
    daemon.queued(chat.id),
  ]);
  if (!origin || !directory)
    return failed("The other workspace is no longer available.");
  if (
    !(await sameDirectory(origin, directory)) ||
    !(await sameDirectory(chat.cwd, directory))
  ) {
    return stays(
      "It can't move there. Both workspaces must use the same folder on disk.",
    );
  }
  if (
    chats.some((other) => !other.archivedAt && other.labels[PARENT] === chat.id)
  ) {
    return stays("It started other chats that are still open.");
  }
  const session = chat.persistence?.sessionId;
  if (
    session &&
    chats.some(
      (other) =>
        other.id !== chat.id && other.persistence?.sessionId === session,
    )
  ) {
    return stays("Another chat uses the same session.");
  }
  if (scheduled) return stays("It has a schedule that a move would cancel.");
  if (queued) return wait("It has queued messages.");
  const busy = busyReason(chat, read);
  return busy ? wait(busy) : null;
}

export async function transfer(
  daemon: Daemon,
  journal: Journal,
  request: MoveRequest,
  warn?: Warn,
): Promise<MoveOutcome> {
  if (daemon.host !== request.host) {
    return stays("It runs on a computer where Workspace Tree cannot move it.");
  }
  if (daemon.version !== MOVE_VERSION)
    return stays(`Chat moves require Paseo ${MOVE_VERSION}.`);
  const unfinished = await journal.read(request.agent);
  if (unfinished) {
    if (
      unfinished.dest !== request.dest ||
      unfinished.source !== request.source
    )
      return review();
    return resume(daemon, journal, unfinished, warn);
  }
  const chat = await daemon.chat(request.agent);
  if (!chat || chat.id !== request.agent || chat.archivedAt)
    return failed("It is archived.");
  if (chat.workspaceId === request.dest) return { status: "moved" };
  // Polling must never start another archive, including after a reverse move.
  if (request.resume)
    return failed("The chat is no longer moving. Check its workspace.");
  if (chat.workspaceId !== request.source) {
    return failed("It already belongs to another workspace.");
  }
  return moveChat(daemon, journal, request, chat, warn);
}

async function moveChat(
  daemon: Daemon,
  journal: Journal,
  request: MoveRequest,
  chat: Chat,
  warn?: Warn,
): Promise<MoveOutcome> {
  const blocked = await blocker(daemon, chat, request);
  if (blocked) return blocked;
  const since = (await daemon.history(chat.id)).at(-1)?.timestamp ?? "";

  const record: MoveRecord = {
    host: daemon.host,
    agent: chat.id,
    provider: chat.provider,
    session: chat.persistence!.sessionId,
    cwd: chat.cwd,
    source: request.source,
    dest: request.dest,
    since,
    requestedAt: new Date().toISOString(),
  };
  // Persist intent before the final checks. There must be no disk write
  // between checking the queue and dispatching the archive.
  await journal.write(record);
  let latest;
  try {
    const [current, queued] = await Promise.all([
      daemon.chat(chat.id),
      daemon.queued(chat.id),
    ]);
    const reason = queued
      ? "It has queued messages."
      : current && busyReason(current, request.read);
    if (
      reason ||
      !current ||
      current.archivedAt ||
      !matches(record, current) ||
      current.workspaceId !== record.source ||
      current.providerUnavailable ||
      current.lastUserMessageAt !== chat.lastUserMessageAt
    ) {
      await journal.clear(chat.id);
      return reason
        ? wait(reason)
        : failed("It changed during the move. Try again.");
    }
    latest = current;
  } catch (error) {
    await journal.clear(chat.id);
    throw error;
  }

  try {
    record.archivedAt = await daemon.archive(chat.id);
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "DaemonRpcError")
      return review();
    // A definite refusal leaves the original in place.
    const current = await daemon.chat(chat.id);
    if (
      !current ||
      !matches(record, current) ||
      current.archivedAt ||
      current.workspaceId !== record.source
    )
      return review();
    await journal.clear(chat.id);
    return failed("Paseo could not move it. It is where it was.");
  }
  await journal.write(record);
  const archived = await daemon.chat(chat.id);
  if (
    archived &&
    matches(record, archived) &&
    archived.lastUserMessageAt !== latest.lastUserMessageAt
  ) {
    record.interrupted = true;
    await journal.write(record);
  }
  return resume(daemon, journal, record, warn);
}

function matches(record: MoveRecord, chat: Chat) {
  return (
    chat.id === record.agent &&
    chat.provider === record.provider &&
    chat.persistence?.sessionId === record.session &&
    (!chat.persistence.provider ||
      chat.persistence.provider === record.provider) &&
    chat.cwd === record.cwd
  );
}

function review(): MoveOutcome {
  return {
    status: "review",
    message:
      "Move unconfirmed. Check the chat and its archive in Paseo. Keep the move record for manual recovery.",
  };
}

export async function resume(
  daemon: Daemon,
  journal: Journal,
  record: MoveRecord,
  warn?: Warn,
): Promise<MoveOutcome> {
  if (
    daemon.version !== MOVE_VERSION ||
    daemon.host !== record.host ||
    !record.archivedAt ||
    record.review
  )
    return review();

  const settle = async (chat: Chat): Promise<MoveOutcome> => {
    if (
      !matches(record, chat) ||
      chat.archivedAt ||
      (chat.workspaceId !== record.dest && chat.workspaceId !== record.source)
    )
      return review();
    const outcome: MoveOutcome =
      chat.workspaceId === record.dest
        ? { status: "moved" }
        : wait("It became active and stayed where it was.");
    const stopped = await lostMessage(daemon, record);
    if (stopped) {
      outcome.message = [outcome.message, STOPPED].filter(Boolean).join(" ");
      await warn?.(record.agent);
    }
    await journal.clear(record.agent);
    return outcome;
  };

  const chat = await daemon.chat(record.agent);
  if (!chat || !matches(record, chat)) return review();
  if (!chat.archivedAt) return settle(chat);
  if (chat.archivedAt !== record.archivedAt) {
    // An independent archive supersedes this move.
    await journal.clear(record.agent);
    return failed("It is archived.");
  }
  if (chat.workspaceId !== record.source || chat.providerUnavailable)
    return review();
  const directory = await daemon.directory(record.dest);
  if (!directory || !(await sameDirectory(directory, record.cwd)))
    return review();
  const sessions = (await daemon.chats()).filter(
    (other) => other.persistence?.sessionId === record.session,
  );
  if (sessions.length !== 1 || !matches(record, sessions[0])) return review();

  // Check again after the directory and session scans. Never reopen a newer archive.
  const current = await daemon.chat(record.agent);
  if (
    !current ||
    !matches(record, current) ||
    current.archivedAt !== record.archivedAt ||
    current.workspaceId !== record.source
  )
    return review();
  let imported: string;
  try {
    imported = await daemon.adopt(record, record.dest);
  } catch (error) {
    const actual = await daemon.chat(record.agent);
    if (!actual || !matches(record, actual)) return review();
    if (!actual.archivedAt) return settle(actual);
    if (
      !(error instanceof Error) ||
      lostReply(error) ||
      actual.archivedAt !== record.archivedAt ||
      actual.workspaceId !== record.source
    )
      return review();
    await daemon.restore(record.agent);
    const back = await daemon.chat(record.agent);
    if (
      !back ||
      back.workspaceId !== record.source ||
      back.archivedAt ||
      !matches(record, back)
    )
      return review();
    const result = await settle(back);
    return failed(
      "Paseo could not move it. It is where it was." +
        (result.message?.includes(STOPPED) ? " " + STOPPED : ""),
    );
  }
  if (imported !== record.agent) {
    await journal.write({ ...record, review: true });
    return review();
  }
  const moved = await daemon.chat(record.agent);
  if (
    !moved ||
    moved.workspaceId !== record.dest ||
    moved.archivedAt ||
    !matches(record, moved)
  )
    return review();
  return settle(moved);
}
async function lostMessage(
  daemon: Daemon,
  { agent, since, interrupted }: MoveRecord,
): Promise<boolean> {
  const look = async () => {
    // In this order, an answer that starts in between only looks missing.
    const chat = await daemon.chat(agent);
    const history = await daemon.history(agent);
    if (!chat) throw new Error("Missing chat");
    return (
      (interrupted === true && !running(chat)) ||
      (since !== undefined && unanswered(history, since, chat))
    );
  };
  try {
    if (!(await look())) return false;
    // Paseo sometimes starts the answer right after the import.
    await new Promise((done) => setTimeout(done, SECOND_LOOK_MS));
    return await look();
  } catch (error) {
    if (lostReply(error)) throw error;
    console.warn("[paseo-tree] Cannot check the chat for messages.");
    return true;
  }
}
