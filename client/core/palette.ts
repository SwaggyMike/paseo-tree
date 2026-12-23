export type ProviderPaletteEntry = {
  readonly id: string;
  readonly name: string;
  readonly colorName: string;
  readonly dark: string;
  readonly light: string;
};

export const PROVIDERS: readonly ProviderPaletteEntry[] = [
  { id: "claude", name: "Claude", colorName: "Coral", dark: "#E18C72", light: "#A34428" },
  { id: "codex", name: "Codex", colorName: "Teal", dark: "#78C7C4", light: "#146F72" },
  { id: "antigravity", name: "Antigravity", colorName: "Blue", dark: "#89AEED", light: "#345FA4" },
  { id: "pi", name: "Pi", colorName: "Lavender", dark: "#C0A1E6", light: "#754AA1" },
  { id: "copilot", name: "Copilot", colorName: "Slate", dark: "#B3BED7", light: "#526083" },
  { id: "kiro", name: "Kiro", colorName: "Rose", dark: "#DDA1BF", light: "#8C3968" },
  { id: "minimax", name: "MiniMax", colorName: "Red", dark: "#DB959B", light: "#93414B" },
  { id: "opencode", name: "OpenCode", colorName: "Silver", dark: "#CCD6DF", light: "#475468" },
  { id: "omp", name: "OMP", colorName: "Periwinkle", dark: "#ABBCE8", light: "#445991" },
];

export const palette: Record<string, [string, string]> = Object.fromEntries(
  PROVIDERS.map((entry) => [entry.id, [entry.dark, entry.light]]),
);

function channels(color: string): number[] | undefined {
  const trimmed = color.trim();
  const hex = /^#([a-f\d]{3,8})$/i.exec(trimmed)?.[1];
  const rgb = hex
    ? (hex.length <= 4 ? [...hex].map((c) => c + c) : hex.match(/../g)!).map(
        (value) => parseInt(value, 16),
      )
    : trimmed.match(/[\d.]+/g)?.map(Number);
  return rgb && rgb.length >= 3 ? rgb.slice(0, 3) : undefined;
}

export function isDark(color: string): boolean {
  const rgb = channels(color);
  return !rgb || rgb[0] * 0.213 + rgb[1] * 0.715 + rgb[2] * 0.072 < 137;
}

function mix(from: number[], to: number[], amount: number): string {
  const mixed = from.map((c, i) => Math.round(c + (to[i] - c) * amount));
  return "rgb(" + mixed.join(", ") + ")";
}

type Surfaces = {
  surface0: string;
  surface1: string;
  surface2: string;
  foreground: string;
};

// Paseo doesn't share its sidebar hover and selected colors with plugins. In
// dark themes surface1 and surface2 match them. In light themes the sidebar is
// already surface2, so step from there toward the text color.
export function fills(colors: Surfaces) {
  const from = channels(colors.surface2);
  const to = channels(colors.foreground);
  if (isDark(colors.surface0) || !from || !to) {
    return {
      hover: colors.surface1,
      selected: colors.surface2,
      control: colors.surface2,
    };
  }
  const step = (amount: number) => mix(from, to, amount);
  return { hover: step(0.07), selected: step(0.145), control: step(0.07) };
}

// Use the theme’s amber tone for the reversible archive action.
export function archiveTint(colors: { surface0: string; statusWarning: string }) {
  const from = channels(colors.surface0);
  const to = channels(colors.statusWarning);
  if (!from || !to) return colors.surface0;
  return mix(from, to, isDark(colors.surface0) ? 0.2 : 0.12);
}

export function toneColor(surface0: string, tone?: string): string | undefined {
  if (!tone) return undefined;
  const pair = palette[tone];
  return pair ? pair[isDark(surface0) ? 0 : 1] : undefined;
}
