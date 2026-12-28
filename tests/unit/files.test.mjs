import { test } from "node:test";
import assert from "node:assert/strict";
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

test("a reused tab cannot be closed by a stale menu", () => {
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
  state.tabs = [{ ...tab, params: { path: "other.txt" } }];
  assert.throws(actions.close, /file tab changed/);
  assert.equal(closed, false);
});

test("closing a file needs only its tab, even without a workspace path", () => {
  const tab = { id: "file", panelId: "paseo/file", params: {} };
  const closed = [];
  const ctx = {
    client: {
      workspaceLayout: () => ({
        get: () => ({ tabs: [tab] }),
        close: (id) => closed.push(id),
      }),
    },
  };
  const actions = fileActions(
    ctx,
    { hostId: "remote", id: "w" },
    undefined,
    tab,
  );
  assert.equal(actions.reveal, undefined);
  actions.close();
  assert.deepEqual(closed, ["file"]);
});
