import type { PluginLayoutTab, WorkspaceRef } from "@getpaseo/plugin/client";
import type { TreeContextValue } from "./TreeContext";

// File panels may use either an absolute path or a workspace-relative path.
// Explorer requires the relative form with forward slashes, even on Windows.
export function filePaths(directory: string, value: unknown) {
  if (typeof value !== "string" || !value || /[\0\r\n]/.test(value)) return {};
  const windows = /^(?:[A-Za-z]:[\\/]|\\\\)/.test(directory);
  const normalize = (s: string) => (windows ? s.replaceAll("\\", "/") : s);
  const base = normalize(directory).replace(/\/+$/, "") + "/";
  const raw = normalize(value);
  const absolute = /^(?:\/|[A-Za-z]:\/)/.test(raw);
  if (!/^(?:\/|[A-Za-z]:\/)/.test(base) || /^(~|[a-zA-Z]:[^/])/.test(raw))
    return { path: value };
  const path = absolute ? raw : base + raw.replace(/^\.\//, "");
  const full = windows ? path.replaceAll("/", "\\") : path;
  const part = path.slice(base.length);
  if (
    !path.startsWith(base) ||
    part.includes("\\") ||
    part.trim() !== part ||
    part.split("/").some((s) => !s || s === "." || s === "..")
  )
    return { path: full };
  return { path: full, relative: part };
}

export function fileActions(
  ctx: TreeContextValue,
  source: WorkspaceRef,
  directory: string,
  tab: PluginLayoutTab,
) {
  const { path, relative } = filePaths(directory, tab.params.path);
  const local = source.hostId === ctx.localHost;
  const layout = () => ctx.client.workspaceLayout(source.id);
  function current() {
    const tabs = layout().get().tabs;
    const file = tabs.find((entry) => entry.id === tab.id);
    if (file?.panelId !== "paseo/file" || file.params.path !== tab.params.path)
      throw Error("This file tab changed. Reopen its menu.");
    return tabs;
  }
  return {
    path,
    close() {
      current();
      layout().close(tab.id);
    },
    reveal:
      relative && local
        ? () => {
            current();
            ctx.navigation.openWorkspace(source);
            layout().open(
              { panelId: "paseo/files", params: { reveal: relative } },
              { placement: { type: "explorer" } },
            );
            layout().explorer.show();
          }
        : undefined,
    target:
      local && relative && path
        ? { host: source.hostId, workspace: source.id, path }
        : undefined,
    check() {
      return !current().some(
        (entry) =>
          entry.panelId === "paseo/file" &&
          entry.modified &&
          filePaths(directory, entry.params.path).path === path,
      );
    },
  };
}

export type FileActions = ReturnType<typeof fileActions>;
