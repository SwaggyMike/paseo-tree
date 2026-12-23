import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFile, mkdtemp, readdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

// The server files import each other without extensions, like Paseo's bundler.
const { outputFiles } = await build({
  stdin: {
    contents:
      'export * from "./server/journal";export * from "./server/mover";export * from "./server/transfer";',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  packages: "external",
});
const { createJournal, createMover, resume } = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      outputFiles[0].text.replaceAll(
        '"zod"',
        JSON.stringify(import.meta.resolve("zod")),
      ),
    ).toString("base64")
);

const AGENT = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const request = { host: "host", agent: AGENT, source: "A", dest: "B" };

const chat = (patch = {}) => ({
  id: AGENT,
  provider: "claude",
  cwd: "/home",
  workspaceId: "A",
  status: "idle",
  labels: {},
  pendingPermissions: [],
  persistence: { sessionId: "session" },
  lastUserMessageAt: "1",
  ...patch,
});

const entry = (type, timestamp) => ({ type, timestamp });

const lost = () =>
  Object.assign(new Error("Connection lost"), {
    name: "DaemonConnectionError",
  });

// Behaves like the daemon: refuses to import an active chat, rolls back a
// failed import, and restores a chat into the workspace it had.
function fakeDaemon(chats = [chat()], hooks = {}) {
  const state = {
    chats: chats.map((entry) => ({ ...entry })),
    calls: [],
    folders: { A: "/home", B: "/home", C: "/home" },
    queued: 0,
    scheduled: false,
    history: [entry("prompt", "1"), entry("answer", "2")],
    clock: 0,
  };
  const find = (id) => state.chats.find((entry) => entry.id === id);
  const step = async (name, ...args) => {
    state.calls.push(name);
    await hooks[name]?.(state, ...args);
  };
  const daemon = {
    host: "host",
    version: "0.22.0",
    chat: async (id) => {
      await step("chat");
      const found = find(id);
      return found ? { ...found } : null;
    },
    history: async (id) => {
      await step("history", id);
      return state.history.map((entry) => ({ ...entry }));
    },
    chats: async () => state.chats,
    directory: async (id) => state.folders[id] ?? null,
    queued: async () => state.queued,
    scheduled: async () => state.scheduled,
    archive: async (id) => {
      await step("archive", id);
      const found = find(id);
      found.archivedAt = "archived-" + ++state.clock;
      const receipt = found.archivedAt;
      await step("archived", id);
      return receipt;
    },
    restore: async (id) => {
      await step("restore", id);
      delete find(id).archivedAt;
    },
    adopt: async ({ session }, workspace) => {
      await step("adopt", workspace);
      const same = state.chats.filter(
        (entry) => entry.persistence?.sessionId === session,
      );
      if (same.some((entry) => !entry.archivedAt)) {
        throw new Error("Provider session is already imported: " + session);
      }
      if (state.broken) throw new Error("Could not load the session");
      delete same[0].archivedAt;
      same[0].workspaceId = workspace;
      await step("adopted", workspace);
      return same[0].id;
    },
    close: async () => {
      state.calls.push("close");
    },
  };
  return { state, daemon, find };
}

async function setup(chats, hooks, options) {
  const directory = await mkdtemp(join(tmpdir(), "paseo-tree-test-"));
  const fake = fakeDaemon(chats, hooks);
  const journal = createJournal(directory);
  const mover = createMover({
    connect: async () => fake.daemon,
    journal,
    recoveryDelays: [0, 0, 0],
    ...options,
  });
  return {
    ...fake,
    directory,
    journal,
    mover,
    files: () => readdir(directory),
    clean: async () => {
      mover.stop();
      await rm(directory, { recursive: true });
    },
  };
}

test("moves an idle or closed chat and keeps its ID", async () => {
  for (const status of ["idle", "closed", "error"]) {
    const run = await setup([chat({ status })]);
    assert.deepEqual(await run.mover.move(request), { status: "moved" });
    assert.equal(run.find(AGENT).workspaceId, "B");
    assert.equal(run.find(AGENT).archivedAt, undefined);
    assert.deepEqual(await run.files(), []);
    assert.equal(run.state.calls.at(-1), "close");
    await run.clean();
  }
});

test("treats a chat that is already there as moved without touching it", async () => {
  const run = await setup([chat({ workspaceId: "B", status: "running" })]);
  assert.deepEqual(await run.mover.move(request), { status: "moved" });
  assert.equal(run.state.calls.includes("archive"), false);
  await run.clean();
});

test("waits while archiving would stop or hide something", async () => {
  const cases = [
    { status: "running" },
    { status: "initializing" },
    { activeTurn: { id: "turn" } },
    { nextTurnPending: true },
    { pendingPermissions: [{}] },
    { backgroundWork: { count: 1 } },
    { waitingOn: 1 },
    { requiresAttention: true },
    { persistence: null },
  ];
  for (const patch of cases) {
    const run = await setup([chat(patch)]);
    const outcome = await run.mover.move(request);
    assert.equal(outcome.status, "wait", JSON.stringify(patch));
    assert.ok(outcome.message);
    assert.equal(run.state.calls.includes("archive"), false);
    await run.clean();
  }
  const run = await setup();
  run.state.queued = 1;
  assert.equal((await run.mover.move(request)).status, "wait");
  assert.equal(run.state.calls.includes("archive"), false);
  await run.clean();
});

test("a reply counts as read up to the activity the user saw", async () => {
  const unread = {
    requiresAttention: true,
    attentionReason: "finished",
    attentionTimestamp: "2026-12-21T10:00:00.000Z",
  };
  const cases = [
    [unread, "2026-12-21T10:00:00.000Z", "moved"],
    [unread, "2026-12-21T09:59:59.999Z", "wait"],
    [
      { ...unread, attentionTimestamp: null },
      "2026-12-21T10:00:00.000Z",
      "wait",
    ],
    [
      { ...unread, attentionReason: "permission" },
      "2027-01-01T00:00:00Z",
      "wait",
    ],
  ];
  for (const [patch, read, status] of cases) {
    const run = await setup([chat(patch)]);
    assert.equal((await run.mover.move({ ...request, read })).status, status);
    await run.clean();
  }
});

test("leaves chats alone that a move would damage", async () => {
  const child = chat({
    id: OTHER,
    persistence: { sessionId: "other" },
    workspaceId: "C",
    labels: { "paseo.parent-agent-id": AGENT },
  });
  const cases = [
    [[chat({ labels: { "paseo.parent-agent-id": OTHER } })]],
    [[chat({ status: "running" }), child]],
    [[chat({ background: true })]],
    [[chat({ providerUnavailable: true })]],
    [[chat(), chat({ id: OTHER, archivedAt: "1" })]],
    [[chat()], { scheduled: true }],
    [[chat()], { folders: { A: "/home", B: "/other" } }],
  ];
  for (const [chats, patch] of cases) {
    const run = await setup(chats);
    Object.assign(run.state, patch);
    const outcome = await run.mover.move(request);
    assert.equal(outcome.status, "stays", JSON.stringify(chats));
    assert.equal(run.state.calls.includes("archive"), false);
    await run.clean();
  }
  const settled = await setup([chat(), { ...child, archivedAt: "1" }]);
  assert.equal((await settled.mover.move(request)).status, "moved");
  await settled.clean();
});

test("accepts another path to the same folder", async () => {
  const directory = await mkdtemp(join(tmpdir(), "paseo-tree-dir-"));
  await symlink(tmpdir(), join(directory, "link"));
  const run = await setup([chat({ cwd: tmpdir() })]);
  run.state.folders.A = tmpdir();
  run.state.folders.B = join(directory, "link");
  assert.equal((await run.mover.move(request)).status, "moved");
  await run.clean();
  await rm(directory, { recursive: true });
});

test("refuses a wrong host, a missing destination and an archived chat", async () => {
  const run = await setup();
  assert.equal(
    (await run.mover.move({ ...request, host: "remote" })).status,
    "stays",
  );
  assert.equal(
    (await run.mover.move({ ...request, dest: "gone" })).status,
    "failed",
  );
  run.find(AGENT).archivedAt = "1";
  assert.equal((await run.mover.move(request)).status, "failed");
  assert.equal(run.state.calls.includes("archive"), false);
  await run.clean();
});

test("puts the chat back when the import fails", async () => {
  const run = await setup();
  run.state.broken = true;
  const outcome = await run.mover.move(request);
  assert.equal(outcome.status, "failed");
  assert.match(outcome.message, /where it was/);
  assert.equal(run.find(AGENT).workspaceId, "A");
  assert.equal(run.find(AGENT).archivedAt, undefined);
  assert.deepEqual(await run.files(), []);
  await run.clean();
});

test("keeps the chat when archiving fails", async () => {
  const run = await setup([chat()], {
    archive: () => {
      throw Object.assign(new Error("Archive refused"), {
        name: "DaemonRpcError",
      });
    },
  });
  assert.equal((await run.mover.move(request)).status, "failed");
  assert.equal(run.state.calls.includes("adopt"), false);
  assert.deepEqual(await run.files(), []);
  await run.clean();
});

test("confirms an import after a lost reply", async () => {
  for (const name of ["adopted"]) {
    let dropped = false;
    const run = await setup([chat()], {
      [name]: () => {
        if (dropped) return;
        dropped = true;
        throw lost();
      },
    });
    assert.deepEqual(await run.mover.move(request), { status: "moved" });
    assert.equal(run.find(AGENT).workspaceId, "B");
    assert.deepEqual(await run.files(), []);
    await run.clean();
  }
});

test("a message during the move leaves the chat active where it was", async () => {
  const run = await setup([chat()], {
    adopt: (state) => {
      delete state.chats[0].archivedAt;
      state.chats[0].status = "running";
    },
  });
  const outcome = await run.mover.move(request);
  assert.equal(outcome.status, "wait");
  assert.equal(run.find(AGENT).workspaceId, "A");
  assert.equal(run.state.calls.filter((call) => call === "archive").length, 1);
  assert.deepEqual(await run.files(), []);
  await run.clean();
});

test("stops when a run starts during the checks", async () => {
  let reads = 0;
  const run = await setup([chat()], {
    chat: (state) => {
      if (++reads === 2) state.chats[0].status = "running";
    },
  });
  assert.equal((await run.mover.move(request)).status, "wait");
  assert.equal(run.state.calls.includes("archive"), false);
  await run.clean();
});

test("reports a message that the archive stopped", async () => {
  const cases = {
    // The chat noticed the message in time.
    noticed: { archive: (state) => (state.chats[0].lastUserMessageAt = "2") },
    // It was already closing, so only the conversation has the message.
    unnoticed: {
      archived: (state) => state.history.push(entry("prompt", "3")),
    },
    // A second message is being answered, the first one never was.
    followed: {
      adopted: (state) => {
        state.history.push(entry("prompt", "3"));
        state.history.push(entry("prompt", "4"));
        state.chats[0].status = "running";
      },
    },
    unreadable: {
      history: (state) => {
        if (state.calls.includes("adopt")) throw new Error("No history");
      },
    },
  };
  for (const [name, hooks] of Object.entries(cases)) {
    const run = await setup([chat()], hooks);
    const warned = [];
    const outcome = await run.mover.move(request, async (id) => {
      warned.push(id);
    });
    assert.equal(outcome.status, "moved", name);
    assert.match(outcome.message, /Send it again/, name);
    assert.deepEqual(warned, [AGENT], name);
    assert.deepEqual(await run.files(), [], name);
    await run.clean();
  }
});

test("a stopped message is reported when the chat stays, with an interruption notice", async () => {
  const notifications = [];
  const run = await setup(
    [chat()],
    {
      archived: (state) => state.history.push(entry("prompt", "3")),
    },
    { warn: async (agent) => notifications.push(agent) },
  );
  run.state.broken = true;
  const outcome = await run.mover.move(request, async () => {
    throw Error("No notes");
  });
  assert.deepEqual(notifications, [AGENT]);
  assert.equal(outcome.status, "failed");
  assert.match(outcome.message, /where it was.*Send it again/);
  assert.deepEqual(await run.files(), []);
  await run.clean();
});

test("says nothing about a message that gets its answer", async () => {
  const answers = {
    running: (state) => {
      state.history.push(entry("prompt", "3"));
      state.chats[0].status = "running";
    },
    answered: (state) => {
      state.history.push(entry("prompt", "3"));
      state.history.push(entry("answer", "4"));
    },
    late: (state) => {
      state.history.push(entry("prompt", "3"));
      setTimeout(() => (state.chats[0].status = "running"), 100);
    },
  };
  for (const adopted of Object.values(answers)) {
    const run = await setup([chat()], { adopted });
    const outcome = await run.mover.move(request, async () => assert.fail());
    assert.deepEqual(outcome, { status: "moved" });
    await run.clean();
  }
});

test("a restart still reports a stopped message", async () => {
  const warned = [];
  const run = await setup([chat({ archivedAt: "archived-1" })], undefined, {
    warn: async (id) => warned.push(id),
  });
  run.state.history.push(entry("prompt", "3"));
  await run.journal.write({ ...record, since: "2" });
  run.mover.recover();
  for (let i = 0; (await run.files()).length; i++) {
    assert.ok(i < 400);
    await new Promise((done) => setTimeout(done, 5));
  }
  assert.equal(run.find(AGENT).workspaceId, "B");
  assert.deepEqual(warned, [AGENT]);
  await run.clean();
});

test("stops when a message is queued during the checks", async () => {
  const run = await setup([chat()], {
    history: (state) => (state.queued = 1),
  });
  assert.equal((await run.mover.move(request)).status, "wait");
  assert.equal(run.state.calls.includes("archive"), false);
  await run.clean();
});

test("never archives an unexpected import ID", async () => {
  const run = await setup();
  const adopt = run.daemon.adopt;
  run.state.chats.push(chat({ id: OTHER, archivedAt: "1" }));
  run.daemon.chats = async () => [run.find(AGENT)];
  run.daemon.adopt = async (...args) => {
    run.state.chats.reverse();
    return adopt(...args);
  };
  assert.equal((await run.mover.move(request)).status, "review");
  assert.equal(run.find(OTHER).archivedAt, undefined);
  assert.equal((await run.journal.read(AGENT)).review, true);
  await run.clean();
});

test("runs one move per chat and rejects another destination", async () => {
  let release;
  const run = await setup([chat()], {
    archived: () => new Promise((done) => (release = done)),
  });
  const first = run.mover.move(request);
  const second = run.mover.move(request);
  while (!release) await new Promise((done) => setImmediate(done));
  const other = await run.mover.move({ ...request, dest: "C" });
  assert.equal(other.status, "failed");
  assert.match(other.message, /already moving/);
  release();
  assert.deepEqual(await Promise.all([first, second]), [
    { status: "moved" },
    { status: "moved" },
  ]);
  assert.equal(run.state.calls.filter((call) => call === "archive").length, 1);
  await run.clean();
});

// Like the sidebar, keep polling if the work needs more than one RPC window.
// A heavily loaded host can take multiple test windows just to write the journal.
async function finishMove(mover) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const outcome = await mover.move({ ...request, resume: true });
    if (outcome.status !== "moving") return outcome;
  }
  assert.fail("The move did not settle");
}

test("answers before Paseo's time limit and hands over the result later", async (t) => {
  const { promise, resolve: release } = Promise.withResolvers();
  const run = await setup(
    [chat()],
    { archived: () => promise },
    { patience: 20 },
  );
  t.after(run.clean);
  run.state.broken = true;
  assert.deepEqual(await run.mover.move(request), { status: "moving" });
  release();
  const outcome = await finishMove(run.mover);
  assert.equal(outcome.status, "failed");
  assert.equal(run.state.calls.filter((call) => call === "archive").length, 1);
});

const record = {
  host: "host",
  archivedAt: "archived-1",
  agent: AGENT,
  provider: "claude",
  session: "session",
  cwd: "/home",
  source: "A",
  dest: "B",
};

test("a restart finishes the move from every point it can stop at", async () => {
  const points = [
    // Before the archive, after it, and after the import.
    [chat(), "A"],
    [chat({ archivedAt: "archived-1" }), "B"],
    [chat({ workspaceId: "B" }), "B"],
  ];
  for (const [state, workspace] of points) {
    const run = await setup([state]);
    await run.journal.write(record);
    run.mover.recover();
    for (let i = 0; (await run.files()).length; i++) {
      assert.ok(i < 400);
      await new Promise((done) => setTimeout(done, 5));
    }
    assert.equal(run.find(AGENT).workspaceId, workspace);
    assert.equal(run.find(AGENT).archivedAt, undefined);
    await run.clean();
  }
});

test("a restart leaves a chat alone that was archived again since", async () => {
  const run = await setup([chat({ archivedAt: "later" })]);
  await run.journal.write({ ...record, archivedAt: "archived-1" });
  const outcome = await resume(
    run.daemon,
    run.journal,
    await run.journal.read(AGENT),
  );
  assert.equal(outcome.status, "failed");
  assert.equal(run.find(AGENT).archivedAt, "later");
  assert.deepEqual(await run.files(), []);
  await run.clean();
});

test("keeps the record until the daemon confirms where the chat is", async () => {
  const run = await setup([chat({ archivedAt: "archived-1" })], {
    adopt: () => {
      throw lost();
    },
  });
  await run.journal.write(record);
  const outcome = await resume(run.daemon, run.journal, record);
  assert.equal(outcome.status, "review");
  assert.deepEqual(await run.files(), [AGENT + ".json"]);
  await run.clean();
});

test("falls back when the daemon connection is unavailable", async () => {
  const run = await setup([chat()], undefined, {
    connect: async () => {
      throw new Error("No such module");
    },
  });
  assert.equal((await run.mover.move(request)).status, "stays");
  await run.clean();
});

test("title writes and archive/import cannot overlap in either order", async () => {
  const run = await setup([chat()]);
  try {
    const order = [];
    const write = async () => {
      const before = run.find(AGENT).workspaceId;
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(run.find(AGENT).workspaceId, before);
      assert.equal(run.find(AGENT).archivedAt, undefined);
      order.push(before);
      return true;
    };
    const first = run.mover.edit(AGENT, write);
    const move = run.mover.move(request);
    assert.equal(await first, true);
    assert.equal((await move).status, "moved");
    const back = run.mover.move({ ...request, source: "B", dest: "A" });
    const last = run.mover.edit(AGENT, write);
    assert.equal((await back).status, "moved");
    assert.equal(await last, true);
    assert.deepEqual(order, ["A", "A"]);
  } finally {
    await run.clean();
  }
});

test("a direct retry also respects a newer archive", async (t) => {
  const run = await setup([chat({ archivedAt: "newer" })]);
  t.after(run.clean);
  await run.journal.write({ ...record, archivedAt: "older" });
  assert.equal((await run.mover.move(request)).status, "failed");
  assert.equal(run.find(AGENT).archivedAt, "newer");
  assert.equal(run.state.calls.includes("adopt"), false);
  assert.deepEqual(await run.files(), []);
});

test("unknown versions never archive or resume", async (t) => {
  const run = await setup();
  t.after(run.clean);
  run.daemon.version = "0.23.0";
  assert.equal((await run.mover.move(request)).status, "stays");
  assert.deepEqual(run.state.calls, ["close"]);
});
test("late archive without a receipt stays journaled even after another archive", async (t) => {
  const run = await setup();
  t.after(run.clean);
  run.daemon.archive = async () => {
    throw lost();
  };
  assert.equal((await run.mover.move(request)).status, "review");
  assert.ok((await run.journal.read(AGENT)).requestedAt);
  for (const archivedAt of [undefined, "later", "even later"]) {
    run.find(AGENT).archivedAt = archivedAt;
    assert.equal(
      (await run.mover.move({ ...request, resume: true })).status,
      "review",
    );
    assert.ok(await run.mover.pending("B"));
  }
  assert.ok(!run.state.calls.includes("adopt"));
});
test("receipt, host, session, directory and identity gate recovery", async (t) => {
  for (const mutation of [
    "host",
    "session",
    "directory",
    "receipt",
    "duplicate",
  ]) {
    const run = await setup(undefined, {
      archived(state) {
        if (mutation === "receipt") state.chats[0].archivedAt = "later";
        if (mutation === "host") run.daemon.host = "different";
        if (mutation === "session")
          state.chats[0].persistence = { sessionId: "new" };
        if (mutation === "directory") state.folders.B = "/other";
        if (mutation === "duplicate") state.chats.push(chat({ id: OTHER }));
      },
    });
    t.after(run.clean);
    await run.mover.move(request);
    assert.ok(!run.state.calls.includes("adopt"));
    assert.ok(!run.state.calls.includes("restore"));
    assert.ok(run.find(AGENT).archivedAt);
  }
});
test("a queue change during journal flush blocks archive", async (t) => {
  const run = await setup();
  t.after(run.clean);
  const save = run.journal.write;
  run.journal.write = async (r) => {
    await save(r);
    run.state.queued++;
  };
  assert.equal((await run.mover.move(request)).status, "wait");
  assert.ok(!run.state.calls.includes("archive"));
  assert.deepEqual(await run.files(), []);
});
test("a poll after a reverse move never repeats the first move", async (t) => {
  const run = await setup();
  t.after(run.clean);
  await run.mover.move(request);
  await run.mover.move({ ...request, source: "B", dest: "A" });
  assert.equal(
    (await run.mover.move({ ...request, resume: true })).status,
    "failed",
  );
  assert.equal(run.find(AGENT).workspaceId, "A");
});
test("time limit includes edit wait and shares only active work", async (t) => {
  const run = await setup(undefined, {}, { patience: 10 });
  t.after(run.clean);
  const gate = Promise.withResolvers();
  const edit = run.mover.edit(AGENT, () => gate.promise);
  assert.deepEqual(await run.mover.move(request), { status: "moving" });
  assert.ok(await run.mover.pending("A"));
  gate.resolve(true);
  await edit;
  assert.equal((await finishMove(run.mover)).status, "moved");
  assert.equal(run.state.calls.filter((c) => c === "archive").length, 1);
});
test("recovery continues at capped delay and falls back to notification", async (t) => {
  let calls = 0;
  const notices = [];
  const run = await setup(
    [chat({ archivedAt: "archived-1" })],
    {},
    {
      recoveryDelays: [0, 5],
      warn: async (id) => notices.push(id),
    },
  );
  t.after(run.clean);
  await run.journal.write({ ...record, interrupted: true });
  run.daemon.adopt = async () => {
    if (++calls < 5) throw lost();
    const c = run.find(AGENT);
    delete c.archivedAt;
    c.workspaceId = "B";
    return AGENT;
  };
  run.mover.recover();
  for (let i = 0; (await run.files()).length; i++) {
    assert.ok(i < 300);
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.deepEqual(notices, [AGENT]);
});

test("an unreadable record protects archival while other moves recover", async (t) => {
  const run = await setup([chat({ archivedAt: "archived-1" })]);
  t.after(run.clean);
  await writeFile(join(run.directory, OTHER + ".json"), "invalid");
  await run.journal.write(record);
  run.mover.recover();
  for (let n = 0; await run.journal.read(AGENT); n++) {
    assert.ok(n < 80);
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(run.find(AGENT).workspaceId, "B");
  assert.ok(await run.mover.pending("A"));
  assert.deepEqual(await run.files(), [OTHER + ".json"]);
});
test("a receiptless legacy record is preserved and reported once after restart", async (t) => {
  const warnings = [];
  const run = await setup(
    undefined,
    {},
    { review: async (agent) => warnings.push(agent), recoveryDelays: [0, 5] },
  );
  t.after(run.clean);
  const old = { ...record };
  delete old.host;
  delete old.archivedAt;
  await run.journal.write(old);
  run.mover.recover();
  for (let n = 0; !warnings.length; n++) {
    assert.ok(n < 50);
    await new Promise((r) => setTimeout(r, 5));
  }
  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(warnings, [AGENT]);
  assert.deepEqual(await run.journal.read(AGENT), old);
  assert.deepEqual(run.state.calls, []);
});
test("an import failure cannot roll back a newer independent archive", async (t) => {
  const run = await setup(undefined, {
    adopt(state) {
      state.chats[0].archivedAt = "newer";
      throw Error("rejected");
    },
  });
  t.after(run.clean);
  assert.equal((await run.mover.move(request)).status, "review");
  assert.equal(run.find(AGENT).archivedAt, "newer");
  assert.ok(!run.state.calls.includes("restore"));
});
test("an unrelated provider handle and a mismatched source stay put", async (t) => {
  const run = await setup();
  t.after(run.clean);
  run.find(AGENT).persistence.provider = "different";
  assert.equal((await run.mover.move(request)).status, "stays");
  run.find(AGENT).persistence.provider = "claude";
  run.state.folders.A = "/other";
  assert.equal((await run.mover.move(request)).status, "stays");
  assert.ok(!run.state.calls.includes("archive"));
});
