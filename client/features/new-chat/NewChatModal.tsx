import { useInterfaceSize } from "../../host/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import {
  getPaseoClient,
  type AgentRef,
  type PluginSidebarViewProps,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { fills } from "../../core/palette";
import { Modal } from "../../host/ui";
import { Action, type PressState } from "../../ui/ActionButton";
import { Mark, type StyleOptions } from "../../ui/Mark";

type Host = ReturnType<typeof getPaseoClient>;
type Profile = NonNullable<
  Awaited<ReturnType<Host["config"]["get"]>>["config"]["agentProfiles"]
>[number];

export function NewChatModal({
  touch,
  workspace,
  name,
  options,
  colors,
  agents,
  close,
  open,
  openWorkspace,
  notify,
}: {
  touch: boolean;
  workspace: WorkspaceRef;
  name: string;
  options: StyleOptions;
  colors: PluginSidebarViewProps["theme"]["colors"];
  agents: readonly AgentRef[];
  close: () => void;
  openWorkspace: () => void;
  open: (agent: AgentRef) => void;
  notify: (message: string, isError?: boolean) => void;
}) {
  const { base } = useInterfaceSize();
  const [profiles, setProfiles] = useState<Profile[]>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [created, setCreated] = useState("");
  const lock = useRef(false);
  const alive = useRef(true);
  const callbacks = useRef({ close, open, notify, name });
  callbacks.current = { close, open, notify, name };

  useEffect(() => {
    alive.current = true;
    async function load() {
      try {
        const { config } = await getPaseoClient(workspace.hostId).config.get();
        if (alive.current) {
          setProfiles(
            (config.agentProfiles ?? []).filter(
              (profile) => profile.provider && profile.model,
            ),
          );
        }
      } catch {
        if (alive.current) {
          setError(
            "Could not load profiles. Check the host connection and reopen this menu.",
          );
        }
      }
    }
    void load();
    return () => {
      alive.current = false;
    };
  }, [workspace.hostId]);

  async function create(profile: Profile) {
    if (lock.current || !profile.model) return;
    lock.current = true;
    setPending(profile.name);
    setError("");
    try {
      const {
        provider,
        model,
        modeId,
        thinkingOptionId,
        featureValues,
        options: profileOptions,
        systemPrompt,
      } = profile;
      const agent = await getPaseoClient(workspace.hostId)
        .workspaces.ref(workspace.id)
        .agents.create({
          config: {
            provider: provider + "/" + model,
            modeId,
            thinkingOptionId,
            featureValues,
            options: profileOptions,
            systemPrompt,
          },
        });
      if (alive.current) setCreated(agent.id);
    } catch {
      lock.current = false;
      if (alive.current) {
        setPending("");
        setError(
          "Could not confirm creation. Check the workspace before trying again.",
        );
      }
    }
  }

  // openAgent needs a live host-qualified ref. The daemon can respond
  // before the new chat reaches the sidebar subscription.
  const ready = agents.find(
    (agent) => agent.hostId === workspace.hostId && agent.id === created,
  );

  useEffect(() => {
    if (ready) callbacks.current.open(ready);
  }, [ready]);

  useEffect(() => {
    if (!created) return;
    const timer = setTimeout(() => {
      callbacks.current.close();
      callbacks.current.notify(
        "Chat created. Open it in " +
          callbacks.current.name +
          " when the workspace refreshes.",
        false,
      );
    }, 8000);
    return () => clearTimeout(timer);
  }, [created]);

  return (
    <Modal
      open
      title={"New chat in " + name}
      onOpenChange={(isOpen) => {
        if (!isOpen) close();
      }}
    >
      <Modal.Content>
        {error && <Text style={{ color: colors.statusDanger }}>{error}</Text>}
        {pending ? (
          <Text style={{ color: colors.foreground }}>Opening {pending}...</Text>
        ) : profiles?.length ? (
          profiles.map((profile) => (
            <Pressable
              key={profile.id}
              accessibilityRole="button"
              accessibilityLabel={profile.name}
              onPress={() => void create(profile)}
              style={({ pressed, hovered }: PressState) => [
                styles.profileRow,
                {
                  minHeight: touch ? 44 : 38,
                  backgroundColor:
                    pressed || hovered ? fills(colors).control : "transparent",
                },
              ]}
            >
              <Mark
                id={"provider:" + profile.provider}
                provider={profile.provider}
                hostId={workspace.hostId}
                options={options}
                colors={colors}
              />
              <Text
                style={[
                  styles.profileName,
                  {
                    fontSize: base,
                    color: colors.foreground,
                  },
                ]}
              >
                {profile.name}
              </Text>
            </Pressable>
          ))
        ) : (
          !error && (
            <Text style={{ color: colors.foregroundMuted }}>
              {profiles
                ? "Save an agent profile with a model in Paseo settings to start a chat here."
                : "Loading profiles..."}
            </Text>
          )
        )}
        {profiles?.length === 0 && (
          <Action
            title="Open workspace"
            touch={touch}
            colors={colors}
            run={openWorkspace}
          />
        )}
      </Modal.Content>
    </Modal>
  );
}

const styles = StyleSheet.create({
  profileRow: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  profileName: {
    flex: 1,
  },
});
