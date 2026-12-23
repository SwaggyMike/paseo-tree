import React from "react";
import { ActivityIndicator, Platform, StyleSheet, View } from "react-native";
import type { Status } from "../core/attention";
import { isDark } from "../core/palette";

import type { PluginTheme } from "@getpaseo/plugin";
const LABELS: Record<Status, string> = {
  permission: "Permission needed",
  error: "Error",
  running: "Running",
  waiting: "Waiting for background work",
  unread: "New reply",
};

function Ring({ color, waiting }: { color: string; waiting: boolean }) {
  const arc = React.useRef<SVGSVGElement>(null);
  React.useEffect(() => {
    const el = arc.current;
    if (!el || waiting) return;
    const media = el.ownerDocument.defaultView?.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    let spin: Animation | undefined;
    function update() {
      spin?.cancel();
      if (!el || media?.matches) return;
      spin = el.animate(
        [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }],
        { duration: 900, easing: "steps(27)", iterations: Infinity },
      );
      spin.startTime = 0;
    }
    update();
    media?.addEventListener("change", update);
    return () => {
      spin?.cancel();
      media?.removeEventListener("change", update);
    };
  }, [waiting]);

  if (Platform.OS !== "web") {
    return waiting ? (
      <View style={[styles.nativeWaiting, { borderColor: color }]} />
    ) : (
      <ActivityIndicator
        size="small"
        color={color}
        style={styles.nativeSpinner}
      />
    );
  }

  return (
    <svg
      ref={arc}
      width={14}
      height={14}
      viewBox="0 0 14 14"
      fill="none"
      stroke={color}
      strokeWidth={1.5}
      aria-hidden="true"
    >
      {waiting ? (
        <circle cx={7} cy={7} r={4.25} pathLength={16} strokeDasharray="1 1" />
      ) : (
        <>
          <circle cx={7} cy={7} r={5.25} opacity={0.3} />
          <path d="M7 1.75 A5.25 5.25 0 0 1 12.25 7" opacity={0.9} />
          <circle cx={7} cy={7} r={3} fill={color} stroke="none" />
        </>
      )}
    </svg>
  );
}

export function ChatStatus({
  parent,
  status,
  colors,
}: {
  parent?: boolean;
  status: Status;
  colors: PluginTheme["colors"];
}) {
  const color =
    status === "error"
      ? colors.statusDanger
      : status === "permission"
        ? colors.statusWarning
        : colors.statusSuccess;
  return (
    <View
      accessible
      accessibilityLabel={parent ? "Chat needs attention" : LABELS[status]}
      style={styles.slot}
    >
      {status === "running" || status === "waiting" ? (
        <Ring
          color={isDark(colors.surface0) ? "#5caaf6" : "#268ae0"}
          waiting={status === "waiting"}
        />
      ) : (
        <View style={[styles.dot, { backgroundColor: color }]} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  slot: {
    width: 18,
    height: 18,
    marginHorizontal: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  nativeWaiting: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1.5,
    borderStyle: "dashed",
  },
  nativeSpinner: {
    transform: [{ scale: 0.75 }],
  },
});
