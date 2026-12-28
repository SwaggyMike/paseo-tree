import { test } from "node:test";
import assert from "node:assert/strict";
import { titleTargets } from "../../shared/title-targets.ts";
import { TitleProblem } from "../../server/codex-provider.ts";
import { createTitles } from "../../server/titles.ts";
import {
  cleanTitle,
  UsageLimit,
  cliLimit,
  codexText,
  codexResponse,
  titleCommand,
  generateTitle,
} from "../../server/title-model.ts";

const first = "How do I grow basil indoors?";
function setup() {
  const chat = {
    id: "a",
    title: first,
    labels: {},
    model: "gpt-test",
    provider: "codex",
    workspaceId: "here",
    lastUserMessageAt: "one",
  };
  const state = {
    chat,
    enabled: true,
    choices: { primaryTitle: "chat", fallbackTitle: "none" },
    notices: [],
    scheduled: false,
    calls: [],
    changes: [],
    messages: [first],
    response: "Indoor basil",
  };
  const daemon = {
    host: "local",
    titleModels: async () => [
      { value: "pi/deepseek/deepseek-flash" },
      { value: "codex/gpt-test" },
    ],
    close: async () => {},
    chat: async () => ({ ...chat }),
    scheduled: async () => state.scheduled,
    rename: async (_, name) => {
      state.changes.push(name);
      chat.title = name;
    },
    titleMessages: async (_, turn) =>
      turn && turn !== "one" ? [] : state.messages,
  };
  const titles = createTitles({
    settings: async () => ({
      enabled: state.enabled,
      aiEnabled: true,
      ...state.choices,
    }),
    notify: async (message) => state.notices.push(message),
    connect: async () => daemon,
    edit: async (_, write) => write(daemon),
    generate: async (chat, messages, signal, currentTitle) => {
      state.calls.push({
        currentTitle,
        model: chat.model,
        provider: chat.provider,
        messages,
        signal,
      });
      return typeof state.response === "function"
        ? state.response()
        : state.response;
    },
  });
  return {
    titles,
    state,
    open: (patch = {}) => titles.created({ ...chat, title: null, ...patch }),
    start: () => titles.first("a", "one"),
    suggest: () =>
      titles.suggest({
        agent: "a",
        host: "local",
        targets: titleTargets(chat, state.choices),
      }),
  };
}

test("only the first message of a new chat gets automatic naming, using its own model", async () => {
  const { titles, state, open, start } = setup();
  open();
  await start();
  state.messages.push("Let's discuss irrigation instead");
  await titles.first("a", "two");
  assert.deepEqual(state.changes, ["Indoor basil"]);
  assert.equal(state.calls.length, 1);
  assert.equal(state.calls[0].currentTitle, undefined);
  assert.equal(state.calls[0].model, "gpt-test");
  assert.equal(state.calls[0].provider, "codex");
});
test("no automatic rename for preexisting, explicitly named, child or background chats", async () => {
  for (const source of [
    null,
    { title: "Mine" },
    { parentAgentId: "p" },
    { background: true },
    { workspaceId: null },
  ]) {
    const { state, open, start } = setup();
    if (source) open(source);
    await start();
    assert.equal(state.calls.length, 0);
  }
});
test("an ineligible or missed first message is never replaced with a later one", async () => {
  for (const patch of [
    { enabled: false },
    { scheduled: true },
    { messages: [] },
    { messages: [first, "new"] },
    { chat: { title: "Already named" } },
    { chat: { archivedAt: "now" } },
    { chat: { labels: { "paseo.schedule-run": "yes" } } },
  ]) {
    const { state, open, start } = setup();
    open();
    if (patch.chat) Object.assign(state.chat, patch.chat);
    else Object.assign(state, patch);
    await start();
    state.enabled = true;
    state.scheduled = false;
    state.messages = [first];
    state.chat.title = first;
    await start();
    assert.equal(state.calls.length, 0);
  }
});
test("a model failure is never retried automatically", async () => {
  const { state, open, start } = setup();
  open();
  state.response = undefined;
  await start();
  state.response = "Late";
  await start();
  assert.equal(state.calls.length, 1);
  assert.deepEqual(state.changes, []);
});
test("discard an automatic result if the user, chat or plugin has moved on", async () => {
  for (const event of [
    "title",
    "model",
    "workspaceId",
    "lastUserMessageAt",
    "provider",
    "archivedAt",
    "stop",
    "off",
    "next",
    "schedule",
    "cancel",
  ]) {
    const { state, open, start, titles } = setup();
    open();
    const late = Promise.withResolvers();
    state.response = late.promise;
    const attempt = start();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(state.calls.length, 1);
    if (event === "stop") titles.stop();
    else if (event === "off") state.enabled = false;
    else if (event === "cancel") titles.cancel("a");
    else if (event === "next") await titles.first("a", "two");
    else if (event === "schedule") state.scheduled = true;
    else state.chat[event] = "changed";
    late.resolve("Late reply");
    await attempt;
    assert.deepEqual(state.changes, [], event);
  }
});
test("later naming uses recent context and current model only by request, never writing", async () => {
  const { state, open, start, suggest, titles } = setup();
  open();
  await start();
  state.chat.provider = "pi";
  state.chat.model = "example/model";
  state.messages = ["Discuss garden irrigation"];
  state.response = "Garden watering";
  await titles.first("a", "two");
  assert.deepEqual(await suggest(), {
    current: "Indoor basil",
    suggestion: "Garden watering",
  });
  assert.equal(state.calls.length, 2);
  assert.equal(state.calls.at(-1).currentTitle, "Indoor basil");
  assert.equal(state.calls.at(-1).model, "example/model");
  assert.deepEqual(state.calls.at(-1).messages, ["Discuss garden irrigation"]);
  assert.deepEqual(state.changes, ["Indoor basil"]);
});
test("wrong host, no messages or unavailable chat never reach the model", async () => {
  const { state, suggest, titles } = setup();
  assert.ok((await titles.suggest({ agent: "a", host: "elsewhere" })).error);
  state.messages = [];
  assert.ok((await suggest()).error);
  state.chat.archivedAt = "now";
  assert.ok((await suggest()).error);
  assert.equal(state.calls.length, 0);
});
test("provider requests never fall through to another model or allow tools", async () => {
  const c = titleCommand("claude", "claude-sonnet-5-6");
  assert.equal(c[c.indexOf("--tools") + 1], "");
  for (const key of [
    "--strict-mcp-config",
    "--no-session-persistence",
    "--disable-slash-commands",
  ])
    assert.ok(c.includes(key));
  const pi = titleCommand("pi", "demo/model");
  for (const key of [
    "--no-tools",
    "--no-extensions",
    "--no-mcp",
    "--no-session",
  ])
    assert.ok(pi.includes(key));
  assert.equal(titleCommand("pi", "--model/other"), undefined);
  assert.equal(titleCommand("claude", "--help"), undefined);
  for (const chat of [
    { provider: "unknown", model: "gpt-demo" },
    { provider: "codex", model: null },
    { provider: "antigravity", model: "other" },
  ])
    assert.equal(
      await generateTitle(chat, [first], new AbortController().signal),
      undefined,
    );
});
test("ignore partial, redirected-model and tool responses, and reject malformed titles", () => {
  const msg = {
    type: "message",
    content: [{ type: "output_text", text: "Indoor basil" }],
  };
  const render = (model, output) =>
    "data: " +
    JSON.stringify({
      type: "response.completed",
      response: { status: "completed", model, output },
    });
  assert.equal(
    codexText(render("gpt-test", [msg]), "gpt-test"),
    "Indoor basil",
  );
  assert.equal(codexText(render("other", [msg]), "gpt-test"), undefined);
  assert.equal(
    codexText(render("gpt-test", [{ type: "tool_call" }, msg]), "gpt-test"),
    undefined,
  );
  assert.equal(
    codexText('data: {"type":"response.output_text.delta"}', "gpt-test"),
    undefined,
  );
  for (const v of [
    "Title: old",
    "Hi\nthere",
    "<b>Label</b>",
    "Error connecting",
    "ab\u202ec",
    "a".repeat(55),
    null,
  ])
    assert.equal(cleanTitle(v), undefined);
  assert.equal(cleanTitle("“Garden planning”"), "Garden planning");
});

const deepseek = "pi/deepseek/deepseek-flash";
const quota = () => {
  throw new UsageLimit();
};

test("explicit usage limits are distinct from bad output and transport errors", () => {
  for (const event of [
    { type: "error", error: { type: "usage_limit_reached" } },
    {
      type: "response.failed",
      response: { error: { code: "insufficient_quota" } },
    },
  ])
    assert.throws(
      () => codexText("data: " + JSON.stringify(event), "gpt-test"),
      UsageLimit,
    );
  assert.equal(
    codexText('data: {"type":"error","code":"server_error"}', "gpt-test"),
    undefined,
  );
  assert.equal(cliLimit("You've hit your limit · resets 6pm"), true);
  assert.equal(cliLimit("Connection timed out"), false);
  assert.equal(cliLimit("Your chat mentions insufficient_quota"), false);
});

test("unsupported chats use only an explicitly selected fallback for both actions", async () => {
  const { state, open, start, suggest } = setup();
  state.chat.provider = "antigravity";
  state.chat.model = "gemini-4-neon";
  assert.ok((await suggest()).error);
  assert.equal(state.calls.length, 0);
  state.choices.fallbackTitle = deepseek;
  open();
  await start();
  await suggest();
  assert.deepEqual(
    state.calls.map((c) => [c.provider, c.model]),
    [
      ["pi", "deepseek/deepseek-flash"],
      ["pi", "deepseek/deepseek-flash"],
    ],
  );
  assert.equal(state.changes.length, 1);
});

test("a quota response retries once with the approved model for auto and manual", async () => {
  for (const manual of [true, false]) {
    const { state, open, start, suggest } = setup();
    state.choices.fallbackTitle = deepseek;
    state.response = () =>
      state.calls.length === 1 ? quota() : "Fallback title";
    if (manual) assert.equal((await suggest()).suggestion, "Fallback title");
    else {
      open();
      await start();
    }
    assert.deepEqual(
      state.calls.map((c) => c.provider),
      ["codex", "pi"],
    );
    assert.equal(state.changes.length, manual ? 0 : 1);
    assert.equal(state.notices.length, 0);
  }
});

test("provider failures, stale consent and duplicate targets never forward excerpts", async () => {
  for (const event of [
    "failure",
    "empty",
    "disabled",
    "new setting",
    "changed chat",
    "duplicate",
    "unavailable",
  ]) {
    const { state, suggest } = setup();
    state.choices.fallbackTitle =
      event === "duplicate"
        ? "codex/gpt-test"
        : event === "disabled"
          ? "none"
          : event === "unavailable"
            ? "pi/missing/model"
            : deepseek;
    state.response = () => {
      if (event === "failure") throw Error("Timed out");
      if (event === "empty") return;
      if (event === "new setting") state.choices.fallbackTitle = "none";
      if (event === "changed chat") state.chat.title = "Renamed";
      quota();
    };
    assert.ok((await suggest()).error);
    assert.equal(state.calls.length, 1, event);
  }
});

test("manual review rejects changed destinations and the override leaves the chat model alone", async () => {
  const { state, titles, suggest } = setup();
  state.choices.primaryTitle = deepseek;
  assert.ok(
    (
      await titles.suggest({
        agent: "a",
        host: "local",
        targets: ["codex/gpt-test"],
      })
    ).error,
  );
  assert.equal(state.calls.length, 0);
  await suggest();
  assert.equal(state.calls[0].provider, "pi");
  assert.equal(state.chat.provider, "codex");
});

test("exhausted fallback gives a useful error and throttles automatic notices", async () => {
  const { state, suggest, open, start } = setup();
  state.choices.fallbackTitle = deepseek;
  state.response = quota;
  for (let i = 0; i < 2; i++) {
    open();
    await start();
  }
  assert.equal(state.notices.length, 1);
  assert.match(state.notices[0], /Fallback model .*usage limit/);
  assert.match((await suggest()).error, /usage limit/);
  assert.equal(state.calls.length, 6);
  assert.equal(state.changes.length, 0);
});

test("Codex 429 uses fallback only for a recognized quota error", async () => {
  const reply = (type, status = 429) =>
    Response.json({ error: { type } }, { status });
  await assert.rejects(
    codexResponse(reply("usage_limit_reached"), "gpt-test"),
    UsageLimit,
  );
  assert.equal(
    await codexResponse(reply("rate_limit_exceeded"), "gpt-test"),
    undefined,
  );
  assert.equal(
    await codexResponse(reply("usage_limit_reached", 401), "gpt-test"),
    undefined,
  );
  assert.equal(
    await codexResponse(new Response("retry", { status: 429 }), "gpt-test"),
    undefined,
  );
});

test("a specific provider problem reaches the user without trying the fallback", async () => {
  const { state, suggest } = setup();
  state.choices.fallbackTitle = deepseek;
  state.response = () => {
    throw new TitleProblem("needs EXAMPLE_KEY.");
  };
  assert.equal((await suggest()).error, "Model gpt-test needs EXAMPLE_KEY.");
  state.response = () => {
    throw new DOMException("Timed out", "TimeoutError");
  };
  assert.match((await suggest()).error, /took too long/);
  assert.equal(state.calls.length, 2);
});
