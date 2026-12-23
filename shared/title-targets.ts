// Store the provider together with the exact model ID. Pi IDs can include a
// router, provider and model, so split only at the first slash.
export function supportedTitleModel(provider: string, model: string) {
  switch (provider) {
    case "claude":
      return /^claude-[\w.-]+$/.test(model);
    case "pi":
      return /^[\w][\w.-]*\/[\w][\w./:-]*$/.test(model);
    case "codex":
      return /^gpt-[\w.-]+$/.test(model);
    default:
      return false;
  }
}

export function titleTarget(id: string) {
  const slash = id.indexOf("/");
  const provider = id.slice(0, slash);
  const model = id.slice(slash + 1);
  if (slash > 0 && supportedTitleModel(provider, model))
    return { provider, model };
}

export type TitleChoices = { primaryTitle: string; fallbackTitle: string };

export function titleTargets(
  chat: { provider?: string; model?: string | null },
  choices: TitleChoices,
) {
  const primary =
    choices.primaryTitle === "chat"
      ? chat.model &&
        chat.provider &&
        supportedTitleModel(chat.provider, chat.model)
        ? chat.provider + "/" + chat.model
        : undefined
      : choices.primaryTitle;
  const fallback = choices.fallbackTitle;
  return [primary, fallback].filter(
    (id, index): id is string =>
      !!id && !!titleTarget(id) && (index === 0 || id !== primary),
  );
}
