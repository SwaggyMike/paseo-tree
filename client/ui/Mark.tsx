import { Image, StyleSheet } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { toneColor } from "../core/palette";
import { Icon, ProviderIcon } from "../host/ui";
import type { Prefs } from "../core/preferences-model";

type Colors = PluginSidebarViewProps["theme"]["colors"];
export type StyleOptions = Pick<Prefs, "icons" | "tones">;
export function Mark({
  tone,
  id,
  colors,
  options,
  provider,
  hostId,
}: {
  id: string;
  colors: Colors;
  options: Pick<StyleOptions, "icons" | "tones">;
  provider?: string;
  hostId?: string;
  tone?: string;
}) {
  const symbol = options.icons[id];
  if (symbol?.startsWith("data:image/png;base64,")) {
    return (
      <Image
        accessibilityLabel="Custom icon"
        source={{ uri: symbol }}
        resizeMode="contain"
        style={styles.customImage}
      />
    );
  }
  const color =
    toneColor(colors.surface0, tone || options.tones[id] || provider) ??
    colors.accent;
  return symbol || !provider ? (
    <Icon name={symbol || "Star"} size={16} color={color} />
  ) : (
    <ProviderIcon provider={provider} hostId={hostId} size={16} color={color} />
  );
}

const styles = StyleSheet.create({
  customImage: {
    width: 16,
    height: 16,
  },
});
