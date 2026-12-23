import { test } from "node:test";
import assert from "node:assert/strict";
import { renameContext } from "../../server/title-context.ts";

const prompts = (n) =>
  Array.from({ length: n }, (_, i) => ({ seq: i * 5, preview: "topic " + i }));
const event = (seqStart, type, text) => ({ seqStart, item: { type, text } });

test("sample the beginning, spread middle and latest five prompts even without a recent page", () => {
  assert.deepEqual(
    renameContext(prompts(22), []),
    [0, 1, 4, 9, 14, 17, 18, 19, 20, 21].map((i) => "user: topic " + i),
  );
});
test("overlapping windows include each short-chat prompt once", () => {
  for (let i = 0; i <= 10; i++) {
    const rows = prompts(i);
    assert.deepEqual(
      renameContext(rows, []),
      rows.map((p) => "user: " + p.preview),
    );
  }
});
test("only the last brief reply to each recent request qualifies, without tool, code or log noise", () => {
  const tail = [
    event(
      0,
      "user_message",
      "Can you check the irrigation?\n```js\nfoo\n```\n",
    ),
    event(1, "tool_call", "unrelated"),
    event(2, "assistant_message", "working"),
    event(3, "assistant_message", "[DEBUG] trace\nValve fixed"),
    event(5, "user_message", "Schedule a test\n~~~ts\ncode"),
    event(7, "tool_result", "irrelevant"),
  ];
  assert.deepEqual(renameContext(prompts(2), tail), [
    "user: Can you check the irrigation?",
    "assistant: Valve fixed",
    "user: Schedule a test",
  ]);
});
test("a long chat sends at most ten user excerpts and five shorter replies", () => {
  const rows = prompts(10000);
  const tail = rows
    .slice(-5)
    .flatMap(({ seq }) => [
      event(seq, "user_message", "u".repeat(999)),
      event(seq + 1, "assistant_message", "a".repeat(999)),
    ]);
  const context = renameContext(rows, tail);
  assert.equal(context.length, 15);
  assert.equal(context.at(-2), "user: " + "u".repeat(180));
  assert.equal(context.at(-1), "assistant: " + "a".repeat(80));
  assert.ok(context.join("").length <= 2015);
});
