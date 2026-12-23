import { execFile } from "node:child_process";
import { constants } from "node:fs";
import {
  access,
  lstat,
  mkdir,
  mkdtemp,
  realpath,
  rename,
  writeFile,
} from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { FileRequest, FileResult } from "../shared/files.ts";

const gio = "/usr/bin/gio";
const run = promisify(execFile);

async function systemTrash() {
  if (process.platform !== "linux") return false;
  return access(gio, constants.X_OK).then(
    () => true,
    () => false,
  );
}

function inside(root: string, path: string) {
  const part = relative(root, path);
  return !isAbsolute(part) && part !== ".." && !part.startsWith(".." + sep)
    ? part
    : "";
}

async function recoverableMove(path: string, recovery: string) {
  await mkdir(recovery, { recursive: true, mode: 0o700 });
  const folder = await mkdtemp(join(recovery, "file-"));
  await mkdir(join(folder, "contents"), { mode: 0o700 });
  await writeFile(join(folder, "original-path.txt"), path, {
    flag: "wx",
    mode: 0o600,
  });
  // Rename only. A different filesystem or a failure must leave the source alone.
  await rename(path, join(folder, "contents", basename(path)));
}

export async function handleFileTrash(
  request: FileRequest,
  { paseo }: PluginHandlerContext,
  home: string,
  useSystemTrash = systemTrash,
): Promise<FileResult> {
  const { host, workspace, path, expected } = request;
  const denied = {
    error: "Only regular files inside this workspace can be moved to Trash.",
  };
  try {
    const { self } = await paseo.hosts.list();
    if (self.serverId !== host) return denied;
    const entry = await paseo.workspaces.ref(workspace).refresh();
    if (!entry || entry.id !== workspace || entry.archivingAt) return denied;
    const directory = entry.workspaceDirectory;
    if (
      !isAbsolute(directory) ||
      !isAbsolute(path) ||
      resolve(path) !== path ||
      /[\0\r\n]/.test(path)
    )
      return denied;
    const part = inside(directory, path);
    if (
      !part ||
      part.split(sep).some((piece) => piece.toLowerCase() === ".git")
    )
      return denied;
    if (process.platform === "win32" && /[:]|[. ](?:\\|$)/.test(part))
      return denied;

    const [root, actual, state] = await Promise.all([
      realpath(directory),
      realpath(path),
      realpath(home),
    ]);
    // Refuse symlinks (including intervening directories) and daemon state.
    if (actual !== join(root, part) || inside(state, actual)) return denied;
    const native = await useSystemTrash();
    const recovery = join(state, "plugin-data", "paseo-tree", "trash");
    const destination = native ? "Trash on the host" : recovery;
    const stat = await lstat(actual, { bigint: true });
    if (!stat.isFile()) return denied;
    const version = JSON.stringify([
      host,
      workspace,
      path,
      destination,
      String(stat.dev),
      String(stat.ino),
      String(stat.size),
      String(stat.ctimeNs),
      String(stat.mtimeNs),
    ]);
    if (!expected) return { version, destination };
    if (expected !== version)
      return { error: "The file changed. Review it before trying again." };
    if (native) {
      await run(gio, ["trash", "--", actual], { timeout: 10000 });
    } else {
      await recoverableMove(actual, recovery);
    }
    return { removed: true };
  } catch {
    return {
      error: expected
        ? "Could not confirm the move to Trash. Check the file and Trash before retrying."
        : "Could not check this file. Check its location and permissions.",
    };
  }
}
