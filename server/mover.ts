import type { MoveOutcome, MoveRequest } from "../shared/move";
import type { Connect, Daemon } from "./daemon";
import type { Journal } from "./journal";
import { transfer, type Warn } from "./transfer";

const RECOVERY_DELAYS_MS = [0, 5_000, 30_000, 120_000, 600_000];

type Operation = { request: MoveRequest; result: Promise<MoveOutcome> };

export function createMover({
  connect,
  journal,
  warn: warnLater,
  patience = 20_000,
  review,
  recoveryDelays = RECOVERY_DELAYS_MS,
}: {
  connect: Connect;
  journal: Journal;
  warn?: Warn;
  review?: Warn;
  patience?: number;
  recoveryDelays?: readonly number[];
}) {
  const reported = new Set<string>();
  const operations = new Map<string, Operation>();
  const edits = new Map<string, Promise<boolean>>();
  let recovery: NodeJS.Timeout | undefined;
  let stopped = false;

  function edit(id: string, write: (daemon: Daemon) => Promise<boolean>) {
    // Capture predecessors before registering the edit to avoid cycles.
    const previous = edits.get(id);
    const moving = operations.get(id)?.result;
    const task = (async () => {
      await previous;
      await moving;
      if (stopped || (await journal.read(id))) return false;
      const daemon = await connect();
      try {
        return !stopped && (await write(daemon));
      } finally {
        await daemon.close();
      }
    })()
      .catch(() => false)
      .finally(() => {
        if (edits.get(id) === task) edits.delete(id);
      });
    edits.set(id, task);
    return task;
  }

  async function run(request: MoveRequest, warn?: Warn): Promise<MoveOutcome> {
    await edits.get(request.agent);
    if (stopped)
      return { status: "failed", message: "Workspace Tree stopped." };
    let daemon: Daemon;
    try {
      daemon = await connect();
    } catch {
      return {
        status: "stays",
        message: "Workspace Tree could not connect to Paseo. Try again.",
      };
    }
    try {
      return await transfer(daemon, journal, request, async (agent) => {
        if (!warn) return warnLater?.(agent);
        try {
          await warn(agent);
        } catch (error) {
          if (!warnLater) throw error;
          await warnLater(agent);
        }
      });
    } catch {
      return {
        status: "review",
        message:
          "Paseo could not confirm the move. Check the chat and the move record before trying again.",
      };
    } finally {
      await daemon.close().catch(() => {});
    }
  }

  async function move(request: MoveRequest, warn?: Warn): Promise<MoveOutcome> {
    const { agent, source, dest, host } = request;
    let operation = operations.get(agent);
    if (
      operation &&
      (operation.request.dest !== dest ||
        operation.request.host !== host ||
        operation.request.source !== source)
    )
      return {
        status: "failed",
        message: "It is already moving to another workspace.",
      };
    if (!operation) {
      const result = run(request, warn).finally(() => {
        operations.delete(agent);
        recover(1);
      });
      operation = { request, result };
      operations.set(agent, operation);
    }
    // Include time waiting for a rename in Paseo's 30 second RPC budget.
    let timer: NodeJS.Timeout | undefined;
    const slow = new Promise<MoveOutcome>((resolve) => {
      timer = setTimeout(() => resolve({ status: "moving" }), patience);
    });
    try {
      return await Promise.race([operation.result, slow]);
    } finally {
      clearTimeout(timer);
    }
  }

  function recover(attempt = 0) {
    if (stopped || recovery) return;
    recovery = setTimeout(
      async () => {
        let retry = true;
        try {
          const { records, damaged } = await journal.list();
          retry = damaged || records.length > 0;
          if (damaged)
            console.warn(
              "[paseo-tree] Unreadable move record. Check the moves directory.",
            );
          for (const record of records) {
            const { agent, host, source, dest } = record;
            if (stopped || operations.has(agent) || edits.has(agent)) continue;
            // Read the record again inside the lock. A completed move can
            // disappear between listing the directory and acquiring it.
            const manual = !host || !record.archivedAt || record.review;
            const status = manual
              ? "review"
              : (await move({ agent, host, source, dest, resume: true }))
                  .status;
            if (status === "review" && review && !reported.has(agent)) {
              try {
                await review(agent);
                reported.add(agent);
              } catch {
                console.warn(
                  "[paseo-tree] Could not send move recovery notification.",
                );
              }
            } else if (status !== "review") reported.delete(agent);
          }
        } catch {
          console.warn(
            "[paseo-tree] Check the moves directory for unreadable records.",
          );
        } finally {
          recovery = undefined;
          if (retry) recover(attempt + 1);
        }
      },
      recoveryDelays[Math.min(attempt, recoveryDelays.length - 1)],
    );
    recovery.unref();
  }

  return {
    move,
    edit,
    recover: () => recover(),
    pending: async (workspace: string) => {
      const { records, damaged } = await journal.list();
      return (
        damaged ||
        [
          ...records,
          ...Array.from(operations.values(), (op) => op.request),
        ].some(({ source, dest }) => source === workspace || dest === workspace)
      );
    },
    stop: () => {
      stopped = true;
      clearTimeout(recovery);
    },
  };
}
