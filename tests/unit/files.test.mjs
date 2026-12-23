import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { handleFileTrash } from "../../server/files.ts";
import {
  filePaths,
  fileActions,
} from "../../client/features/tree/fileActions.ts";

test("file panels expose absolute paths and relative Explorer targets", () => {
  assert.deepEqual(filePaths("/repo", "docs/notes.txt"), {
    path: "/repo/docs/notes.txt",
    relative: "docs/notes.txt",
  });
  assert.deepEqual(filePaths("/repo/", "/repo/docs/notes.txt"), {
    path: "/repo/docs/notes.txt",
    relative: "docs/notes.txt",
  });
  assert.deepEqual(filePaths("C:\\Work", "C:\\Work\\dir\\A.txt"), {
    path: "C:\\Work\\dir\\A.txt",
    relative: "dir/A.txt",
  });
  for (const path of [
    "../outside",
    "/repo2/x",
    "dir/../x",
    "~/.config/a",
    "dir\\child",
    "",
    undefined,
  ]) {
    assert.equal(filePaths("/repo", path).relative, undefined);
  }
});

test("a reused tab cannot be closed or trashed by a stale menu", () => {
  let closed = false;
  const tab = { id: "id", panelId: "paseo/file", params: { path: "one.txt" } };
  const state = { tabs: [tab] };
  const ctx = {
    localHost: "h",
    client: {
      workspaceLayout: () => ({
        get: () => state,
        close: () => {
          closed = true;
        },
      }),
    },
  };
  const actions = fileActions(ctx, { hostId: "h", id: "w" }, "/repo", tab);
  assert.equal(actions.check(), true);
  state.tabs.push({
    ...tab,
    id: "another",
    modified: true,
    params: { path: "/repo/one.txt" },
  });
  assert.equal(actions.check(), false);
  state.tabs = [{ ...tab, params: { path: "other.txt" } }];
  assert.throws(actions.check);
  assert.throws(actions.close);
  assert.equal(closed, false);
  assert.equal(
    fileActions(ctx, { hostId: "remote", id: "w" }, "/repo", tab).target,
    undefined,
  );
});

test("trash is scoped, version checked and recoverable without touching neighboring files", async (t) => {
  const root = await realpath(
    await mkdtemp(join(process.env.RUNNER_TEMP || tmpdir(), "tree-file-menu-")),
  );
  t.after(() => rm(root, { recursive: true, force: true }));
  const home = join(root, ".paseo");
  const dir = join(root, "work");
  const file = join(dir, "notes.txt");
  const other = join(dir, "keep.txt");
  const outside = join(root, "outside.txt");
  const entry = { id: "w", workspaceDirectory: dir };
  const context = {
    paseo: {
      hosts: { list: async () => ({ self: { serverId: "host" } }) },
      workspaces: { ref: () => ({ refresh: async () => entry }) },
    },
  };
  const request = (fields = {}) =>
    handleFileTrash(
      { host: "host", workspace: "w", path: file, ...fields },
      context,
      home,
      async () => false,
    );
  await mkdir(home);
  await mkdir(dir);
  await mkdir(join(dir, ".git"));
  await writeFile(join(dir, ".git", "config"), "private");
  await writeFile(join(home, "state"), "state");
  await writeFile(outside, "outside");
  await writeFile(other, "keep");
  await writeFile(file, "test");
  if (process.platform !== "win32") {
    await symlink(outside, join(dir, "link"));
    await symlink(dir, join(dir, "alias"));
    assert.ok((await request({ path: join(dir, "link") })).error);
    assert.ok((await request({ path: join(dir, "alias", "notes.txt") })).error);
  }
  const before = await readdir(dir);
  for (const fields of [
    { path: dir },
    { path: outside },
    { path: join(dir, ".git", "config") },
    { path: join(dir, ".git") },
    { host: "remote" },
    { workspace: "other" },
    { path: "notes.txt" },
  ]) {
    assert.ok((await request(fields)).error);
  }
  entry.workspaceDirectory = root;
  assert.ok((await request({ path: join(home, "state") })).error);
  entry.workspaceDirectory = dir;
  entry.archivingAt = "now";
  assert.ok((await request()).error);
  delete entry.archivingAt;
  const preview = await request();
  assert.ok(preview.version);
  assert.deepEqual(await readdir(dir), before);
  assert.ok((await request({ path: other, expected: preview.version })).error);
  await writeFile(file, "changed");
  assert.ok((await request({ expected: preview.version })).error);
  assert.deepEqual(await readdir(dir), before);
  const fresh = await request();
  assert.deepEqual(await request({ expected: fresh.version }), {
    removed: true,
  });
  assert.deepEqual(
    await readdir(dir),
    before.filter((n) => n !== "notes.txt"),
  );
  assert.equal(await readFile(other, "utf8"), "keep");
  assert.equal(await readFile(outside, "utf8"), "outside");
  const entries = await readdir(fresh.destination);
  assert.equal(entries.length, 1);
  const saved = join(fresh.destination, entries[0]);
  assert.equal(await readFile(join(saved, "original-path.txt"), "utf8"), file);
  assert.equal(
    await readFile(join(saved, "contents", "notes.txt"), "utf8"),
    "changed",
  );
  assert.ok((await request({ expected: fresh.version })).error);
});
