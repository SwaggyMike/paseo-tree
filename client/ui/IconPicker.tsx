import { useInterfaceSize } from "../host/ui";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { fills, isDark, PROVIDERS } from "../core/palette";
import { Icon } from "../host/ui";
import { Action, type PressState } from "./ActionButton";
import { Mark, type StyleOptions } from "./Mark";
import { UploadWeb } from "./UploadWeb";

type Colors = PluginSidebarViewProps["theme"]["colors"];

const SYMBOLS = [
  "Star",
  "Bot",
  "Code",
  "Terminal",
  "Sparkles",
  "Brain",
  "BookOpen",
  "MessageCircle",
  "Folder",
  "GitBranch",
  "Layers",
  "Globe",
] as const;

export function IconPicker({
  id,
  preview,
  title,
  colors,
  options,
  save,
  provider,
  touch,
}: {
  touch: boolean;
  id: string;
  preview?: React.ReactNode;
  title: string;
  colors: Colors;
  options: Pick<StyleOptions, "icons" | "tones">;
  save: (patch: Partial<StyleOptions>) => void;
  provider?: string;
}) {
  const { sm, base } = useInterfaceSize();
  const darkSurface = isDark(colors.surface0);
  const currentTone = options.tones[id] || provider;
  const currentIcon = options.icons[id];
  const isCustomImage = Boolean(currentIcon?.startsWith("data:"));

  const selectSymbol = (name: string) =>
    save({
      icons: { ...options.icons, [id]: name },
    });

  return (
    <View style={styles.container}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {preview ?? (
          <Mark id={id} colors={colors} options={options} provider={provider} />
        )}
        <Text
          numberOfLines={1}
          style={{ color: colors.foreground, flex: 1, fontSize: base }}
        >
          {title}
        </Text>
      </View>
      <Text style={{ color: colors.foregroundMuted, fontSize: sm }}>
        Symbol
      </Text>
      {isCustomImage && (
        <Text style={[{ fontSize: sm }, { color: colors.foregroundMuted }]}>
          Custom image · Select a symbol below to replace it.
        </Text>
      )}
      <View style={styles.grid}>
        {SYMBOLS.map((name) => (
          <Pressable
            key={name}
            accessibilityLabel={"Use " + name}
            accessibilityState={{ selected: currentIcon === name }}
            accessibilityRole="button"
            onPress={() => selectSymbol(name)}
            style={({ pressed, hovered }: PressState) => [
              styles.symbolButton,
              touch && styles.touchCell,
              {
                backgroundColor:
                  pressed || hovered || currentIcon === name
                    ? fills(colors).control
                    : "transparent",
              },
            ]}
          >
            <Icon name={name} color={colors.foreground} size={16} />
          </Pressable>
        ))}
      </View>
      {!isCustomImage && (
        <>
          <Text style={{ color: colors.foregroundMuted, fontSize: sm }}>
            Color
          </Text>
          <View style={styles.grid}>
            {PROVIDERS.map((entry) => (
              <Pressable
                key={entry.id}
                accessibilityRole="button"
                accessibilityLabel={"Color " + entry.colorName}
                accessibilityState={{ selected: currentTone === entry.id }}
                onPress={() =>
                  save({
                    tones: { ...options.tones, [id]: entry.id },
                  })
                }
                style={({ pressed, hovered }: PressState) => [
                  styles.swatchButton,
                  touch && styles.touchCell,
                  {
                    backgroundColor:
                      pressed || hovered
                        ? fills(colors).control
                        : "transparent",
                    borderRadius: touch ? 22 : 17,
                    borderColor:
                      currentTone === entry.id
                        ? colors.foreground
                        : "transparent",
                  },
                ]}
              >
                <View
                  style={[
                    styles.swatchDot,
                    { backgroundColor: darkSurface ? entry.dark : entry.light },
                  ]}
                />
              </Pressable>
            ))}
          </View>
        </>
      )}
      {Platform.OS === "web" && (
        <>
          <UploadWeb color={colors.accent} onImage={selectSymbol} />
          <Text style={{ color: colors.foregroundMuted, fontSize: sm }}>
            PNG, JPEG, WebP or SVG up to 5 MB
          </Text>
        </>
      )}
      {(currentIcon || options.tones[id]) && (
        <Action
          title="Use default"
          touch={touch}
          colors={colors}
          run={() => {
            const icons = { ...options.icons };
            const tones = { ...options.tones };
            delete icons[id];
            delete tones[id];
            save({ icons, tones });
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },

  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  touchCell: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  symbolButton: {
    padding: 8,
    borderRadius: 6,
  },
  swatchButton: {
    padding: 6,
    borderWidth: 1,
  },
  swatchDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
});
