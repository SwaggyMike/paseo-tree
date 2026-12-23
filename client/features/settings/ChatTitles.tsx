import { useEffect, useState } from "react";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { naming, titleModels } from "../../../shared/host";
import {
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "../../host/ui";

type Choice = { label: string; value: string };

export function ChatTitles() {
  const state = useSettings(naming);
  const list = useRpc(titleModels);
  const [models, setModels] = useState<Choice[]>();
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setModels(undefined);
    list({}).then(
      (result) => {
        if (active) setModels(result);
      },
      () => {
        if (active) setModels([]);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, list]);

  if (state.status !== "ready")
    return (
      <SettingsCard>
        <SettingsAction
          label="Chat titles unavailable"
          actionLabel="Retry"
          onPress={() => void state.reload()}
        />
      </SettingsCard>
    );

  const { values, revision, save, saving, reload } = state;
  const { primaryTitle, fallbackTitle } = values;
  async function update(patch: Partial<typeof values>) {
    setError("");
    try {
      if (await save({ ...values, ...patch }, revision)) return;
    } catch {}
    setError("Could not save. Check the current setting and try again.");
    await reload().catch(() => {});
  }

  const missing = (value: string) =>
    value !== "chat" &&
    value !== "none" &&
    !models?.some((m) => m.value === value);
  function options(value: string, defaultItem: Choice, exclude?: string) {
    const choices = [
      defaultItem,
      ...(models ?? []).filter((m) => m.value !== exclude),
    ];
    if (missing(value))
      choices.push({ label: value + " (unavailable)", value });
    return choices;
  }

  return (
    <SettingsSection title="Chat titles on this host">
      <SettingsCard>
        <SettingsSwitch
          label="Name new chats with AI"
          hint="Sends up to 1,200 characters of the first message once. Later changes require Rename with AI."
          value={values.aiEnabled && values.enabled}
          disabled={saving}
          onValueChange={(enabled) => void update({ enabled, aiEnabled: true })}
        />
        <SettingsRow
          label="Title models"
          hint="Applies to automatic naming and Rename with AI. These models receive chat excerpts using this host’s accounts. Charges may apply."
          error={error || undefined}
        />
        {models ? (
          <>
            <SettingsSelect
              label="Primary model"
              value={primaryTitle}
              options={options(primaryTitle, {
                label: "Chat’s own model",
                value: "chat",
              })}
              disabled={saving}
              onValueChange={(primaryTitle) =>
                void update({
                  primaryTitle,
                  ...(primaryTitle === fallbackTitle
                    ? { fallbackTitle: "none" }
                    : {}),
                })
              }
            />
            <SettingsSelect
              label="Fallback model"
              hint="Used for unsupported chats such as Antigravity, or when the primary reports a usage limit."
              value={fallbackTitle}
              options={options(
                fallbackTitle,
                { label: "None", value: "none" },
                primaryTitle,
              )}
              disabled={saving}
              onValueChange={(fallbackTitle) => void update({ fallbackTitle })}
            />
            {(!models.length ||
              missing(primaryTitle) ||
              missing(fallbackTitle)) && (
              <SettingsAction
                label="Check available models"
                hint="Only ready Codex, Claude Code and Pi models are listed."
                actionLabel="Refresh"
                onPress={() => retry((n) => n + 1)}
              />
            )}
          </>
        ) : (
          <SettingsRow label="Loading title models…" />
        )}
      </SettingsCard>
    </SettingsSection>
  );
}
