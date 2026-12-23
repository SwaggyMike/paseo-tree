import { useState } from "react";
import { Text } from "react-native";
import {
  useAgents,
  type PluginClientContext,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { ChatTitles } from "./ChatTitles";
import { PROVIDERS } from "../../core/palette";
import { RECOVERY_HELP } from "../../core/preferences-model";
import { isTouchUi } from "../../host/platform";
import { usePreferences } from "../../host/preferences";
import {
  Loading,
  Modal,
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSwitch,
} from "../../host/ui";
import { IconPicker } from "../../ui/IconPicker";

export function SettingsScreen({
  client,
  theme,
  layout,
}: PluginSurfaceProps & { client: PluginClientContext }) {
  const { state, blocked, values, save, failed, retry, discard, reset } =
    usePreferences();
  const providers = useAgents({
    where: (agent) => !agent.background,
    groupBy: (agent) => agent.provider,
  });
  const [editing, setEditing] = useState("");
  const [confirm, setConfirm] = useState(false);
  const colors = theme.colors;
  const name = (id: string) =>
    PROVIDERS.find((provider) => provider.id === id)?.name ?? id;
  if (state.status === "loading") return <Loading />;
  if (blocked)
    return (
      <SettingsCard>
        <SettingsAction
          label="Shortcut recovery"
          hint={RECOVERY_HELP}
          actionLabel="Use default sidebar"
          onPress={() => void client.sidebarView.selectDefault()}
        />
      </SettingsCard>
    );
  const invalid = state.status === "invalid";
  const warning = invalid
    ? "Resetting removes this device’s labels, icons, colors, tab order, expansion and shortcut recovery records. Back up settings first. Chats and workspaces stay in Paseo."
    : "Discard all unsaved sidebar changes on this device? Completed chat moves stay in Paseo.";
  return (
    <>
      {(!values || failed) && (
        <SettingsCard>
          <SettingsAction
            label={
              invalid
                ? "Your sidebar settings on this device can't be read."
                : "Could not save your last change on this device."
            }
            actionLabel="Retry"
            onPress={retry}
          />
          {(invalid || failed) && (
            <SettingsAction
              label={
                confirm
                  ? warning
                  : invalid
                    ? "Reset settings"
                    : "Discard unsaved changes"
              }
              actionLabel={confirm ? "Confirm" : invalid ? "Reset" : "Discard"}
              onPress={() => {
                if (!confirm) return setConfirm(true);
                setConfirm(false);
                if (invalid) reset();
                else discard();
              }}
            />
          )}
          {confirm && (
            <SettingsAction
              label="Keep settings"
              actionLabel="Cancel"
              onPress={() => setConfirm(false)}
            />
          )}
        </SettingsCard>
      )}
      {values && (
        <>
          <SettingsSection title="Sidebar on this device">
            <SettingsCard>
              <SettingsAction
                label="Sidebar view"
                hint="Switch back any time in Settings > Sidebar"
                actionLabel="Use default sidebar"
                onPress={() => void client.sidebarView.selectDefault()}
              />
              {values.allowChatMoves && (
                <SettingsAction
                  label="Chat moves allowed"
                  hint="Ask again before moving a chat between workspaces on this device."
                  actionLabel="Ask next time"
                  onPress={() => save({ allowChatMoves: false })}
                />
              )}
              <SettingsSwitch
                label="Show files and terminals in sidebar"
                hint="Group open files below chats and show other open tabs."
                value={values.showOtherTabs}
                onValueChange={(showOtherTabs) => save({ showOtherTabs })}
              />
            </SettingsCard>
          </SettingsSection>
          <ChatTitles />
          <SettingsSection title="Icons and colors">
            <SettingsCard>
              <SettingsRow
                label="Saved on this device"
                hint="To change one row, open its menu and choose Icon and color"
              />
              {providers.map(({ key }) => (
                <SettingsAction
                  key={key}
                  label={name(key)}
                  actionLabel={"Customize " + name(key)}
                  onPress={() => setEditing(key)}
                />
              ))}
            </SettingsCard>
          </SettingsSection>
          {editing && (
            <Modal
              open
              title="Icon and color"
              onOpenChange={(open) => {
                if (!open) setEditing("");
              }}
            >
              <Modal.Content>
                <IconPicker
                  id={"provider:" + editing}
                  title={name(editing)}
                  provider={editing}
                  touch={isTouchUi(layout)}
                  colors={colors}
                  options={values}
                  save={save}
                />
                {failed && (
                  <Text style={{ color: colors.statusDanger }}>
                    Could not save. Close this window to retry.
                  </Text>
                )}
              </Modal.Content>
            </Modal>
          )}
        </>
      )}
    </>
  );
}
