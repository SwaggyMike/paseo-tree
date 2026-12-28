import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { parseEnv } from "node:util";

// A failure the user can act on. Messages follow the model name and never
// contain addresses, header values, credentials or response text.
export class TitleProblem extends Error {}

type Environment = Record<string, string | undefined>;

export type CodexProvider = {
  base_url?: string | null;
  wire_api?: string | null;
  env_key?: string | null;
  experimental_bearer_token?: string | null;
  auth?: {
    command: string;
    args?: string[] | null;
    cwd?: string | null;
    timeout_ms?: number | null;
  } | null;
  gateway_oauth?: unknown;
  aws?: unknown;
  requires_openai_auth?: boolean | null;
  query_params?: Record<string, string> | null;
  http_headers?: Record<string, string> | null;
  env_http_headers?: Record<string, string> | null;
};

export const codexHome = () =>
  process.env.CODEX_HOME || join(homedir(), ".codex");

export async function readOptional(path: string) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

// Codex also loads $CODEX_HOME/.env, except for its own CODEX_ settings.
async function codexEnvironment(): Promise<Environment> {
  const environment: Environment = { ...process.env };
  const saved = parseEnv(await readOptional(join(codexHome(), ".env")));
  for (const [name, value] of Object.entries(saved)) {
    if (!name.toUpperCase().startsWith("CODEX_")) environment[name] = value;
  }
  return environment;
}

// Ask Codex for its resolved configuration instead of parsing TOML here.
// This starts no conversation and sends nothing to a model.
export async function readCodexProvider(signal: AbortSignal) {
  const windows = process.platform === "win32";
  const child = spawn("codex", ["app-server"], {
    cwd: tmpdir(),
    signal,
    // npm installs Codex as a .cmd file on Windows, which needs a shell.
    shell: windows,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const failed = new Promise<never>((_, reject) => {
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.on("exit", () => reject(new Error("Codex exited")));
  });
  const send = (message: object) =>
    child.stdin.write(JSON.stringify(message) + "\n");

  async function readConfig() {
    send({
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "paseo-tree", version: "1" } },
    });
    for await (const line of createInterface({ input: child.stdout })) {
      const message = JSON.parse(line);
      if (message.error) throw new Error("Codex rejected the request");
      if (message.id === 1) {
        send({ method: "initialized" });
        send({ id: 2, method: "config/read", params: {} });
      }
      if (message.id === 2) return message.result.config;
    }
    throw new Error("Codex closed its output");
  }

  try {
    const config = await Promise.race([readConfig(), failed]);
    const id: string = config.model_provider || "openai";
    const provider: CodexProvider | undefined = config.model_providers?.[id];
    return { id, provider };
  } catch {
    if (signal.aborted) throw signal.reason;
    throw new TitleProblem(
      "couldn’t read the Codex provider settings. Check that codex runs on the Paseo host.",
    );
  } finally {
    child.stdin.end();
    if (!windows) child.kill();
  }
}

function commandToken(
  auth: NonNullable<CodexProvider["auth"]>,
  env: Environment,
  signal: AbortSignal,
) {
  return new Promise<string>((resolve, reject) => {
    execFile(
      auth.command,
      auth.args ?? [],
      {
        cwd: auth.cwd ?? codexHome(),
        env,
        signal,
        timeout: auth.timeout_ms ?? 5000,
        windowsHide: true,
      },
      (error, stdout) => {
        const token = stdout.trim();
        if (!error && token) return resolve(token);
        reject(
          signal.aborted
            ? signal.reason
            : new TitleProblem(
                "couldn’t get a token from the Codex provider’s auth command.",
              ),
        );
      },
    ).stdin?.end();
  });
}

async function bearerToken(
  provider: CodexProvider,
  env: Environment,
  signal: AbortSignal,
) {
  if (provider.env_key) {
    const token = env[provider.env_key]?.trim();
    if (token) return token;
    throw new TitleProblem(
      `needs ${provider.env_key}, which is not set for the Paseo host or in Codex’s .env file.`,
    );
  }
  if (provider.experimental_bearer_token)
    return provider.experimental_bearer_token;
  if (provider.auth) return commandToken(provider.auth, env, signal);
  // Codex can forward its ChatGPT login to a gateway. This plugin never does.
  if (provider.gateway_oauth || provider.aws || provider.requires_openai_auth)
    throw new TitleProblem(
      "uses a Codex provider sign-in that Workspace Tree does not support. Choose another title model in settings.",
    );
}

export async function providerRequest(
  id: string,
  provider: CodexProvider | undefined,
  signal: AbortSignal,
) {
  if (!provider?.base_url)
    throw new TitleProblem(
      `uses the Codex provider “${id}”, which has no base_url to send title requests to.`,
    );
  if (provider.wire_api && provider.wire_api !== "responses")
    throw new TitleProblem(
      "uses a Codex provider without the Responses API, which titles need.",
    );

  let url: URL;
  try {
    url = new URL(provider.base_url);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
      throw new Error();
  } catch {
    throw new TitleProblem("needs a valid HTTP or HTTPS Codex provider base_url without embedded credentials.");
  }

  const env = await codexEnvironment();
  const headers = new Headers(provider.http_headers ?? {});
  for (const [header, variable] of Object.entries(
    provider.env_http_headers ?? {},
  )) {
    const value = env[variable]?.trim();
    if (value) headers.set(header, value);
  }
  const token = await bearerToken(provider, env, signal);
  if (token) headers.set("authorization", "Bearer " + token);

  url.pathname = url.pathname.replace(/\/+$/, "") + "/responses";
  for (const [name, value] of Object.entries(provider.query_params ?? {}))
    url.searchParams.set(name, value);
  return { url, headers };
}

export function connectionProblem(error: unknown) {
  const cause = (error as { cause?: { code?: unknown } })?.cause;
  const code =
    typeof cause?.code === "string" && /^[A-Z0-9_]+$/.test(cause.code)
      ? ` (${cause.code})`
      : "";
  return new TitleProblem(
    `couldn’t connect to the Codex provider${code}. Check the network, proxy and certificates on the Paseo host.`,
  );
}
