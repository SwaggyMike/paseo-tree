import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";

export type LayoutInfo = PluginSidebarViewProps["layout"];

export function isWebPlatform(layout: LayoutInfo): boolean {
  return layout.platform === "web";
}

// Phones and tablets get finger-sized targets and action sheets. Pointer
// layouts get compact rows, hover controls and popover menus.
export function isTouchUi(layout: LayoutInfo): boolean {
  if (layout.compact || layout.platform !== "web") return true;
  return typeof window !== "undefined" &&
    !!window.matchMedia?.("(pointer: coarse)").matches;
}
