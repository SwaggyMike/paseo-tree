import { test } from "node:test";
import assert from "node:assert/strict";
import { watchHostPermissions } from "../../client/core/permissions-watcher.ts";
import { hostAgentKey } from "../../client/core/keys.ts";

function flushMicrotasks() {
  return new Promise((resolve) => setImmediate(resolve));
}

test("watchHostPermissions handles pagination, live update precedence, error reset, and release on cleanup", async () => {
  const observers = new Map();
  const released = [];
  let resolveSecondPage;

  const apis = {
    h1: {
      async list(opts) {
        if (opts.page?.cursor === "p2") {
          return new Promise((resolve) => {
            resolveSecondPage = () =>
              resolve({
                entries: [
                  // Stale page says a2 still has pending prompt, but live update cleared it.
                  { agent: { id: "a2", pendingPermissions: [{}] } },
                  { agent: { id: "a3", pendingPermissions: [{}] } },
                ],
                pageInfo: { nextCursor: null },
              });
          });
        }
        return {
          entries: [],
          pageInfo: {},
          subscription: {
            subscribe(observer) {
              observers.set("h1", observer);
            },
            async release() {
              released.push("h1");
            },
          },
        };
      },
    },
    h2: {
      async list() {
        return {
          entries: [],
          pageInfo: {},
          subscription: {
            subscribe(observer) {
              observers.set("h2", observer);
            },
            async release() {
              released.push("h2");
            },
          },
        };
      },
    },
  };

  let latest = new Set();
  const stop = watchHostPermissions(
    ["h1", "h2"],
    (host) => apis[host],
    (next) => {
      latest = next;
    },
  );
  await flushMicrotasks();

  observers.get("h1").snapshot({
    entries: [{ agent: { id: "a1", pendingPermissions: [{}] } }],
    pageInfo: { nextCursor: "p2" },
  });
  observers.get("h2").snapshot({
    entries: [{ agent: { id: "b1", pendingPermissions: [{}] } }],
    pageInfo: { nextCursor: null },
  });
  assert.equal(latest.has(hostAgentKey("h1", "a1")), true);
  assert.equal(latest.has(hostAgentKey("h2", "b1")), true);

  // Live update clears a2 BEFORE page 2 resolves.
  observers.get("h1").update({
    type: "agent_update",
    payload: { kind: "upsert", agent: { id: "a2", pendingPermissions: [] } },
  });
  resolveSecondPage();
  await flushMicrotasks();

  assert.equal(latest.has(hostAgentKey("h1", "a2")), false);
  assert.equal(latest.has(hostAgentKey("h1", "a3")), true);

  // Host error clears only h1 keys, leaving h2 intact.
  observers.get("h1").error();
  assert.equal(latest.has(hostAgentKey("h1", "a1")), false);
  assert.equal(latest.has(hostAgentKey("h1", "a3")), false);
  assert.equal(latest.has(hostAgentKey("h2", "b1")), true);

  // Cleanup aborts and explicitly releases both host subscriptions.
  stop();
  await flushMicrotasks();
  assert.deepEqual(released.sort(), ["h1", "h2"]);
});

test("watchHostPermissions releases subscription if aborted while agents.list is still in flight", async () => {
  let resolveList;
  let released = false;
  const stop = watchHostPermissions(
    ["h1"],
    () => ({
      list: () =>
        new Promise((resolve) => {
          resolveList = () =>
            resolve({
              entries: [],
              pageInfo: {},
              subscription: {
                subscribe() {},
                async release() {
                  released = true;
                },
              },
            });
        }),
    }),
    () => {},
  );
  stop();
  resolveList();
  await flushMicrotasks();
  assert.equal(released, true);
});
