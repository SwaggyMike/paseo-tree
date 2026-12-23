import type React from "react";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { type Status } from "../../core/attention";
import { fills } from "../../core/palette";
import { ChatStatus } from "../../ui/ChatStatus";
import { Icon } from "../../host/ui";
import { Mark } from "../../ui/Mark";
import { Tooltip } from "../../ui/Tooltip";
import type { PopoverAnchor } from "../menus/DesktopPopover";
import {
  RowMenu,
  runArchive,
  type MenuMode,
  type MenuSpec,
} from "../menus/RowMenu";
import { SwipeArchive, SwipeLabel } from "../gestures/SwipeArchive";
import { focusRow } from "./focusRow";
import { HeaderButton, RowTabStop } from "./RowControls";
import type { TreeContextValue } from "./TreeContext";
import { useTreeUi } from "./TreeUiStore";

export type RowKind = "project" | "workspace" | "tab";

const LEVELS: Record<RowKind, number> = { project: 1, workspace: 2, tab: 3 };
// Paseo 0.22's own sidebar heights: group header, workspace and tight row.
const HEIGHTS: Record<RowKind, number> = {
  project: 30,
  workspace: 36,
  tab: 28,
};

export type TreeRowProps = {
  kind: RowKind;
  ctx: TreeContextValue;
  title: string;
  indent: number;
  depth?: number;
  inlineCount?: number;
  onPress: () => void;
  spec?: MenuSpec;
  status?: Status;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  selected?: boolean;
  expand?: () => void;
  closed?: boolean;
  // Being archived or moved, so it cannot be opened or archived meanwhile.
  busy?: boolean;
};

export function TreeRow({
  kind,
  ctx,
  spec,
  status,
  title: original,
  indent,
  depth = 0,
  inlineCount,
  onPress,
  leading,
  trailing,
  selected = false,
  expand,
  closed,
  busy = false,
}: TreeRowProps) {
  const { touch, ui, prefs } = ctx;
  const colors = ctx.theme.colors;
  const rowFills = fills(colors);

  const inline = inlineCount !== undefined;
  const base = ctx.theme.fontSize?.base ?? (touch ? 15 : 14);
  const fontSize = inline ? base - 1 : base;
  const minHeight = touch ? 44 : HEIGHTS[kind];

  const id = spec?.id ?? "";
  const title = prefs.labels[id] || original;
  const shownStatus = status;

  const rowRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const muted = kind === "project" || (inline && !selected && !hover);
  // Where visible keyboard focus is: on the row itself or on a control in it.
  const [keyboardFocus, setKeyboardFocus] = useState<"row" | "control">();
  const [menu, setMenu] = useState<{ mode: MenuMode; anchor?: PopoverAnchor }>({
    mode: "menu",
  });
  const menuOpen = useTreeUi(ui, (state) => id !== "" && state.popup === id);
  const anyMenuOpen = useTreeUi(
    ui,
    (state) => (hover || keyboardFocus !== undefined) && state.popup !== "",
  );
  const current = useTreeUi(ui, (state) =>
    state.focused ? state.focused === id : ctx.firstRow === id,
  );

  // On web a row with a menu is a tree item: Tab reaches one row, arrow keys
  // move between rows. Other rows are plain buttons.
  const treeItem = ctx.web && spec !== undefined;
  const tabStop = !treeItem || current;

  // Hand the Tab stop back when this row goes away.
  useEffect(
    () => () => {
      if (!id) return;
      ui.clearFocused(id);
      ui.closePopup(id);
    },
    [ui, id],
  );

  useEffect(() => {
    if (busy && menuOpen) ui.closePopup(id);
  }, [busy, menuOpen, ui, id]);

  const openMenu = (mode: MenuMode, anchor?: PopoverAnchor) => {
    if (busy) return;
    rowRef.current?.focus({ preventScroll: true });
    setMenu({ mode, anchor });
    ui.showPopup(id);
  };

  const chatArchive =
    !busy && spec?.archive?.kind === "chat" ? spec.archive : undefined;
  const swipe = !!chatArchive && ctx.layout.compact && !ctx.selection;
  const revealed = useTreeUi(ui, (state) => swipe && state.revealed === id);
  useEffect(() => {
    if (revealed) return () => ui.hideArchive(id);
  }, [id, revealed, ui]);
  const checking = useRef(false);
  async function requestArchive() {
    if (!chatArchive || checking.current) return;
    checking.current = true;
    ui.closePopup(id);
    try {
      await runArchive(chatArchive, title, ctx.notify, () =>
        openMenu("archive"),
      );
    } finally {
      checking.current = false;
    }
  }
  const showActions =
    !revealed &&
    !busy &&
    !!spec &&
    (touch || hover || keyboardFocus !== undefined) &&
    !anyMenuOpen &&
    !ctx.selection &&
    !ctx.drag.current;
  const symbol = prefs.icons[id] ? (
    <Mark id={id} colors={colors} options={prefs} />
  ) : (
    leading
  );

  const fill = selected
    ? rowFills.selected
    : hover && !revealed
      ? rowFills.hover
      : undefined;

  // A chat's arrow fits inside its indent. Only children start farther right.
  const arrow = revealed || inline ? undefined : expand;
  const insetArrow = kind === "tab" && !!arrow;
  const row = (
    <View
      style={[
        styles.row,
        // Paseo hides the browser's outline and draws its own on buttons only.
        // On the filled view, because a fill would cover its parent's outline.
        keyboardFocus === "row" && [
          styles.focused,
          { outlineColor: colors.accent },
        ],
        {
          paddingLeft: insetArrow ? 0 : indent,
          minHeight,
          opacity: busy ? 0.55 : 1,
        },
        fill && [styles.fill, { backgroundColor: fill }],
      ]}
    >
      {arrow && (
        <View
          style={
            insetArrow ? { width: indent, alignItems: "flex-end" } : undefined
          }
        >
          <RowTabStop.Provider value={false}>
            <HeaderButton
              ctx={ctx}
              label={(closed ? "Expand " : "Collapse ") + title}
              icon={closed ? "ChevronRight" : "ChevronDown"}
              run={arrow}
            />
          </RowTabStop.Provider>
        </View>
      )}
      <View style={styles.main}>
        <SwipeLabel>
          <Pressable
            accessibilityLabel={title}
            accessibilityRole="button"
            accessibilityState={{
              selected,
              disabled: busy,
              expanded: expand ? !closed : undefined,
            }}
            disabled={busy}
            tabIndex={treeItem ? -1 : 0}
            onLongPress={
              touch && spec && !busy ? () => openMenu("menu") : undefined
            }
            onPress={() => {
              ui.showPopup("");
              if (!revealed) onPress();
            }}
            style={({ pressed }) => [
              styles.pressable,
              { minHeight, paddingVertical: touch ? 5 : 0 },
              inline && { gap: 6 },
              pressed && [styles.fill, { backgroundColor: rowFills.selected }],
            ]}
          >
            {treeItem && symbol ? (
              <span
                data-row-icon=""
                title="Icon and color"
                style={{ display: "flex", alignItems: "center", height: 26 }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  openMenu("icon");
                }}
              >
                {symbol}
              </span>
            ) : (
              symbol
            )}
            <Tooltip text={title}>
              <Text
                numberOfLines={touch ? 2 : 1}
                style={{
                  ...(inline ? { flexShrink: 1 } : { flex: 1 }),
                  fontSize,
                  lineHeight: touch
                    ? fontSize + 5
                    : Math.max(kind === "workspace" ? 20 : 16, fontSize + 3),
                  fontWeight: kind === "project" || inline ? "500" : "400",
                  opacity: muted || selected || hover ? 1 : 0.76,
                  color: muted ? colors.foregroundMuted : colors.foreground,
                }}
              >
                {title}
              </Text>
            </Tooltip>
            {inline && (
              <>
                <Text style={{ fontSize, color: colors.foregroundMuted }}>
                  · {inlineCount}
                </Text>
                <Icon
                  name={closed ? "ChevronDown" : "ChevronUp"}
                  size={14}
                  color={colors.foregroundMuted}
                />
              </>
            )}
          </Pressable>
        </SwipeLabel>
        {!touch && !showActions && spec && (
          <View style={{ width: chatArchive ? 52 : 28 }} />
        )}
        {/* Reserve the menu button and its gap so the chat keeps its width. */}
        {revealed && <View style={{ width: 48 }} />}
        {showActions && (
          <View style={styles.hoverActions}>
            {chatArchive && !touch && (
              <HeaderButton
                ctx={ctx}
                label={"Archive " + title}
                icon="Archive"
                run={() => void requestArchive()}
              />
            )}
            <HeaderButton
              ctx={ctx}
              label={"Open menu for " + title}
              icon="EllipsisVertical"
              run={() => {
                const rect = rowRef.current?.getBoundingClientRect();
                openMenu(
                  "menu",
                  rect ? { x: rect.right, y: rect.bottom } : undefined,
                );
              }}
            />
          </View>
        )}
      </View>
      {shownStatus && (
        <ChatStatus
          status={shownStatus}
          parent={kind !== "tab"}
          colors={colors}
        />
      )}
      {trailing}
    </View>
  );

  if (!spec) return row;

  const panel = !busy && menuOpen && (
    <RowMenu
      ctx={ctx}
      spec={spec}
      mode={menu.mode}
      anchor={menu.anchor}
      title={title}
      original={original}
      preview={symbol}
      requestArchive={requestArchive}
      expand={expand}
      closed={closed}
    />
  );

  const content = swipe ? (
    <SwipeArchive
      title={title}
      colors={colors}
      open={revealed}
      reveal={(show) => (show ? ui.reveal(id) : ui.hideArchive(id))}
      confirm={() => openMenu("archive")}
    >
      {row}
    </SwipeArchive>
  ) : (
    row
  );

  if (!ctx.web) {
    return (
      <RowTabStop.Provider value={tabStop}>
        {content}
        {panel}
      </RowTabStop.Provider>
    );
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const item = event.currentTarget;
    const { key } = event;
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.defaultPrevented
    )
      return;
    const letter = event.shiftKey ? key.toUpperCase() : "";
    let run: (() => void) | undefined;

    if (key === "Escape" && revealed) run = () => ui.hideArchive(id);
    else if (key === "ContextMenu" || (event.shiftKey && key === "F10")) {
      const { left, bottom } = item.getBoundingClientRect();
      run = () =>
        openMenu("menu", { x: left + indent, y: bottom, keyboard: true });
    } else if (letter === "M" && spec?.move) {
      run = () => openMenu("move");
    } else if (letter === "I") {
      run = () => openMenu("icon");
    } else if (key === "ArrowDown") {
      run = () => focusRow(item, "next");
    } else if (key === "ArrowUp") {
      run = () => focusRow(item, "previous");
    } else if (key === "Home") {
      run = () => focusRow(item, "first");
    } else if (key === "End") {
      run = () => focusRow(item, "last");
    } else if (key === "ArrowRight" && expand) {
      run = closed ? expand : () => focusRow(item, "child");
    } else if (key === "ArrowLeft") {
      run = expand && !closed ? expand : () => focusRow(item, "parent");
    } else if ((key === "Enter" || key === " ") && event.target === item) {
      run = busy ? undefined : onPress;
    }
    if (!run) return;
    event.preventDefault();
    run();
  }

  // The menu sits beside the tree item, not inside it. React sends events from
  // a dialog to its React parents, so a parent row would handle them again.
  return (
    <RowTabStop.Provider value={tabStop}>
      <div
        role="treeitem"
        aria-level={LEVELS[kind] + depth}
        aria-expanded={expand ? !closed : undefined}
        aria-selected={selected}
        aria-disabled={busy}
        ref={rowRef}
        tabIndex={current ? 0 : -1}
        onFocus={(event) => {
          ui.setFocused(id);
          const visible = event.target.matches(":focus-visible");
          const onRow = event.target === event.currentTarget;
          setKeyboardFocus(visible ? (onRow ? "row" : "control") : undefined);
        }}
        onBlur={() => setKeyboardFocus(undefined)}
        onClick={revealed ? () => ui.hideArchive(id) : undefined}
        onPointerDownCapture={
          revealed
            ? (event) => {
                // Keep Paseo’s web panel from starting its own swipe on this row.
                if (event.pointerType === "touch") event.stopPropagation();
              }
            : undefined
        }
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") setHover(true);
        }}
        onPointerLeave={() => setHover(false)}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          openMenu("menu", { x: event.clientX, y: event.clientY });
        }}
        onKeyDown={onKeyDown}
      >
        {content}
      </div>
      {panel}
    </RowTabStop.Provider>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 12,
    marginVertical: 1,
    marginHorizontal: 2,
  },
  // Set the radius together with the color. Android draws square corners when a
  // color is added later to a view that already had its radius.
  fill: {
    borderRadius: 8,
  },
  focused: {
    borderRadius: 8,
    outlineStyle: "solid",
    outlineWidth: 2,
    outlineOffset: -2,
  },
  main: {
    flexDirection: "row",
    flex: 1,
    minWidth: 0,
  },
  pressable: {
    flex: 1,
    cursor: "pointer",
    minWidth: 0,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  hoverActions: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 4,
  },
});
