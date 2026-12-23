// Exercise Paseo's own resolver with a dependency-free copy of the committed tree.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";

const socket = createServer();
socket.listen(0, "127.0.0.1");
await once(socket, "listening");
const listen = "127.0.0.1:" + socket.address().port;
socket.close();

const home = mkdtempSync(
  join(process.env.RUNNER_TEMP || "/var/tmp", "tree-install-"),
);
const dir = join(home, "repo");
const env = {
  PATH: process.env.PATH,
  HOME: home,
  TMPDIR: home,
  PASEO_HOME: join(home, ".paseo"),
  PASEO_LISTEN: listen,
  PASEO_WEB_UI_ENABLED: "true",
  PASEO_RELAY_ENABLED: "false",
  PASEO_DISABLE_TELEMETRY: "1",
  GIT_ALLOW_PROTOCOL: "file",
  GIT_TERMINAL_PROMPT: "0",
  GIT_CONFIG_NOSYSTEM: "1",
};
const run = (command, args, input) =>
  execFileSync(command, args, {
    env,
    input,
    timeout: 60000,
    maxBuffer: 4 * 1024 * 1024,
  });
const git = (...args) =>
  run("git", ["-C", dir, ...args])
    .toString()
    .trim();
const plugin = (...args) => run("paseo", ["plugin", ...args]).toString();
const commit = () => {
  git("add", ".");
  git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "-m",
    "Fixture",
  );
};
let daemon, browser;
try {
  mkdirSync(dir);
  mkdirSync(env.PASEO_HOME);
  writeFileSync(
    join(env.PASEO_HOME, "config.json"),
    JSON.stringify({ pluginsEnabled: true }),
  );
  run("tar", ["-C", dir, "-xf", "-"], run("git", ["archive", "HEAD"]));
  git("init", "-b", "main");
  commit();
  // Git transport is restricted to local files, including during updates.
  git(
    "config",
    "--global",
    "url.file://" + dir + ".insteadOf",
    "https://github.com/fixture/paseo-tree.git",
  );
  daemon = spawn("paseo", ["daemon", "run"], { env, stdio: "ignore" });
  const url = "http://" + listen + "/";
  for (let n = 0; n < 100; n++) {
    if (daemon.exitCode !== null) throw Error("Test daemon exited");
    if (
      await fetch(url).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await delay(300);
  }
  plugin("install", "git:fixture/paseo-tree");
  const active = () => {
    const [tree] = JSON.parse(plugin("ls", "--json"));
    assert.equal(tree.status, "running");
    assert.ok(JSON.stringify(tree).includes(git("rev-parse", "HEAD")));
  };
  active();
  writeFileSync(join(dir, "UPDATE"), "second revision");
  commit();
  plugin("update", "paseo-tree", "--yes");
  plugin("reload", "paseo-tree");
  active();

  const demo = join(home, "Demo");
  mkdirSync(demo);
  run("paseo", [
    "workspace",
    "create",
    "--isolation",
    "local",
    "--path",
    demo,
    "--title",
    "Sample",
  ]);
  browser = await chromium.launch({ executablePath: process.env.BROWSER, env });
  const page = await browser.newPage();
  await page.route("**/*", (r) =>
    r.request().url().startsWith(url) ? r.continue() : r.abort(),
  );
  await page.goto(url);
  const text = (value) =>
    page.getByText(value, { exact: true }).first().click();
  const button = (value) =>
    page.getByLabel(value, { exact: true }).first().click();
  await text("Allow");
  await button("Settings");
  await text("Sidebar");
  await text("Default view");
  await text("Workspace Tree");
  await button("Back");
  await page.getByLabel("New chat in Sample", { exact: true }).waitFor();
  plugin("remove", "paseo-tree");
  assert.deepEqual(JSON.parse(plugin("ls", "--json")), []);
  console.log("Clean install, update, reload, sidebar and removal passed.");
} finally {
  await browser?.close();
  if (daemon?.exitCode === null && daemon.kill("SIGTERM"))
    await once(daemon, "exit");
  rmSync(home, { recursive: true });
}
