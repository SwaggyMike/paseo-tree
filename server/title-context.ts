type Prompt = { seq: number; preview: string };
type Entry = { seqStart: number; item: { type: string; text?: string } };

function excerpt(value: string, limit: number) {
  return value
    .slice(0, 2000)
    .replace(/(```|~~~)[\s\S]*?(?:\1|$)/g, " ")
    .replace(
      /^\s*(?:at \S+ \(|\d{4}-\d\d-\d\d[T ]\d\d:|\[?(?:DEBUG|TRACE|INFO|WARN|ERROR)\]?\s|[>{][{"\s]).*$/gm,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

// Use the existing prompt index and one tail page, even in very long chats.
export function renameContext(prompts: Prompt[], tail: Entry[]) {
  if (!prompts.length) return [];
  const count = prompts.length;
  const recent = Math.max(0, count - 5);
  const selected = prompts.slice(0, Math.min(2, recent));
  const middle = recent - 2;
  if (middle > 0) {
    const samples = Math.min(middle, 3);
    for (let i = 0; i < samples; i++)
      selected.push(prompts[2 + Math.floor(((i + 0.5) * middle) / samples)]);
  }
  const lines: string[] = [];
  for (const prompt of selected) {
    const text = excerpt(prompt.preview, 120);
    if (text) lines.push("user: " + text);
  }
  const newestFirst = tail.slice().reverse();
  for (let i = recent; i < count; i++) {
    const prompt = prompts[i];
    const next = prompts[i + 1]?.seq ?? Infinity;
    const user = tail.find(
      (e) => e.seqStart === prompt.seq && e.item.type === "user_message",
    );
    const text = excerpt(user?.item.text ?? prompt.preview, 180);
    if (!text) continue;
    lines.push("user: " + text);
    const reply = newestFirst.find(
      (e) =>
        e.seqStart > prompt.seq &&
        e.seqStart < next &&
        e.item.type === "assistant_message",
    );
    const summary = excerpt(reply?.item.text ?? "", 80);
    if (summary) lines.push("assistant: " + summary);
  }
  return lines;
}
