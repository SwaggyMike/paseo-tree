import { useCallback, useEffect, useSyncExternalStore } from "react";
import { defineSettings } from "@getpaseo/plugin";
import { useSettings } from "@getpaseo/plugin/client";
import {
  needsRecovery,
  applyEdits,
  patchEdit,
  prefsSchema,
  type Edit,
  type Prefs,
  type Save,
} from "../core/preferences-model";

export const preferences = defineSettings({
  id: "tree",
  scope: "device",
  version: 1,
  schema: prefsSchema,
});

// Paseo 0.22 exposes the device conflict only through saveError.
const REVISION_CONFLICT = "Settings changed. Reload before saving.";

type Batch = { count: number; revision: string; values: Prefs };
type CoordinatorSnapshot = {
  queue: readonly Edit[];
  sent: Batch | null;
  failedRevision: string | null;
  recovery: "available" | "reloading" | "retried";
  writing: boolean;
};

// Shared across TreeView and SettingsScreen so both surfaces serialize writes
// through one revision queue instead of racing on the same settings document.
class PreferencesCoordinator {
  private snapshot: CoordinatorSnapshot = {
    queue: [],
    sent: null,
    failedRevision: null,
    recovery: "available",
    writing: false,
  };
  private listeners = new Set<() => void>();

  getSnapshot = (): CoordinatorSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private update(patch: Partial<CoordinatorSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  enqueue(edit: Edit) {
    this.update({ queue: [...this.snapshot.queue, edit] });
  }

  acknowledgeSent(count: number) {
    this.update({
      queue: this.snapshot.queue.slice(count),
      sent: null,
    });
  }

  beginWrite(): boolean {
    if (this.snapshot.writing) return false;
    this.update({ writing: true });
    return true;
  }

  finishWrite(ok: boolean, batch: Batch) {
    this.update({
      writing: false,
      sent: ok ? batch : null,
      failedRevision: ok ? null : batch.revision,
      recovery: ok ? "available" : this.snapshot.recovery,
    });
  }

  recoverConflict(reload: () => Promise<void>) {
    if (this.snapshot.recovery !== "available") return;
    this.update({ recovery: "reloading" });
    void reload().catch(() => {
      if (this.snapshot.recovery === "reloading") {
        this.update({ recovery: "retried" });
      }
    });
  }

  clearFailure(automatic = false) {
    this.update({
      failedRevision: null,
      recovery: automatic ? "retried" : "available",
    });
  }

  discardAll() {
    this.update({
      queue: [],
      sent: null,
      failedRevision: null,
      recovery: "available",
    });
  }
}

const coordinator = new PreferencesCoordinator();

export function usePreferences() {
  const state = useSettings(preferences);
  const coord = useSyncExternalStore(
    coordinator.subscribe,
    coordinator.getSnapshot,
    coordinator.getSnapshot,
  );
  const ready = state.status === "ready" ? state : null;

  // The SDK can publish the revision after the save promise resolves.
  const published =
    coord.sent !== null &&
    ready !== null &&
    (ready.revision !== coord.sent.revision ||
      JSON.stringify(ready.values) === JSON.stringify(coord.sent.values));

  const blocked = ready && needsRecovery(ready.values);
  const values =
    ready && !blocked
      ? coord.sent
        ? applyEdits(
            published ? ready.values : coord.sent.values,
            coord.queue.slice(coord.sent.count),
          )
        : applyEdits(ready.values, coord.queue)
      : null;

  const save: Save = useCallback(
    (change) => {
      if (!values) return;
      const edit =
        typeof change === "function" ? change : patchEdit(values, change);
      coordinator.enqueue(edit);
    },
    [values],
  );

  useEffect(() => {
    if (!ready || !values || !coord.queue.length || state.saving) return;
    if (coord !== coordinator.getSnapshot()) return;
    if (coord.failedRevision !== null) {
      // Keep all pending edits. Reapply them once the new revision is visible,
      // even if reload resolves before the settings hook publishes it.
      if (
        coord.recovery === "reloading" &&
        ready.revision !== coord.failedRevision
      ) {
        coordinator.clearFailure(true);
      } else if (state.saveError === REVISION_CONFLICT) {
        coordinator.recoverConflict(state.reload);
      }
      return;
    }
    if (coord.sent) {
      if (published) coordinator.acknowledgeSent(coord.sent.count);
      return;
    }
    if (!coordinator.beginWrite()) return;
    const batch: Batch = {
      count: coord.queue.length,
      revision: ready.revision,
      values,
    };
    void state
      .save(values, ready.revision)
      .then((ok) => {
        coordinator.finishWrite(ok, batch);
      })
      .catch(() => {
        coordinator.finishWrite(false, batch);
      });
  }, [ready, values, coord, published, state]);

  const retry = useCallback(() => {
    void state
      .reload()
      .then(() => {
        coordinator.clearFailure();
      })
      .catch(() => {});
  }, [state]);

  const discard = useCallback(() => {
    coordinator.discardAll();
    void state.reload().catch(() => {});
  }, [state]);

  const reset = useCallback(() => {
    coordinator.discardAll();
    void state.reset().catch(() => {});
  }, [state]);

  return {
    state,
    blocked,
    save,
    busy: coord.queue.length > 0,
    failed: coord.failedRevision !== null,
    retry,
    discard,
    reset,
    values,
  };
}
