import type React from "react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "../../host/ui";
import { archiveTint } from "../../core/palette";

const WIDTH = 56;
const INDENT = 12;
const EDGE = 32;
const THRESHOLD = 44;

const LabelShift = createContext<Animated.AnimatedInterpolation<number> | null>(
  null,
);

// Translate just the icon and title. Changing padding would rewrap long
// titles and shift the rows below the user's finger.
export function SwipeLabel({ children }: { children: React.ReactNode }) {
  const translateX = useContext(LabelShift);
  if (!translateX) return children;
  return (
    <Animated.View
      style={{ flex: 1, minWidth: 0, transform: [{ translateX }] }}
    >
      {children}
    </Animated.View>
  );
}

// Keep the responder with the press target until the direction is clear.
// A left swipe belongs to Paseo unless this row has an action open.
export function SwipeArchive({
  children,
  title,
  colors,
  open,
  reveal,
  confirm,
}: {
  children: React.ReactNode;
  title: string;
  colors: PluginSidebarViewProps["theme"]["colors"];
  open: boolean;
  reveal: (value: boolean) => void;
  confirm: () => void;
}) {
  const origin = useRef<{ x: number; y: number } | null>(null);
  const [{ offset, translateX, shift }] = useState(() => {
    const offset = new Animated.Value(0);
    return {
      offset,
      translateX: Animated.subtract(offset, WIDTH),
      shift: Animated.multiply<number>(offset, INDENT / WIDTH),
    };
  });
  const [dragging, setDragging] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (dragging || !visible) return;
    const animation = Animated.timing(offset, {
      toValue: open ? WIDTH : 0,
      duration: 130,
      useNativeDriver: Platform.OS !== "web",
    });
    animation.start(({ finished }) => {
      if (finished && !open) setVisible(false);
    });
    return () => animation.stop();
  }, [offset, dragging, visible, open]);

  function finish(show: boolean) {
    origin.current = null;
    setDragging(false);
    reveal(show);
  }
  const active = open && !dragging;
  const action = visible && (
    <Animated.View
      pointerEvents={active ? "box-none" : "none"}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? "auto" : "no-hide-descendants"}
      style={[styles.tray, { transform: [{ translateX }] }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Archive " + title}
        disabled={!active}
        onPress={confirm}
        style={({ pressed }) => [styles.target, { opacity: pressed ? 0.7 : 1 }]}
      >
        <View style={[styles.badge, { backgroundColor: archiveTint(colors) }]}>
          <Icon name="Archive" size={22} color={colors.statusWarning} />
        </View>
      </Pressable>
    </Animated.View>
  );
  return (
    <View
      style={styles.container}
      onStartShouldSetResponderCapture={({ nativeEvent: e }) => {
        const { pageX: x, pageY: y } = e;
        const mouse =
          Platform.OS === "web" &&
          (e as { type?: string }).type === "mousedown";
        origin.current =
          !mouse &&
          (!open || Platform.OS === "web") &&
          e.touches.length === 1 &&
          x >= EDGE &&
          x < Dimensions.get("window").width - EDGE
            ? { x, y }
            : null;
        return false;
      }}
      onMoveShouldSetResponderCapture={({ nativeEvent: e }) => {
        const start = origin.current;
        if (!start) return false;
        const dx = (e.pageX - start.x) * (open ? -1 : 1),
          dy = Math.abs(e.pageY - start.y);
        if (e.touches.length !== 1 || dx < -10 || (dy > 10 && dx <= dy * 1.5)) {
          origin.current = null;
          return false;
        }
        return dx > 8 && dx > dy * 1.5;
      }}
      onResponderGrant={() => {
        setVisible(true);
        setDragging(true);
        // On Android, keep the parent ScrollView from intercepting a
        // horizontal swipe when the thumb drifts vertically.
        return true;
      }}
      onResponderMove={({ nativeEvent: e }) => {
        const start = origin.current;
        if (!start || e.touches.length !== 1) return finish(false);
        const delta = e.pageX - start.x;
        offset.setValue(
          Math.max(0, Math.min(WIDTH, (open ? WIDTH : 0) + delta)),
        );
      }}
      onResponderRelease={({ nativeEvent: e }) => {
        const start = origin.current;
        if (!start) return finish(false);
        const dx = e.pageX - start.x;
        finish(
          open
            ? dx > -12
            : dx >= THRESHOLD && dx > 1.5 * Math.abs(e.pageY - start.y),
        );
      }}
      onResponderTerminate={() => finish(false)}
    >
      <LabelShift.Provider value={shift}>{children}</LabelShift.Provider>
      {visible && Platform.OS !== "web" ? (
        // Paseo gives horizontal ScrollViews priority over its panel gestures.
        // Only the open row owns the reverse swipe, through finger-up.
        <ScrollView
          horizontal
          pointerEvents={active ? "auto" : "none"}
          style={StyleSheet.absoluteFill}
          showsHorizontalScrollIndicator={false}
          overScrollMode="never"
          bounces={false}
          onScrollEndDrag={() => {
            offset.setValue(0);
            setVisible(false);
            finish(false);
          }}
        >
          <Pressable
            accessible={false}
            onPress={() => reveal(false)}
            style={{
              width: Dimensions.get("window").width + WIDTH,
              height: "100%",
            }}
          />
          {action}
        </ScrollView>
      ) : (
        action
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  container: { overflow: "hidden" },
  tray: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 2,
    width: WIDTH,
    alignItems: "center",
    justifyContent: "center",
  },
  target: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
});
