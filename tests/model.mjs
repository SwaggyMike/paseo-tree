import { test } from "node:test";
import assert from "node:assert/strict";
import { fills, isDark } from "../client/core/palette.ts";
import { insert, ordered, place, regroup } from "../client/core/ordering.ts";
test("Theme formats", () => {
  for (const color of ["#2E3440", "#222", "rgba(32, 42, 53, 1)"]) {
    assert.ok(isDark(color));
  }
  for (const color of ["#fff", "#ECEFF4", "rgb(255,255,255)"]) {
    assert.equal(isDark(color), false);
  }
});

test("Row fills use Paseo's surfaces in dark themes and stay visible in light ones", () => {
  const dark = {
    surface0: "#181b1a",
    surface1: "#1e2120",
    surface2: "#272a29",
    foreground: "#fafafa",
  };
  assert.equal(fills(dark).hover, dark.surface1);
  assert.equal(fills(dark).selected, dark.surface2);
  // Paseo's light sidebar is surface2. These are its own derived steps.
  const light = {
    surface0: "#ffffff",
    surface1: "#fafafa",
    surface2: "#f4f4f5",
    foreground: "#09090b",
  };
  assert.equal(fills(light).hover, "rgb(228, 228, 229)");
  assert.equal(fills(light).selected, "rgb(210, 210, 211)");
});

test("Ordering works in both directions and new workspaces stay visible", () => {
  const keys = ["a", "b", "c"];
  assert.deepEqual(insert(keys, "a", "b", true), ["b", "a", "c"]);
  assert.deepEqual(insert(keys, "c", "a", false), ["c", "a", "b"]);
  assert.deepEqual(insert(keys, "other", "a", true), keys);
  assert.deepEqual(
    ordered(
      keys.map((key) => ({ key })),
      ["c", "missing", "a"],
    ).map((x) => x.key),
    ["c", "a", "b"],
  );
});

test("Insert under a new parent, reorder both ways and drop onto empty parent", () => {
  assert.deepEqual(place(["a", "b"], "x", "b"), ["a", "x", "b"]);
  assert.deepEqual(place(["a", "b"], "a", "b", true), ["b", "a"]);
  assert.deepEqual(place(["a", "b"], "b", "a"), ["b", "a"]);
  assert.deepEqual(place([], "x"), ["x"]);
});

test("Keep empty project drop targets and fall back to original if missing or foreign", () => {
  const groups = ["a", "b", "c"].map((key, i) => ({
    key,
    title: key,
    items: [{ key, hostId: i === 2 ? "remote" : "local" }],
  }));
  const result = regroup(groups, { a: "b", b: "c", c: "deleted" });
  assert.deepEqual(
    result.map((g) => g.items.map((w) => w.key)),
    [[], ["a", "b"], ["c"]],
  );
});
