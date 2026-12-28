import type { PluginHookAgent } from "@getpaseo/plugin/server";
import type { Suggestion } from "../shared/host";
import type { Chat, Connect, Daemon } from "./daemon";
import {
  titleTarget,
  titleTargets,
  type TitleChoices,
} from "../shared/title-targets.ts";
import { TitleProblem } from "./codex-provider.ts";
import { generateTitle, UsageLimit } from "./title-model.ts";

type Edit = (
  id: string,
  write: (daemon: Daemon) => Promise<boolean>,
) => Promise<boolean>;

function available(chat: Chat | null, id: string): chat is Chat {
  return (
    !!chat &&
    chat.id === id &&
    !!chat.workspaceId &&
    !chat.archivedAt &&
    !chat.background &&
    !chat.internal &&
    !chat.providerUnavailable
  );
}

function eligible(chat: Chat | null, id: string): chat is Chat {
  return (
    available(chat, id) &&
    !chat.labels["paseo.parent-agent-id"] &&
    !chat.labels["paseo.schedule-id"] &&
    !chat.labels["paseo.schedule-run"]
  );
}

// Paseo's temporary title is the first nonempty line of the first message.
function provisional(message: string) {
  return message
    .trim()
    .split(/\r?\n/, 1)[0]
    .replace(/\s+/g, " ")
    .slice(0, 60)
    .trim();
}

export function createTitles({
  connect,
  edit,
  settings,
  notify,
  generate = generateTitle,
}: {
  connect: Connect;
  edit: Edit;
  settings: () => Promise<
    (TitleChoices & { enabled: boolean; aiEnabled: boolean }) | null
  >;
  notify: (message: string) => Promise<void>;
  generate?: typeof generateTitle;
}) {
  // A reload or missed first turn forfeits automatic naming. No history scan,
  // persisted tickets, retries or renaming when a later subject takes over.
  const fresh = new Set<string>();
  const pending = new Map<string, AbortController>();
  const lifetime = new AbortController();

  const changed =
    "Title settings or the chat model changed. Reopen Rename with AI.";
  const automatic = (s: Awaited<ReturnType<typeof settings>>) =>
    !!(s?.aiEnabled && s.enabled);
  const same = (a: string[], b: string[]) =>
    a.length === b.length && a.every((id, i) => id === b[i]);

  async function requestTitle(
    daemon: Daemon,
    chat: Chat,
    messages: string[],
    targets: string[],
    stop: AbortSignal,
    manual: boolean,
  ): Promise<Suggestion> {
    const signal = AbortSignal.any([stop, AbortSignal.timeout(18_000)]);
    for (const [index, id] of targets.entries()) {
      const target = titleTarget(id);
      if (!target || signal.aborted) break;
      const label = (index ? "Fallback model " : "Model ") + target.model;
      try {
        if (
          (target.provider !== chat.provider || target.model !== chat.model) &&
          !(await daemon.titleModels()).some((m) => m.value === id)
        )
          return {
            error: label + " is unavailable. Check Workspace Tree settings.",
          };
        // Never send a second copy on stale consent or after cancellation.
        const current = await settings();
        if (
          !current ||
          (!manual && !automatic(current)) ||
          !same(titleTargets(chat, current), targets) ||
          stop.aborted
        )
          return { error: changed };
        if (index) {
          const latest = await daemon.chat(chat.id);
          if (
            !available(latest, chat.id) ||
            latest.provider !== chat.provider ||
            latest.model !== chat.model ||
            latest.title !== chat.title ||
            latest.lastUserMessageAt !== chat.lastUserMessageAt
          )
            return { error: changed };
        }
        if (signal.aborted) break;
        const suggestion = await generate(
          target,
          messages,
          signal,
          manual ? chat.title : undefined,
        );
        if (suggestion) return { current: chat.title, suggestion };
      } catch (error) {
        if (error instanceof UsageLimit) {
          if (index + 1 < targets.length) continue;
          return {
            error:
              label +
              " reached its usage limit. Choose another fallback in Workspace Tree settings or rename manually.",
          };
        }
        if (error instanceof TitleProblem)
          return { error: label + " " + error.message };
        if (error instanceof Error && error.name === "TimeoutError")
          return {
            error: label + " took too long. Try again or rename manually.",
          };
      }
      return {
        error:
          label +
          " couldn’t suggest a title. Check the provider or rename manually.",
      };
    }
    return {
      error:
        "No AI title available. Check Workspace Tree settings or rename manually.",
    };
  }

  // A host-wide outage should not generate one notification per new chat.
  let lastNotice = 0;
  async function warn(message: string) {
    if (Date.now() - lastNotice < 300_000) return;
    lastNotice = Date.now();
    await notify(message);
  }

  function created(agent: PluginHookAgent) {
    if (
      !agent.title?.trim() &&
      agent.workspaceId &&
      !agent.parentAgentId &&
      !agent.background
    )
      fresh.add(agent.id);
  }
  function cancel(id: string) {
    fresh.delete(id);
    pending.get(id)?.abort();
    pending.delete(id);
  }
  async function first(id: string, turn: string | null) {
    if (!fresh.delete(id)) return cancel(id);
    if (!turn || lifetime.signal.aborted) return;
    const job = new AbortController();
    pending.set(id, job);
    try {
      const initial = await settings();
      if (!initial || !automatic(initial) || job.signal.aborted) return;
      const daemon = await connect();
      let chat, targets, result;
      try {
        chat = await daemon.chat(id);
        if (!eligible(chat, id) || (await daemon.scheduled(id))) return;
        targets = titleTargets(chat, initial);
        if (!targets.length) return;
        const messages = await daemon.titleMessages(id, turn);
        if (
          messages.length !== 1 ||
          (chat.title && chat.title !== provisional(messages[0]))
        )
          return;
        result = await requestTitle(
          daemon,
          chat,
          messages,
          targets,
          job.signal,
          false,
        );
      } finally {
        await daemon.close();
      }
      if (job.signal.aborted) return;
      if ("error" in result) {
        if (result.error !== changed) await warn(result.error);
        return;
      }
      const title = result.suggestion;
      if (title === chat.title) return;
      await edit(id, async (current) => {
        const latest = await settings();
        if (
          current.host !== daemon.host ||
          job.signal.aborted ||
          !latest ||
          !automatic(latest) ||
          !same(targets, titleTargets(chat, latest)) ||
          (await current.scheduled(id))
        )
          return false;
        const now = await current.chat(id);
        if (
          !eligible(now, id) ||
          now.title !== chat.title ||
          now.workspaceId !== chat.workspaceId ||
          now.model !== chat.model ||
          now.provider !== chat.provider ||
          now.lastUserMessageAt !== chat.lastUserMessageAt ||
          job.signal.aborted
        )
          return false;
        await current.rename(id, title);
        return true;
      });
    } finally {
      pending.delete(id);
    }
  }

  async function suggest({
    agent: id,
    host,
    targets,
  }: {
    agent: string;
    host: string;
    targets: string[];
  }): Promise<Suggestion> {
    const daemon = await connect();
    try {
      const chat = daemon.host === host ? await daemon.chat(id) : null;
      if (!available(chat, id)) return { error: "This chat is unavailable." };
      const values = await settings();
      if (!values || !same(targets, titleTargets(chat, values)))
        return { error: changed };
      cancel(id);
      const messages = await daemon.titleMessages(id);
      if (!messages.length)
        return { error: "Send a message before requesting a title." };
      return await requestTitle(
        daemon,
        chat,
        messages,
        targets,
        lifetime.signal,
        true,
      );
    } finally {
      await daemon.close();
    }
  }
  function stop() {
    lifetime.abort();
    fresh.clear();
    for (const id of pending.keys()) cancel(id);
  }
  return { created, first, cancel, suggest, stop };
}
