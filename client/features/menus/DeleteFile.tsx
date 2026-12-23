import { useEffect, useRef, useState } from "react";
import { Text } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { trashFile, type FileResult } from "../../../shared/files";
import { DialogButtons } from "../../ui/ActionButton";
import type { FileActions } from "../tree/fileActions";
import type { TreeContextValue } from "../tree/TreeContext";

const unsaved = "Save or discard your changes before deleting this file.";
const changed = "This file tab changed. Reopen its menu.";

export function DeleteFile({
  file,
  ctx,
  close,
  setSaving,
}: {
  file: FileActions;
  ctx: TreeContextValue;
  close: () => void;
  setSaving: (saving: boolean) => void;
}) {
  const trash = useRpc(trashFile);
  const [original] = useState(file);
  const [result, setResult] = useState<FileResult>();
  const pending = useRef(false);
  const colors = ctx.theme.colors;

  useEffect(() => {
    let active = true;
    async function preview() {
      try {
        if (!original.target || !original.check()) return { error: unsaved };
        return await trash(original.target);
      } catch {
        return {
          error: "Could not check the file. Reopen the menu and try again.",
        };
      }
    }
    void preview().then((value) => {
      if (active) setResult(value);
    });
    return () => {
      active = false;
    };
  }, [original, trash]);

  async function confirm() {
    if (
      !same ||
      !original.target ||
      !result ||
      !("version" in result) ||
      pending.current
    )
      return;
    try {
      if (!original.check()) {
        setResult({ error: unsaved });
        return;
      }
    } catch {
      setResult({ error: changed });
      return;
    }
    pending.current = true;
    setSaving(true);
    try {
      const response = await trash({
        ...original.target,
        expected: result.version,
      });
      if ("removed" in response) {
        close();
        // Never close a reused tab or a buffer edited during the request.
        try {
          if (original.check()) original.close();
        } catch {
          // The tab may already have disappeared.
        }
        ctx.notify("Moved file to " + result.destination, false);
      } else {
        setResult(response);
      }
    } catch {
      setResult({
        error:
          "Lost contact with the host. Check the file and Trash before retrying.",
      });
    } finally {
      setSaving(false);
      pending.current = false;
    }
  }

  const same =
    file.target &&
    file.path === original.path &&
    file.target.workspace === original.target?.workspace &&
    file.target.host === original.target?.host;
  return (
    <>
      <Text selectable style={{ color: colors.foreground }}>
        {original.path}
      </Text>
      <Text style={{ color: colors.foreground }}>
        {!same
          ? changed
          : !result
            ? "Checking file…"
            : "version" in result
              ? "Move this file to " +
                result.destination +
                "? This affects all devices. Check for unsaved edits elsewhere first."
              : "error" in result
                ? result.error
                : changed}
      </Text>
      <DialogButtons
        touch={ctx.touch}
        colors={colors}
        title={pending.current ? "Moving…" : "Move to Trash"}
        danger
        disabled={!same || !result || !("version" in result) || pending.current}
        cancel={pending.current ? undefined : close}
        run={() => void confirm()}
      />
    </>
  );
}
