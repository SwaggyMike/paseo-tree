import type { Status } from "../../core/attention";
import { useSyncExternalStore } from "react";

export type TreeUiState = {
  attention: Map<string, Status>;
  alerts: Map<string, Status>;
  popup: string;
  focused: string;
  revealed: string;
};

export type TreeUiStore = {
  get: () => TreeUiState;
  subscribe: (listener: () => void) => () => void;
  setAttention: (
    attention: Map<string, Status>,
    alerts: Map<string, Status>,
  ) => void;
  showPopup: (id: string) => void;
  closePopup: (id: string) => void;
  reveal: (id: string) => void;
  hideArchive: (id?: string) => void;
  setFocused: (id: string) => void;
  clearFocused: (id: string) => void;
};

// Subscribe each row only to the values that affect its appearance.
export function createTreeUiStore(): TreeUiStore {
  let state: TreeUiState = {
    attention: new Map(),
    alerts: new Map(),
    popup: "",
    focused: "",
    revealed: "",
  };
  const listeners = new Set<() => void>();

  function update(patch: Partial<TreeUiState>) {
    const next = { ...state, ...patch };
    if (
      next.attention === state.attention &&
      next.alerts === state.alerts &&
      next.popup === state.popup &&
      next.revealed === state.revealed &&
      next.focused === state.focused
    ) {
      return;
    }
    state = next;
    for (const listener of listeners) listener();
  }

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setAttention: (attention, alerts) => update({ attention, alerts }),
    showPopup: (id) => update({ popup: id, revealed: "" }),
    reveal: (id) => {
      if (!state.popup) update({ revealed: id });
    },
    hideArchive: (id) => {
      if (state.revealed && (!id || state.revealed === id))
        update({ revealed: "" });
    },
    // A slow save can finish after another row's menu has opened.
    closePopup: (id) => {
      if (state.popup === id) update({ popup: "" });
    },
    setFocused: (id) => update({ focused: id }),
    clearFocused: (id) => {
      if (state.focused === id) update({ focused: "" });
    },
  };
}

export function useTreeUi<T>(
  store: TreeUiStore,
  selector: (state: TreeUiState) => T,
): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.get()),
    () => selector(store.get()),
  );
}
