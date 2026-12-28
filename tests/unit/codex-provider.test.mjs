import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { TitleProblem } from "../../server/codex-provider.ts";
import { codexText, generateTitle, UsageLimit } from "../../server/title-model.ts";

const saved = { ...process.env };
const home = mkdtempSync(join(tmpdir(), "codex-provider-"));
// Child processes ignore a replacement process.env object, so edit it in place.
function restoreEnvironment() {
  for (const name of Object.keys(process.env)) delete process.env[name];
  Object.assign(process.env, saved);
}
let server, provider, providerId, requests, reply;

const completed = (output, model = "gateway-deployment-2026") =>
  "data: " +
  JSON.stringify({
    type: "response.completed",
    response: { status: "completed", model, output },
  }) +
  "\n\n";
const message = {
  type: "message",
  content: [{ type: "output_text", text: "Indoor basil" }],
};

// Stands in for `codex app-server` and returns config.json.
const fakeCodex = `#!${process.execPath}
const { readFileSync } = require("node:fs");
const lines = require("node:readline").createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const { id, method } = JSON.parse(line);
  const result = method === "config/read"
    ? { config: JSON.parse(readFileSync(${JSON.stringify(join(home, "config.json"))})) }
    : {};
  if (id) console.log(JSON.stringify({ id, result }));
});
`;

before(async () => {
  mkdirSync(join(home, "bin"));
  writeFileSync(join(home, "bin", "codex"), fakeCodex);
  chmodSync(join(home, "bin", "codex"), 0o755);
  server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({
      url: request.url,
      headers: request.headers,
      body: JSON.parse(body),
    });
    reply(response);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
});
after(() => {
  server.closeAllConnections();
  server.close();
  restoreEnvironment();
  rmSync(home, { recursive: true });
});
beforeEach(() => {
  restoreEnvironment();
  Object.assign(process.env, {
    CODEX_HOME: home,
    PATH: join(home, "bin") + delimiter + saved.PATH,
    EXAMPLE_KEY: "test-key",
  });
  delete process.env.OPENAI_BASE_URL;
  delete process.env.CHATGPT_BASE_URL;
  writeFileSync(
    join(home, "config.toml"),
    'model_provider = "example-gateway"\n',
  );
  rmSync(join(home, ".env"), { force: true });
  providerId = "example-gateway";
  provider = {
    base_url: `http://127.0.0.1:${server.address().port}/openai/v1/`,
    wire_api: "responses",
    env_key: "EXAMPLE_KEY",
  };
  requests = [];
  reply = (response) => response.end(completed([message]));
});

function title(signal = new AbortController().signal) {
  writeFileSync(
    join(home, "config.json"),
    JSON.stringify({
      model_provider: providerId,
      model_providers: { "example-gateway": provider },
    }),
  );
  return generateTitle(
    { provider: "codex", model: "gpt-test" },
    ["How do I grow basil indoors?"],
    signal,
  );
}
const problem = (pattern) => (error) => {
  assert.ok(error instanceof TitleProblem, String(error));
  assert.match(error.message, pattern);
  assert.doesNotMatch(error.message, /127\.0\.0\.1|test-key|private detail/);
  return true;
};

test("a custom provider gets one text-only request with its own settings", async () => {
  provider.query_params = { "api-version": "preview" };
  provider.http_headers = { "x-team": "garden" };
  provider.env_http_headers = { "api-key": "EXAMPLE_KEY", "x-none": "UNSET" };
  assert.equal(await title(), "Indoor basil");
  assert.equal(requests.length, 1);
  const { url, headers, body } = requests[0];
  assert.equal(url, "/openai/v1/responses?api-version=preview");
  assert.equal(headers.authorization, "Bearer test-key");
  assert.equal(headers["api-key"], "test-key");
  assert.equal(headers["x-team"], "garden");
  assert.equal("x-none" in headers, false);
  assert.equal("chatgpt-account-id" in headers, false);
  assert.equal(body.model, "gpt-test");
  assert.equal(body.store, false);
  assert.equal("tools" in body, false);
  assert.equal("tool_choice" in body, false);
});

test("credentials can come from Codex's .env file, a token or a command", async () => {
  delete process.env.EXAMPLE_KEY;
  writeFileSync(join(home, ".env"), "EXAMPLE_KEY=from-file\n");
  await title();
  provider.env_key = null;
  provider.experimental_bearer_token = "from-config";
  await title();
  provider.experimental_bearer_token = null;
  provider.auth = {
    command: process.execPath,
    args: ["-e", "console.log('from-command')"],
  };
  await title();
  assert.deepEqual(
    requests.map((request) => request.headers.authorization),
    ["Bearer from-file", "Bearer from-config", "Bearer from-command"],
  );
});

test("unusable settings stop before any text is sent and name the reason", async () => {
  const cases = [
    [{ env_key: "MISSING_KEY" }, /MISSING_KEY/],
    [{ base_url: null }, /base_url/],
    [{ base_url: "private detail" }, /base_url/],
    [{ wire_api: "chat" }, /Responses API/],
    [{ env_key: null, gateway_oauth: {} }, /sign-in/],
    [{ env_key: null, requires_openai_auth: true }, /sign-in/],
    [
      { env_key: null, auth: { command: join(home, "missing") } },
      /auth command/,
    ],
  ];
  const original = provider;
  for (const [patch, pattern] of cases) {
    provider = { ...original, ...patch };
    await assert.rejects(title(), problem(pattern));
  }
  assert.equal(requests.length, 0);
});

test("provider failures give a safe, specific reason and only quota is a usage limit", async () => {
  const fail = (status, type) => (response) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { type, message: "private detail" } }));
  };
  reply = fail(401, "invalid_api_key");
  await assert.rejects(title(), problem(/HTTP 401.*credentials/));
  reply = fail(429, "rate_limit_exceeded");
  await assert.rejects(title(), problem(/HTTP 429/));
  reply = fail(429, "insufficient_quota");
  await assert.rejects(title(), UsageLimit);
  reply = (response) => {
    response.writeHead(307, { location: "/elsewhere" });
    response.end();
  };
  await assert.rejects(title(), problem(/connect/));
  // Fetch blocks port 1 before connecting. Use a closed ephemeral port.
  const closed = createServer();
  closed.listen(0, "127.0.0.1");
  await once(closed, "listening");
  provider.base_url = `http://127.0.0.1:${closed.address().port}/v1`;
  await new Promise((resolve) => closed.close(resolve));
  await assert.rejects(title(), problem(/ECONNREFUSED/));
});

test("a slow provider stops at the deadline", async () => {
  reply = () => {};
  await assert.rejects(title(AbortSignal.timeout(1500)), {
    name: "TimeoutError",
  });
});

test("a changed OpenAI base URL is refused with a reason", async () => {
  providerId = "openai";
  writeFileSync(
    join(home, "config.toml"),
    'model_provider = "openai"\nopenai_base_url = "https://example.invalid"\n',
  );
  await assert.rejects(title(), problem(/base URL/));
  assert.equal(requests.length, 0);
});

test("streamed items stand in for an empty final output", () => {
  const item =
    "data:" +
    JSON.stringify({ type: "response.output_item.done", item: message }) +
    "\r\n\r\n";
  assert.equal(codexText(item + completed([])), "Indoor basil");
  assert.equal(codexText(completed([])), undefined);
  const tool = { type: "function_call" };
  assert.equal(codexText(completed([tool, message])), undefined);
});
