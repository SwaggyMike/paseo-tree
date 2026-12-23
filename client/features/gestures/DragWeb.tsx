import type React from "react";
import { useState } from "react";
import { View } from "react-native";

export type DragItem =
  | { kind: "project"; key: string }
  | { kind: "workspace"; key: string; project: string }
  | {
      kind: "tab";
      source: string;
      tab: string;
      origin: string;
      chat?: boolean;
      file?: boolean;
      label?: string;
      provider?: string;
    };

export type Dnd = { current: DragItem | null };

type Props = {
  web: boolean;
  disabled?: boolean;
  dropOnly?: boolean;
  drag: Dnd;
  item: DragItem;
  accent: string;
  children: React.ReactNode;
  drop?: (item: DragItem, after: boolean) => void;
};

// React Native Web filters DOM drag events on View. Keep the DOM boundary web-only.
export function DragWeb({
  dropOnly,
  web,
  disabled,
  drag,
  item,
  accent,
  children,
  drop,
}: Props) {
  const [edge, setEdge] = useState<"before" | "after" | "inside" | "">("");
  if (!web) return <View>{children}</View>;
  const draggable = !disabled && !dropOnly;

  const accepts = () => {
    const dragging = drag.current;
    if (
      disabled ||
      !drop ||
      !dragging ||
      (dropOnly && dragging.kind !== "tab")
    ) {
      return false;
    }
    if (item.kind === "project") {
      return (
        (dragging.kind === "tab" && !!dragging.chat) ||
        (dragging.kind === "workspace"
          ? dragging.project !== item.key
          : dragging.kind === "project" && item.key !== dragging.key)
      );
    }
    if (item.kind === "workspace") {
      return dragging.kind === "tab"
        ? !dragging.file && (!!dragging.chat || dragging.origin === item.key)
        : dragging.kind === "workspace" && item.key !== dragging.key;
    }
    return (
      dragging.kind === "tab" &&
      !!dragging.file === !!item.file &&
      (dragging.chat || dragging.origin === item.origin) &&
      (dragging.source !== item.source || dragging.tab !== item.tab)
    );
  };

  function isAfterMidpoint(event: React.DragEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientY > rect.top + rect.height / 2;
  }

  return (
    <div
      draggable={draggable}
      style={{
        cursor: draggable ? "grab" : "auto",
        borderRadius: 6,
        outline: edge === "inside" ? "2px solid " + accent : undefined,
        outlineOffset: -2,
        boxShadow:
          edge === "before" || edge === "after"
            ? "inset 0 " + (edge === "after" ? "-2px " : "2px ") + accent
            : undefined,
      }}
      onDragStart={(event) => {
        // React also sends drags that start in this row's dialogs.
        if (!event.currentTarget.contains(event.target as Node)) return;
        if (!draggable) {
          event.preventDefault();
          return;
        }
        drag.current = item;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", "Workspace Tree");
      }}
      onDragEnd={() => {
        drag.current = null;
        setEdge("");
      }}
      onDragOver={(event) => {
        if (!accepts()) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        setEdge(
          drag.current?.kind !== item.kind
            ? "inside"
            : isAfterMidpoint(event)
              ? "after"
              : "before",
        );
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setEdge("");
        }
      }}
      onDrop={(event) => {
        setEdge("");
        if (!accepts()) return;
        event.preventDefault();
        event.stopPropagation();
        const dragging = drag.current!;
        drag.current = null;
        drop!(dragging, isAfterMidpoint(event));
      }}
    >
      {children}
    </div>
  );
}
