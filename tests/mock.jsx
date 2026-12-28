import { z } from "zod";
import React from "react";
import { createPortal } from "react-dom";
export { ScrollView, TextInput } from "react-native";
export {
  useWorkspace,
  useWorkspaces,
  useAgent,
  useAgents,
  useProject,
  useProjects,
} from "sdk/client-state.js";
export { useWorkspaceLayout } from "sdk/workspace-layout.js";

export const Icon = ({ name, size, color }) => (
  <span
    data-icon={name}
    data-size={size}
    data-color={color}
    style={{ color: "#bbb" }}
  >
    {{
      FolderOpen: "▱",
      ChevronDown: "⌄",
      ChevronRight: "›",
      GripVertical: "⠿",
    }[name] ?? "·"}
  </span>
);

export const ProviderIcon = ({ color, provider }) => (
  <span data-provider={provider} style={{ color }}>
    {provider[0]}
  </span>
);

export const ProjectIcon = ({ project, displayName, size = 16 }) => {
  window.projectRenders = (window.projectRenders ?? 0) + 1;
  return (
    <span
      data-project-icon={project?.key ?? ""}
      style={{
        display: "inline-grid",
        placeItems: "center",
        width: size,
        height: size,
        fontSize: 10,
        borderRadius: 3,
        background: "#434c5e",
        color: "#eceff4",
      }}
    >
      {(displayName || "?")[0]}
    </span>
  );
};

export const Loading = () => <div role="progressbar">Loading...</div>;

const toastListeners = new Set();
let currentToast = null;
function setToast(next) {
  currentToast = next;
  toastListeners.forEach((fn) => fn());
}

export function MockToastHost() {
  const [, bump] = React.useReducer((n) => n + 1, 0);
  React.useEffect(() => {
    toastListeners.add(bump);
    return () => {
      toastListeners.delete(bump);
    };
  }, []);
  if (!currentToast) return null;
  return (
    <div
      role="status"
      data-toast-variant={currentToast.variant}
      style={{
        position: "fixed",
        bottom: 8,
        left: 8,
        right: 8,
        background: "#383e49",
        color: "#eceff4",
        padding: 8,
        borderRadius: 6,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        zIndex: 200,
      }}
    >
      <span>{currentToast.message}</span>
      <button type="button" aria-label="Dismiss" onClick={() => setToast(null)}>
        Dismiss
      </button>
    </div>
  );
}

export function useToast() {
  return React.useMemo(
    () => ({
      show(message, options) {
        setToast({ message, variant: options?.variant ?? "default" });
      },
      error(message) {
        setToast({ message, variant: "error" });
      },
    }),
    [],
  );
}

export const useHosts = () => [
  { serverId: "host", status: window.hostStatus ?? "online" },
  ...(window.multiHost || window.chatsWithoutTabs
    ? [{ serverId: "remote", status: "offline" }]
    : []),
];

export const defineSettings = (d) => d;
export const defineRpc = (d) => d;

// The server half. Tests answer with window.moveAnswer; by default every chat
// that is idle and read moves, the way the daemon does it.
export function useRpc(contract) {
  return React.useCallback(
    async (input) => {
      if (contract.name === "chat.title-models")
        return [
          { value: "codex/gpt-test", label: "Codex · Test" },
          { value: "pi/deepseek/deepseek-flash", label: "Pi · DeepSeek Flash" },
        ];
      if (contract.name === "chat.archive-child") {
        const { parent, child } = contract.input.parse(input);
        window.childArchive = input;
        const rows = window.spawned[parent];
        if (rows.find((row) => row.id === child)?.status === "running")
          return "running";
        window.spawned[parent] = rows.filter((row) => row.id !== child);
        return "archived";
      }
      if (contract.name === "chat.children") {
        if (window.testingRunning && input.parents.includes("0"))
          window.checkedRunning = true;
        return input.parents.map((parent) => ({
          parent, children: window.spawned?.[parent] ?? [],
        }));
      }
      if (contract.name === "chat.move-support") return !window.unsupportedHost;
      if (contract.name === "workspace.check")
        return { pending: !!window.pending };
      const run =
        contract.name === "chat.suggest-title"
          ? window.suggestTitle
          : contract.name === "chat.rename"
            ? window.renameChat
            : window.moveChat;
      return contract.output.parse(await run(contract.input.parse(input)));
    },
    [contract],
  );
}

export async function copyText(value) {
  window.copied = value;
}

const settingsListeners = new Set();
let settingsSaving = false;
let settingsError = null;
window.reloads = 0;
window.writes = 0;
function notifySettings() {
  settingsListeners.forEach((fn) => fn());
}

export function useSettings(def) {
  if (def.scope === "host") {
    const [values, set] = React.useState(() =>
      def.schema.parse(window["host_" + def.id] ?? {}),
    );
    return {
      values,
      status: "ready",
      revision: "host",
      reload: async () => {},
      save: async (next) => {
        set((window["host_" + def.id] = def.schema.parse(next)));
        return true;
      },
    };
  }
  const [, bump] = React.useReducer((n) => n + 1, 0);
  if (!window.__settingsParsed) {
    window.saved = def.schema.parse(window.saved || {});
    window.__settingsParsed = true;
  }
  const [published, setPublished] = React.useState(() => window.saved);

  React.useEffect(() => {
    const sync = () => {
      setPublished(window.saved);
      bump();
    };
    settingsListeners.add(sync);
    return () => {
      settingsListeners.delete(sync);
    };
  }, []);

  if (window.invalidSettings) {
    return {
      status: "invalid",
      error: "Stored settings are invalid.",
      revision: "invalid",
      saving: settingsSaving,
      saveError: null,
      save: async () => false,
      reload: async () => {
        notifySettings();
      },
      reset: async () => {
        window.invalidSettings = false;
        window.saved = def.schema.parse({});
        notifySettings();
        return true;
      },
    };
  }

  return {
    values: published,
    saving: settingsSaving,
    revision: JSON.stringify(published),
    status: "ready",
    saveError: settingsError,
    reload: async () => {
      window.reloads++;
      settingsError = null;
      if (window.holdReload) {
        window.publishReload = notifySettings;
        bump();
        return;
      }
      notifySettings();
    },
    reset: async () => {
      window.saved = def.schema.parse({});
      notifySettings();
      return true;
    },
    save: async (next, revision) => {
      window.writes++;
      settingsError = null;
      settingsSaving = true;
      notifySettings();
      if (window.delay) {
        await new Promise((resolve) => setTimeout(resolve, window.delay));
      }
      settingsSaving = false;
      if (window.failSave) {
        window.failSave = false;
        notifySettings();
        return false;
      }
      if (window.conflicts > 0) {
        window.conflicts--;
        window.saved = { ...window.saved, size: (window.saved.size ?? 0) + 1 };
      }
      if (revision !== JSON.stringify(window.saved)) {
        settingsError = "Settings changed. Reload before saving.";
        // Paseo leaves the old revision in the cache until reload.
        bump();
        return false;
      }
      const committed = (window.saved = z.json().parse(def.schema.parse(next)));
      if (window.publishDelay) {
        bump();
        setTimeout(() => {
          setPublished(committed);
          notifySettings();
        }, window.publishDelay);
      } else {
        setPublished(committed);
        notifySettings();
      }
      return true;
    },
  };
}

export function SettingsSection({ title, children }) {
  return (
    <section aria-label={title} style={{ marginTop: 12 }}>
      <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>
        {title}
      </div>
      {children}
    </section>
  );
}

export function SettingsCard({ children }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {children}
    </div>
  );
}

export function SettingsRow({ label, hint, error, children }) {
  return (
    <div style={{ padding: 6 }}>
      <div style={{ fontSize: 14 }}>{label}</div>
      {hint && <div style={{ fontSize: 12, opacity: 0.7 }}>{hint}</div>}
      {error && <div role="alert">{error}</div>}
      {children}
    </div>
  );
}

export function SettingsSelect({
  label,
  value,
  options,
  hint,
  onValueChange,
  disabled,
}) {
  return (
    <SettingsRow label={label} hint={hint}>
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onValueChange(event.target.value)}
      >
        {options.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
    </SettingsRow>
  );
}

export function SettingsSwitch({
  label,
  hint,
  value,
  onValueChange,
  disabled,
}) {
  return (
    <SettingsRow label={label} hint={hint}>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={value}
        disabled={disabled}
        onClick={() => onValueChange(!value)}
        style={{ minHeight: 44, minWidth: 44 }}
      >
        {value ? "On" : "Off"}
      </button>
    </SettingsRow>
  );
}

export function SettingsAction({
  label,
  hint,
  error,
  actionLabel,
  onPress,
  disabled,
}) {
  return (
    <SettingsRow label={label} hint={hint} error={error}>
      <button
        type="button"
        aria-label={actionLabel}
        disabled={disabled}
        onClick={onPress}
        style={{ minHeight: 44, minWidth: 44 }}
      >
        {actionLabel}
      </button>
    </SettingsRow>
  );
}

export const getPaseoClient = (host) => window.testHost(host);

export function Modal({ children, title, onOpenChange }) {
  // Paseo closes the top dialog on Escape. It notes the focused element while
  // rendering and returns focus there if that element still exists.
  const latest = React.useRef();
  latest.current = onOpenChange;
  const [opener] = React.useState(() => document.activeElement);
  React.useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") latest.current(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (document.contains(opener)) queueMicrotask(() => opener.focus());
    };
  }, []);
  return createPortal(
    <div
      role="dialog"
      aria-label={title}
      style={{
        position: "fixed",
        inset: 0,
        background: "#2e3440",
        color: "white",
        display: "flex",
        flexDirection: "column",
        zIndex: 100,
      }}
    >
      <div>{title}</div>
      <button aria-label="Close picker" onClick={() => onOpenChange(false)}>
        Close
      </button>
      {children}
    </div>,
    document.body,
  );
}

Modal.Content = ({ children, scrollable = true }) => (
  <div
    style={{
      display: "flex",
      flexDirection: "column",
      minHeight: 0,
      flex: 1,
      overflow: scrollable ? "auto" : "hidden",
    }}
  >
    {children}
  </div>
);
