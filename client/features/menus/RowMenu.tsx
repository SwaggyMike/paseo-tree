import type React from "react";
import { useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { titleTargets, titleTarget } from "../../../shared/title-targets.ts";
import { naming, suggestTitle, type Suggestion } from "../../../shared/host";
import { useRpc, useSettings, type AgentRef } from "@getpaseo/plugin/client";
import { fills } from "../../core/palette";
import { copyText, Icon, Modal } from "../../host/ui";
import { DialogButtons, type PressState } from "../../ui/ActionButton";
import { IconPicker } from "../../ui/IconPicker";
import type { TreeContextValue } from "../tree/TreeContext";
import { DesktopPopover, type PopoverAnchor } from "./DesktopPopover";

import { RenameForm } from "./RenameForm";
import { DeleteFile } from "./DeleteFile";
import type { FileActions } from "../tree/fileActions";

function destination(id: string) {
  const target = titleTarget(id);
  if (!target) return "";
  const account =
    target.provider === "codex"
      ? "ChatGPT (Codex)"
      : target.provider === "claude"
        ? "Claude Code"
        : "Pi";
  return account + " · " + target.model;
}

export type MenuSpec = {
  id: string;
  path?: string;
  file?: FileActions;
  branch?: string | null;
  agent?: AgentRef;
  provider?: string;
  model?: string | null;
  open?: () => void;
  // Renames in Paseo itself; null restores Paseo's own name. Rows without it
  // get a label on this device instead.
  rename?: (name: string | null, expected?: string | null) => Promise<unknown>;
  markRead?: () => void;
  pin?: { pinned: boolean; toggle: () => Promise<unknown> };
  move?: React.ReactNode;
  undo?: () => void;
  up?: () => void;
  down?: () => void;
  archive?: {
    kind: "workspace" | "chat";
    detail?: string;
    confirm?: () => Promise<boolean>;
    run: () => Promise<unknown>;
  };
};

export type MenuMode =
  | "menu"
  | "rename"
  | "review"
  | "suggest"
  | "icon"
  | "move"
  | "archive"
  | "delete";

type Entry = {
  label: string;
  icon: string;
  run: () => void;
  danger?: boolean;
};

export async function runArchive(
  archive: NonNullable<MenuSpec["archive"]>,
  title: string,
  notify: TreeContextValue["notify"],
  ask?: () => void,
) {
  if (ask && archive.confirm && (await archive.confirm().catch(() => true))) {
    ask();
    return;
  }
  try {
    await archive.run();
    notify("Archived " + title, false);
  } catch (error) {
    notify(
      error instanceof Error
        ? error.message
        : "Paseo could not archive this item.",
      true,
    );
  }
}

export function RowMenu({
  ctx,
  spec,
  mode: initialMode,
  anchor = { x: 0, y: 0 },
  title,
  original,
  preview,
  requestArchive,
  expand,
  closed,
}: {
  ctx: TreeContextValue;
  spec: MenuSpec;
  mode: MenuMode;
  anchor?: PopoverAnchor;
  title: string;
  requestArchive: () => void;
  original: string;
  preview?: React.ReactNode;
  expand?: () => void;
  closed?: boolean;
}) {
  const [mode, setMode] = useState(initialMode);
  const suggest = useRpc(suggestTitle);
  const titles = useSettings(naming);
  const targets =
    titles.status === "ready" ? titleTargets(spec, titles.values) : [];
  const [reviewed, review] = useState<string[]>([]);
  const [proposal, setProposal] = useState<Suggestion>();
  const [saving, setSaving] = useState(false);
  const { touch, prefs, save, notify } = ctx;
  const colors = ctx.theme.colors;
  const close = () => {
    // Android would pass the keyboard on to the composer behind the sidebar.
    if (touch) Keyboard.dismiss();
    ctx.ui.closePopup(spec.id);
  };

  function setLabel(label?: string) {
    save((current) => {
      const labels = { ...current.labels };
      if (label) labels[spec.id] = label;
      else delete labels[spec.id];
      return { labels };
    });
  }

  async function propose() {
    if (!spec.agent || !reviewed.length) return;
    setProposal(undefined);
    setMode("suggest");
    try {
      setProposal(
        await suggest({
          agent: spec.agent.id,
          host: spec.agent.hostId,
          targets: reviewed,
        }),
      );
    } catch {
      setProposal({ error: "Could not reach this host. Try again later." });
    }
  }

  async function rename(name: string, expected?: string | null) {
    const changed = name !== original;
    if (spec.rename && (changed || spec.agent))
      await spec.rename(name || null, expected);
    setLabel(!spec.rename && changed ? name : undefined);
    close();
  }

  function archive() {
    if (!spec.archive) return;
    close();
    void runArchive(spec.archive, title, notify);
  }

  const entry = (
    label: string,
    icon: string,
    run: () => void | Promise<unknown>,
    failure = "Could not complete this action.",
  ): Entry => ({
    label,
    icon,
    run: async () => {
      close();
      try {
        await run();
      } catch {
        notify(failure, true);
      }
    },
  });
  const step = (label: string, icon: string, next: MenuMode): Entry => ({
    label,
    icon,
    run: () => setMode(next),
  });
  const copy = (label: string, text?: string | null) =>
    text &&
    entry(
      label,
      "Copy",
      () => copyText(text),
      "Could not copy to the clipboard.",
    );

  // Keep the same order on desktop and touch.
  const { pin, file } = spec;
  const entries = [
    file &&
      entry("Close file", "X", file.close, "Could not close this file tab."),
    copy("Copy path", file?.path),
    file?.reveal &&
      entry(
        "Reveal in Explorer",
        "FolderOpen",
        file.reveal,
        "Could not reveal this file in Explorer.",
      ),
    spec.open && entry("Open workspace", "FolderOpen", spec.open),
    step(file ? "Rename in sidebar" : "Rename", "Pencil", "rename"),
    spec.rename &&
      spec.agent &&
      targets.length > 0 && {
        label: "Rename with AI",
        icon: "Sparkles",
        run: () => {
          review(targets);
          setMode("review");
        },
      },
    pin &&
      entry(
        pin.pinned ? "Unpin" : "Pin to top",
        pin.pinned ? "PinOff" : "Pin",
        pin.toggle,
        "Could not update the workspace pin.",
      ),
    step("Icon and color", "Palette", "icon"),
    spec.markRead && entry("Mark as read", "CircleCheck", spec.markRead),
    spec.move && step("Move to workspace…", "CornerDownRight", "move"),
    spec.undo && entry("Undo move", "Undo2", spec.undo),
    spec.up && entry("Move up", "ArrowUp", spec.up),
    spec.down && entry("Move down", "ArrowDown", spec.down),
    copy("Copy path", spec.path),
    copy("Copy branch name", spec.branch),
    copy("Copy chat ID", spec.agent?.id),
    touch &&
      expand &&
      entry(
        closed ? "Expand" : "Collapse",
        closed ? "ChevronRight" : "ChevronDown",
        expand,
      ),
  ].filter((item): item is Entry => Boolean(item));

  // Touch always asks. Desktop checks the chat before deciding.
  const destructive: Entry | undefined = file?.target
    ? {
        ...step("Delete file", "Trash2", "delete"),
        danger: true,
      }
    : spec.archive && {
        label: "Archive",
        icon: "Archive",
        // Paseo keeps this plain in its own menu; red marks it on the phone sheet.
        danger: touch,
        run:
          spec.archive.kind === "chat" && !touch
            ? requestArchive
            : () => setMode("archive"),
      };

  const item = (
    { label, icon, run, danger }: Entry,
    select: (run: () => void) => void,
  ) => {
    const color = danger ? colors.statusDanger : colors.foreground;
    return (
      <Pressable
        key={label}
        accessibilityRole={touch ? "button" : "menuitem"}
        accessibilityLabel={label}
        onPress={() => select(run)}
        style={({ pressed, hovered, focused }: PressState) => [
          touch ? styles.itemTouch : styles.item,
          {
            backgroundColor:
              pressed || hovered || (focused && !touch)
                ? fills(colors).control
                : undefined,
          },
        ]}
      >
        <Icon
          name={icon}
          size={touch ? 18 : 14}
          color={danger ? color : colors.foregroundMuted}
        />
        <Text
          style={{
            fontSize: ctx.theme.fontSize?.base ?? (touch ? 15 : 14),
            color,
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  const menu = (select: (run: () => void) => void) => (
    <>
      {entries.map((entry) => item(entry, select))}
      {destructive && (
        <View style={[styles.separated, { borderTopColor: colors.border }]}>
          {item(destructive, select)}
        </View>
      )}
    </>
  );

  if (
    mode === "menu" &&
    !touch &&
    typeof HTMLElement.prototype.showPopover === "function"
  ) {
    return (
      <DesktopPopover anchor={anchor} title={title} onClose={close}>
        {(select) => (
          <View
            style={[
              styles.surface,
              { backgroundColor: colors.surface1, borderColor: colors.border },
            ]}
          >
            {menu(select)}
          </View>
        )}
      </DesktopPopover>
    );
  }

  const cancel = close;
  const content = {
    menu: menu((run) => run()),
    move: spec.move,
    delete: file && (
      <DeleteFile file={file} ctx={ctx} close={close} setSaving={setSaving} />
    ),
    icon: (
      <IconPicker
        touch={touch}
        id={spec.id}
        preview={preview}
        title={title}
        colors={colors}
        options={prefs}
        save={save}
      />
    ),
    review: (
      <>
        <Text style={{ color: colors.foreground }}>
          Send the current title and excerpts from your messages and recent
          replies to {destination(reviewed[0] ?? "")} using this host’s sign-in?{" "}
          {reviewed[1]
            ? "If it reaches its usage limit, the same text goes to " +
              destination(reviewed[1]) +
              ". "
            : ""}
          You can edit or reject the suggestion.
        </Text>
        <DialogButtons
          colors={colors}
          touch={touch}
          title="Suggest title"
          run={propose}
          cancel={cancel}
        />
      </>
    ),
    suggest:
      proposal && "suggestion" in proposal ? (
        <RenameForm
          colors={colors}
          touch={touch}
          hint={
            proposal.suggestion === proposal.current
              ? "The current name still fits. You can edit it below."
              : `Currently named “${proposal.current || title}”`
          }
          initial={proposal.current || title}
          suggested={proposal.suggestion}
          action="Rename"
          saving={saving}
          setSaving={setSaving}
          cancel={cancel}
          submit={(name) => rename(name, proposal.current)}
        />
      ) : (
        <>
          <Text
            accessibilityLiveRegion="polite"
            style={{ color: colors.foregroundMuted }}
          >
            {proposal?.error ?? "Reviewing the conversation…"}
          </Text>
          <DialogButtons
            colors={colors}
            touch={touch}
            title="Rename manually"
            run={() => setMode("rename")}
            cancel={cancel}
          />
        </>
      ),
    rename: (
      <RenameForm
        colors={colors}
        touch={touch}
        hint={
          spec.rename && spec.agent
            ? "Renames this chat on all devices."
            : spec.rename
              ? "Renames the workspace in Paseo on all your devices. Leave empty for the automatic name."
              : "Shown in this sidebar on this device only."
        }
        initial={title}
        saving={saving}
        setSaving={setSaving}
        cancel={cancel}
        submit={rename}
        restore={
          prefs.labels[spec.id]
            ? () => {
                setLabel();
                close();
              }
            : undefined
        }
      />
    ),
    archive: (
      <>
        <Text
          style={[
            { fontSize: ctx.theme.fontSize?.base ?? 14 },
            { color: colors.foreground },
          ]}
        >
          Archive {title}?{" "}
          {spec.archive?.detail ?? "This archives the chat on all devices."}
        </Text>
        <DialogButtons
          touch={touch}
          title="Confirm archive"
          colors={colors}
          danger
          run={archive}
          cancel={cancel}
        />
      </>
    ),
  }[mode];

  const heading = {
    menu: title,
    move: "Move " + title,
    icon: "Icon and color",
    rename: "Rename " + title,
    review: "Rename with AI",
    suggest: "Rename with AI",

    archive: title,
    delete: "Delete file?",
  }[mode];

  return (
    <Modal
      open
      title={heading}
      onOpenChange={(open) => {
        if (!open && !saving) close();
      }}
    >
      <Modal.Content>{content}</Modal.Content>
    </Modal>
  );
}

const styles = StyleSheet.create({
  surface: {
    padding: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  item: {
    paddingHorizontal: 8,
    minHeight: 28,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 6,
  },
  itemTouch: {
    paddingHorizontal: 9,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 6,
  },
  separated: {
    borderTopWidth: 1,
    marginTop: 4,
    paddingTop: 4,
  },
});
