import { useInterfaceSize } from "../host/ui";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { fills } from "../core/palette";
import { Icon } from "../host/ui";
import { Tooltip } from "./Tooltip";

type Colors = PluginSidebarViewProps["theme"]["colors"];

// React Native Web adds `hovered` and `focused` to what React Native types.
export type PressState = {
  pressed: boolean;
  hovered?: boolean;
  focused?: boolean;
};

export function Action({
  colors,
  title,
  run,
  selected = false,
  touch = false,
  danger = false,
  disabled = false,
}: {
  colors: Colors;
  title: string;
  run: () => void;
  selected?: boolean;
  touch?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  const { base } = useInterfaceSize();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={run}
      style={({ pressed, hovered, focused }: PressState) => [
        styles.actionBase,
        focused && !touch && [styles.focused, { outlineColor: colors.accent }],
        touch && styles.touchTarget,
        {
          opacity: disabled ? 0.5 : 1,
          backgroundColor:
            pressed || hovered || selected
              ? fills(colors).control
              : "transparent",
        },
      ]}
    >
      <Text
        style={{
          color: danger
            ? colors.statusDanger
            : selected
              ? colors.accent
              : colors.foreground,
          fontSize: base,
          fontWeight: selected ? "600" : "400",
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}

// A dialog's closing row, shaped like the one in Paseo's own rename dialog.
export function DialogButtons({
  colors,
  touch,
  title,
  run,
  cancel,
  danger = false,
  disabled = false,
}: {
  colors: Colors;
  touch: boolean;
  title: string;
  run: () => void;

  cancel?: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const { base } = useInterfaceSize();
  const button = (
    label: string,
    onPress: () => void,
    background: string,
    color: string,
    off = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed, hovered, focused }: PressState) => [
        styles.dialogButton,
        focused && !touch && [styles.focused, { outlineColor: colors.accent }],
        {
          minHeight: touch ? 44 : 32,
          backgroundColor: background,
          opacity: off ? 0.5 : pressed || hovered ? 0.85 : 1,
        },
      ]}
    >
      <Text style={{ color, fontSize: base, fontWeight: "500" }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.dialogButtons}>
      {cancel &&
        button("Cancel", cancel, fills(colors).control, colors.foreground)}
      {button(
        title,
        run,
        danger ? colors.statusDanger : colors.accent,
        // Paseo's danger color is light in dark themes, so white would not read.
        danger ? colors.surface0 : colors.accentForeground,
        disabled,
      )}
    </View>
  );
}

export function IconButton({
  colors,
  touch,
  label,
  icon,
  run,
  tabStop = true,
}: {
  colors: Colors;
  touch: boolean;
  label: string;
  icon: string;
  run: (event: GestureResponderEvent) => void;
  tabStop?: boolean;
}) {
  return (
    <Tooltip text={label}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        tabIndex={tabStop ? 0 : -1}
        onPress={run}
        style={({ pressed, hovered, focused }: PressState) => [
          styles.iconButtonBase,
          focused &&
            !touch && [styles.focused, { outlineColor: colors.accent }],
          touch ? styles.iconButtonTouch : styles.iconButtonPointer,
          {
            backgroundColor:
              pressed || hovered ? fills(colors).control : "transparent",
          },
        ]}
      >
        {({ hovered }: PressState) => (
          <Icon
            name={icon}
            size={touch ? 20 : 14}
            color={hovered ? colors.foreground : colors.foregroundMuted}
          />
        )}
      </Pressable>
    </Tooltip>
  );
}

const styles = StyleSheet.create({
  focused: {
    outlineStyle: "solid",
    outlineWidth: 2,
    outlineOffset: -2,
  },
  actionBase: {
    paddingHorizontal: 9,
    paddingVertical: 7,
    justifyContent: "center",
    borderRadius: 6,
  },
  touchTarget: {
    minHeight: 44,
    minWidth: 44,
  },
  dialogButtons: {
    flexDirection: "row",
    gap: 8,
    marginTop: 6,
  },
  dialogButton: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    paddingHorizontal: 12,
  },
  iconButtonBase: {
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  iconButtonTouch: {
    width: 44,
    height: 44,
  },
  iconButtonPointer: {
    width: 24,
    height: 24,
  },
});
