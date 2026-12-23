import type React from "react";
import { Platform } from "react-native";

// React Native Web drops `title`, so a layout-free wrapper carries the tooltip.
export function Tooltip({
  text,
  children,
}: {
  text: string;
  children: React.ReactNode;
}) {
  if (Platform.OS !== "web") return children;
  return (
    <span title={text} style={{ display: "contents" }}>
      {children}
    </span>
  );
}
