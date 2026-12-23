import { StyleSheet, Text, View } from "react-native";
import type { z } from "zod";
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import type { noteData } from "../../../shared/note";

export function ChatNote({
  item,
  theme,
}: PluginTimelineItemProps<z.output<typeof noteData>>) {
  const { colors, fontSize } = theme;
  return (
    <View style={[styles.note, { borderLeftColor: colors.statusWarning }]}>
      <Text
        style={{ color: colors.foregroundMuted, fontSize: fontSize?.base ?? 14 }}
      >
        {item.data.text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { borderLeftWidth: 2, paddingLeft: 10, marginVertical: 8 },
});
