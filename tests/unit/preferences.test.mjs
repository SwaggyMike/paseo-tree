import { test } from "node:test";
import assert from "node:assert/strict";
import {
  prefsSchema,
  patchEdit,
  applyEdits,
} from "../../client/core/preferences-model.ts";

test("patchEdit merges record additions and deletions against concurrent external edits", () => {
  const base = prefsSchema.parse({
    labels: { a: "OldA", b: "OldB" },
    closed: ["p1", "w1"],
  });
  const edit = patchEdit(base, {
    labels: { a: "NewA" }, // deleted b, changed a
    closed: ["p1", "w2"], // removed w1, added w2
  });

  // Meanwhile another writer added label c and closed w3
  const latest = prefsSchema.parse({
    labels: { a: "OldA", b: "OldB", c: "Other" },
    closed: ["p1", "w1", "w3"],
  });

  const merged = applyEdits(latest, [edit]);
  assert.deepEqual(merged.labels, { a: "NewA", c: "Other" });
  assert.deepEqual(merged.closed.sort(), ["p1", "w2", "w3"]);
});

test("applyEdits replays queued functional and patch edits in order", () => {
  const initial = prefsSchema.parse({});
  const next = applyEdits(initial, [
    patchEdit(initial, { counts: false, size: 2 }),
    (current) => ({ showFilesAndChanges: !current.showFilesAndChanges }),
  ]);
  assert.equal(next.counts, false);
  assert.equal(next.size, 2);
  assert.equal(next.showFilesAndChanges, true);
});

import { needsRecovery } from "../../client/core/preferences-model.ts";

test("0.9.6 layout and retired fields survive a write and rollback", () => {
  const old = {
    labels: { w: "Design" },
    icons: { p: "Star" },
    tones: { p: "codex" },
    size: 2,
    typeface: "Modern",
    alerts: false,
    counts: false,
    showFilesAndChanges: true,
    showOtherTabs: true,
    expandedChats: ["child"],
    closed: ["p"],
    groups: ["p"],
    parents: { w: "p" },
    tabOrder: { w: ["child"] },
    order: { p: ["w"] },
    links: [],
    moves: [],
    cleanup: [],
  };
  const parsed = prefsSchema.parse(old);
  assert.equal(needsRecovery(parsed), false);
  assert.deepEqual(parsed, old);
  for (const key of ["links", "moves", "cleanup"]) {
    const interrupted = {
      ...old,
      [key]: [
        {
          source: "w",
          dest: "offline",
          parked: { pane: "left", id: "x" },
          previous: ["q"],
        },
      ],
    };
    const loaded = prefsSchema.parse(interrupted);
    assert.ok(needsRecovery(loaded));
    assert.deepEqual(loaded, interrupted);
  }
});
