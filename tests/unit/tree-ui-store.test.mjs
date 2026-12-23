import { test } from "node:test";
import assert from "node:assert/strict";
import { createTreeUiStore } from "../../client/features/tree/TreeUiStore.ts";

test("createTreeUiStore isolates popup updates and avoids redundant notifications", () => {
  const store = createTreeUiStore();
  let calls = 0;
  const unsub = store.subscribe(() => {
    calls++;
  });

  store.showPopup("chat-1");
  assert.equal(calls, 1);
  // Setting same value does not emit
  store.showPopup("chat-1");
  assert.equal(calls, 1);

  store.showPopup("chat-2");
  assert.equal(store.get().popup, "chat-2");

  assert.equal(calls, 2);

  unsub();
  store.showPopup("");
  assert.equal(calls, 2);
});

test("closePopup and clearFocused only act for the row that owns the state", () => {
  const store = createTreeUiStore();
  store.showPopup("chat-1");
  store.setFocused("chat-1");
  store.closePopup("chat-2");
  store.clearFocused("chat-2");
  assert.deepEqual(store.get(), {
    popup: "chat-1",
    attention: new Map(),
    alerts: new Map(),
    focused: "chat-1",
    revealed: "",
  });
  store.closePopup("chat-1");
  store.clearFocused("chat-1");
  assert.equal(store.get().popup, "");
  assert.equal(store.get().focused, "");
});

test("only one revealed archive action can exist and menus take priority", () => {
  const ui = createTreeUiStore();
  ui.reveal("first");
  ui.reveal("second");
  ui.hideArchive("first");
  assert.equal(ui.get().revealed, "second");
  ui.showPopup("first");
  ui.reveal("second");
  assert.equal(ui.get().revealed, "");
  ui.closePopup("first");
  ui.reveal("third");
  ui.hideArchive();
  assert.equal(ui.get().revealed, "");
});
