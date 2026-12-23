import { useInterfaceSize } from "../../host/ui";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { fills } from "../../core/palette";
import { TextInput } from "../../host/ui";
import { Action, DialogButtons } from "../../ui/ActionButton";

export function RenameForm({
  colors,
  touch,
  hint,
  initial,
  suggested,
  saving,
  setSaving,
  action = "Save",
  submit,
  restore,
  cancel,
}: {
  colors: PluginSidebarViewProps["theme"]["colors"];
  touch: boolean;
  hint: string;
  initial: string;
  suggested?: string;
  saving: boolean;
  setSaving: (value: boolean) => void;
  action?: string;
  submit: (name: string) => Promise<void>;
  restore?: () => void;
  cancel?: () => void;
}) {
  const { sm, base } = useInterfaceSize();
  const [value, setValue] = useState(suggested ?? initial);
  const [error, setError] = useState("");
  const [focused, setFocused] = useState(false);

  const disabled =
    saving ||
    (suggested !== undefined && !value.trim()) ||
    (initial.length > 0 && value.trim() === initial);
  async function save() {
    if (disabled) return;
    setSaving(true);
    setError("");
    try {
      await submit(value.trim());
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not save the name.",
      );
    }
    setSaving(false);
  }

  return (
    <View style={styles.form}>
      <Text style={[{ fontSize: sm }, { color: colors.foregroundMuted }]}>
        {hint}
      </Text>
      <TextInput
        accessibilityLabel="Name"
        editable={!saving}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus
        selectTextOnFocus
        maxLength={120}
        style={[
          styles.input,
          { minHeight: touch ? 44 : 32, fontSize: base },
          {
            borderWidth: 1,
            borderColor: focused ? colors.accent : colors.border,
            color: colors.foreground,
            backgroundColor: fills(colors).control,
          },
        ]}
        value={value}
        onChangeText={setValue}
        onSubmitEditing={() => void save()}
      />
      {Boolean(error) && (
        <Text accessibilityRole="alert" style={{ color: colors.statusDanger }}>
          {error}
        </Text>
      )}
      {restore && (
        <Action
          touch={touch}
          title="Restore original name"
          colors={colors}
          disabled={saving}
          run={restore}
        />
      )}
      <DialogButtons
        touch={touch}
        title={saving ? "Saving…" : action}
        colors={colors}
        disabled={disabled}
        run={() => void save()}
        cancel={saving ? undefined : cancel}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: 6,
  },
  input: { paddingHorizontal: 12, borderRadius: 8 },
});
