import { useCallback, useSyncExternalStore } from "react";
import {
  useRpc,
  type AgentRef,
  type PluginClientContext,
} from "@getpaseo/plugin/client";
import {
  moveChat,
  type MoveOutcome,
  type MoveRequest,
} from "../../../shared/move";

// How long to keep showing a finished move if Paseo's chat list lags behind.
const LIST_TIMEOUT_MS = 15_000;

export type Transfer = {
  ref: AgentRef;
  tab: string;
  // Workspace keys, and the IDs the daemon knows them by.
  source: string;
  dest: string;
  sourceId: string;
  destId: string;
  read?: string;
  label?: string;
  provider?: string;
  // The user was looking at the chat, so follow it to its new place.
  open?: boolean;
};

export type ActiveTransfer = Transfer & {
  outcome: Promise<MoveOutcome>;
  // Paseo confirmed the move. The row stays until the chat list shows it.
  moved: boolean;
};

type Snapshot = ReadonlyMap<string, ActiveTransfer>;

// Outlives the sidebar, which the phone unmounts whenever it closes.
function createStore() {
  let snapshot: Snapshot = new Map();
  const listeners = new Set<() => void>();
  return {
    get: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (key: string, transfer?: ActiveTransfer) => {
      const next = new Map(snapshot);
      if (transfer) next.set(key, transfer);
      else next.delete(key);
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}

const stores = new WeakMap<
  PluginClientContext,
  ReturnType<typeof createStore>
>();

function storeFor(client: PluginClientContext) {
  let store = stores.get(client);
  if (!store) stores.set(client, (store = createStore()));
  return store;
}

async function request(
  ask: (input: MoveRequest) => Promise<MoveOutcome>,
  input: MoveRequest,
): Promise<MoveOutcome> {
  try {
    let outcome = await ask(input);
    while (outcome.status === "moving") {
      outcome = await ask({ ...input, resume: true });
    }
    return outcome;
  } catch {
    return {
      status: "review",
      message:
        "Lost the connection during the move. Check where the chat is before trying again.",
    };
  }
}

export function useChatTransfers(client: PluginClientContext) {
  const ask = useRpc(moveChat);
  const store = storeFor(client);
  const active = useSyncExternalStore(store.subscribe, store.get, store.get);

  const start = useCallback(
    (transfer: Transfer): Promise<MoveOutcome> => {
      const { key } = transfer.ref;
      const running = store.get().get(key);
      if (running) {
        return !running.moved &&
          running.dest === transfer.dest &&
          running.source === transfer.source
          ? running.outcome
          : Promise.resolve({
              status: "failed",
              message: "It is already moving to another workspace.",
            });
      }
      const outcome = request(ask, {
        host: transfer.ref.hostId,
        agent: transfer.ref.id,
        source: transfer.sourceId,
        dest: transfer.destId,
        ...(transfer.read ? { read: transfer.read } : {}),
      });
      const entry: ActiveTransfer = { ...transfer, outcome, moved: false };
      store.set(key, entry);
      void outcome.then(({ status }) => {
        if (status !== "moved") {
          store.set(key);
          return;
        }
        const moved = { ...entry, moved: true };
        store.set(key, moved);
        setTimeout(() => {
          if (store.get().get(key) === moved) store.set(key);
        }, LIST_TIMEOUT_MS);
      });
      return outcome;
    },
    [ask, store],
  );
  const finish = useCallback((key: string) => store.set(key), [store]);

  return { active, start, finish };
}
