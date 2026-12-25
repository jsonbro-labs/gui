/** Color themes: the editable colors of a theme, the CSS tokens derived from
 * them, and the themes JSONBro ships with.
 *
 * A theme names 21 colors (surfaces, text, accent, changes and JSON
 * highlighting); the translucent tokens (`--added-soft`, `--hover`, …) are
 * derived, so a custom theme never has to spell them out. */
import { alpha, contrast, mix, normalize, readable } from "./color";

export type ThemeKind = "dark" | "light";

export const COLOR_KEYS = [
  "canvas",
  "surface",
  "raised",
  "sunken",
  "border",
  "borderStrong",
  "text",
  "muted",
  "subtle",
  "accent",
  "onAccent",
  "added",
  "removed",
  "modified",
  "match",
  "key",
  "string",
  "number",
  "boolean",
  "null",
  "punctuation",
] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];
export type ThemeColors = Record<ColorKey, string>;

export interface Theme {
  id: string;
  name: string;
  kind: ThemeKind;
  colors: ThemeColors;
  /** Shipped with JSONBro: cannot be edited or deleted, only duplicated. */
  builtin?: boolean;
}

/** How the editor groups and names the colors. */
export const COLOR_GROUPS: { title: string; keys: [ColorKey, string, string][] }[] = [
  {
    title: "Surfaces",
    keys: [
      ["canvas", "Canvas", "Behind the panels"],
      ["surface", "Surface", "Panels and bars"],
      ["raised", "Raised", "Cards, menus, sheets"],
      ["sunken", "Sunken", "Fields and tracks"],
      ["border", "Border", "Dividers"],
      ["borderStrong", "Strong border", "Controls"],
    ],
  },
  {
    title: "Text",
    keys: [
      ["text", "Text", "Body text"],
      ["muted", "Muted", "Secondary text"],
      ["subtle", "Subtle", "Hints and placeholders"],
      ["accent", "Accent", "Selection and focus"],
      ["onAccent", "On accent", "Text on accent fills"],
    ],
  },
  {
    title: "Changes and messages",
    keys: [
      ["added", "Added", "Also what is valid"],
      ["removed", "Removed", "Also errors"],
      ["modified", "Modified", "Also warnings"],
      ["match", "Search match", "Behind the text"],
    ],
  },
  {
    title: "JSON",
    keys: [
      ["key", "Names", '"name":'],
      ["string", "Strings", '"text"'],
      ["number", "Numbers", "12.5"],
      ["boolean", "Booleans", "true, false"],
      ["null", "Null", "null"],
      ["punctuation", "Punctuation", "{ } [ ] : ,"],
    ],
  },
];

/** `borderStrong` → `--border-strong`. */
export const cssVar = (key: string) => `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

/** Every CSS custom property a theme sets. */
export function tokens(theme: Theme): Record<string, string> {
  const c = theme.colors;
  const dark = theme.kind === "dark";
  const soft = dark ? 0.18 : 0.12;
  const out: Record<string, string> = {};
  for (const key of COLOR_KEYS) out[cssVar(key)] = c[key];
  Object.assign(out, {
    "--accent-soft": alpha(c.accent, dark ? 0.16 : 0.12),
    "--hover": alpha(c.text, 0.05),
    "--added-soft": alpha(c.added, soft),
    "--removed-soft": alpha(c.removed, soft),
    "--modified-soft": alpha(c.modified, soft),
    "--on-match": readable(c.match, [c.canvas, c.text, "#000000", "#ffffff"]),
    "--match-soft": alpha(c.match, dark ? 0.3 : 0.35),
    "--shadow": dark ? "rgb(0 0 0 / 0.45)" : alpha(c.text, 0.1),
    "--scrim": dark ? "rgb(0 0 0 / 0.55)" : "rgb(0 0 0 / 0.28)",
    "--selection": alpha(c.accent, 0.28),
    "--scroll-thumb": alpha(c.muted, 0.35),
    "--scroll-thumb-hover": alpha(c.muted, 0.55),
  });
  return out;
}

/** The few colors every scheme has; the rest of a theme is derived. */
export interface Palette {
  kind: ThemeKind;
  bg: string;
  fg: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  orange?: string;
  accent?: string;
  /** Exact values for any color, where the scheme has one. */
  set?: Partial<ThemeColors>;
}

/** A whole theme from a palette: surfaces step away from the background,
 * text steps toward it, changes and highlighting take the ANSI hues. */
export function fromPalette(p: Palette): ThemeColors {
  const dark = p.kind === "dark";
  const bg = normalize(p.bg) ?? (dark ? "#1b1f24" : "#f8f9fb");
  const fg = normalize(p.fg) ?? (dark ? "#e6eaf0" : "#1b1f24");
  const accent = normalize(p.accent ?? p.blue) ?? fg;
  const base: ThemeColors = {
    canvas: dark ? mix(bg, "#000000", 0.22) : mix(bg, fg, 0.06),
    surface: bg,
    raised: dark ? mix(bg, fg, 0.05) : mix(bg, "#ffffff", 0.6),
    sunken: dark ? mix(bg, "#000000", 0.12) : mix(bg, fg, 0.035),
    border: mix(bg, fg, 0.12),
    borderStrong: mix(bg, fg, dark ? 0.2 : 0.21),
    text: fg,
    muted: mix(fg, bg, dark ? 0.3 : 0.25),
    subtle: mix(fg, bg, dark ? 0.5 : 0.45),
    accent,
    onAccent: contrast(bg, accent) >= 4.5 ? bg : readable(accent, ["#ffffff", "#000000"]),
    added: p.green,
    removed: p.red,
    modified: p.yellow,
    match: p.yellow,
    key: p.blue,
    string: p.green,
    number: p.orange ?? p.yellow,
    boolean: p.magenta,
    null: p.red,
    punctuation: mix(fg, bg, dark ? 0.35 : 0.3),
  };
  const colors = { ...base, ...p.set };
  for (const key of COLOR_KEYS) colors[key] = normalize(colors[key]) ?? base[key];
  return colors;
}

const theme = (id: string, name: string, p: Palette): Theme => ({
  id,
  name,
  kind: p.kind,
  colors: fromPalette(p),
  builtin: true,
});

export const BUILTIN_THEMES: Theme[] = [
  {
    id: "jsonbro-dark",
    name: "JSONBro Dark",
    kind: "dark",
    builtin: true,
    colors: {
      canvas: "#0a0f18",
      surface: "#0f1622",
      raised: "#172131",
      sunken: "#0b111b",
      border: "#222d3d",
      borderStrong: "#3a485e",
      text: "#e6edf6",
      muted: "#a3b1c4",
      subtle: "#8393aa",
      accent: "#6ba5ff",
      onAccent: "#0a192f",
      added: "#4cc38a",
      removed: "#ff7b80",
      modified: "#e5b454",
      match: "#e5b454",
      key: "#6ba5ff",
      string: "#8fd6a5",
      number: "#f2b880",
      boolean: "#c9a4ff",
      null: "#ff9aa2",
      punctuation: "#8393aa",
    },
  },
  {
    id: "jsonbro-light",
    name: "JSONBro Light",
    kind: "light",
    builtin: true,
    colors: {
      canvas: "#eaeff6",
      surface: "#f7f9fc",
      raised: "#ffffff",
      sunken: "#eff3f8",
      border: "#dae2ec",
      borderStrong: "#b3c0d0",
      text: "#0a192f",
      muted: "#4a5a70",
      subtle: "#596a81",
      accent: "#1259d8",
      onAccent: "#ffffff",
      added: "#11734b",
      removed: "#c02532",
      modified: "#8a5a00",
      match: "#f5c542",
      key: "#1259d8",
      string: "#11734b",
      number: "#a14a00",
      boolean: "#7a3fd0",
      null: "#b0273c",
      punctuation: "#596a81",
    },
  },
  theme("gruvbox-dark", "Gruvbox Dark", {
    kind: "dark",
    bg: "#282828",
    fg: "#ebdbb2",
    red: "#fb4934",
    green: "#b8bb26",
    yellow: "#fabd2f",
    blue: "#83a598",
    magenta: "#d3869b",
    cyan: "#8ec07c",
    orange: "#fe8019",
    set: {
      canvas: "#1d2021",
      raised: "#32302f",
      sunken: "#1d2021",
      border: "#3c3836",
      borderStrong: "#504945",
      muted: "#bdae93",
      subtle: "#928374",
    },
  }),
  theme("gruvbox-light", "Gruvbox Light", {
    kind: "light",
    bg: "#fbf1c7",
    fg: "#3c3836",
    red: "#9d0006",
    green: "#79740e",
    yellow: "#b57614",
    blue: "#076678",
    magenta: "#8f3f71",
    cyan: "#427b58",
    orange: "#af3a03",
    set: {
      canvas: "#f2e5bc",
      raised: "#f9f5d7",
      sunken: "#f2e5bc",
      border: "#ebdbb2",
      borderStrong: "#d5c4a1",
      muted: "#665c54",
      subtle: "#928374",
      onAccent: "#fbf1c7",
    },
  }),
  theme("catppuccin-mocha", "Catppuccin Mocha", {
    kind: "dark",
    bg: "#1e1e2e",
    fg: "#cdd6f4",
    red: "#f38ba8",
    green: "#a6e3a1",
    yellow: "#f9e2af",
    blue: "#89b4fa",
    magenta: "#f5c2e7",
    cyan: "#94e2d5",
    orange: "#fab387",
    accent: "#cba6f7",
    set: {
      canvas: "#11111b",
      sunken: "#181825",
      border: "#313244",
      borderStrong: "#45475a",
      muted: "#a6adc8",
      subtle: "#7f849c",
    },
  }),
  theme("catppuccin-latte", "Catppuccin Latte", {
    kind: "light",
    bg: "#eff1f5",
    fg: "#4c4f69",
    red: "#d20f39",
    green: "#40a02b",
    yellow: "#df8e1d",
    blue: "#1e66f5",
    magenta: "#ea76cb",
    cyan: "#179299",
    orange: "#fe640b",
    accent: "#8839ef",
    set: {
      canvas: "#dce0e8",
      sunken: "#e6e9ef",
      border: "#ccd0da",
      borderStrong: "#bcc0cc",
      muted: "#6c6f85",
      subtle: "#8c8fa1",
    },
  }),
  theme("tokyo-night", "Tokyo Night", {
    kind: "dark",
    bg: "#1a1b26",
    fg: "#c0caf5",
    red: "#f7768e",
    green: "#9ece6a",
    yellow: "#e0af68",
    blue: "#7aa2f7",
    magenta: "#bb9af7",
    cyan: "#7dcfff",
    orange: "#ff9e64",
    set: {
      canvas: "#16161e",
      sunken: "#16161e",
      raised: "#1f2335",
      border: "#292e42",
      borderStrong: "#3b4261",
      muted: "#a9b1d6",
      subtle: "#565f89",
    },
  }),
  theme("tokyo-night-day", "Tokyo Night Day", {
    kind: "light",
    bg: "#e1e2e7",
    fg: "#3760bf",
    red: "#f52a65",
    green: "#587539",
    yellow: "#8c6c3e",
    blue: "#2e7de9",
    magenta: "#9854f1",
    cyan: "#007197",
    orange: "#b15c00",
    set: {
      canvas: "#d0d5e3",
      raised: "#e9e9ed",
      border: "#c4c8da",
      borderStrong: "#a8aecb",
      muted: "#6172b0",
      subtle: "#848cb5",
    },
  }),
  theme("solarized-dark", "Solarized Dark", {
    kind: "dark",
    bg: "#002b36",
    fg: "#93a1a1",
    red: "#dc322f",
    green: "#859900",
    yellow: "#b58900",
    blue: "#268bd2",
    magenta: "#d33682",
    cyan: "#2aa198",
    orange: "#cb4b16",
    set: { canvas: "#00212b", raised: "#073642", muted: "#839496", subtle: "#586e75" },
  }),
  theme("solarized-light", "Solarized Light", {
    kind: "light",
    bg: "#fdf6e3",
    fg: "#586e75",
    red: "#dc322f",
    green: "#859900",
    yellow: "#b58900",
    blue: "#268bd2",
    magenta: "#d33682",
    cyan: "#2aa198",
    orange: "#cb4b16",
    set: { canvas: "#eee8d5", muted: "#657b83", subtle: "#93a1a1" },
  }),
  theme("rose-pine", "Rosé Pine", {
    kind: "dark",
    bg: "#191724",
    fg: "#e0def4",
    red: "#eb6f92",
    green: "#9ccfd8",
    yellow: "#f6c177",
    blue: "#9ccfd8",
    magenta: "#c4a7e7",
    cyan: "#9ccfd8",
    orange: "#ebbcba",
    accent: "#c4a7e7",
    set: {
      raised: "#1f1d2e",
      border: "#26233a",
      borderStrong: "#403d52",
      muted: "#908caa",
      subtle: "#6e6a86",
    },
  }),
  theme("rose-pine-dawn", "Rosé Pine Dawn", {
    kind: "light",
    bg: "#faf4ed",
    fg: "#575279",
    red: "#b4637a",
    green: "#286983",
    yellow: "#ea9d34",
    blue: "#286983",
    magenta: "#907aa9",
    cyan: "#56949f",
    orange: "#d7827e",
    accent: "#907aa9",
    set: {
      canvas: "#f2e9e1",
      raised: "#fffaf3",
      sunken: "#f4ede8",
      border: "#dfdad9",
      borderStrong: "#cecacd",
      muted: "#797593",
      subtle: "#9893a5",
    },
  }),
  theme("everforest-dark", "Everforest Dark", {
    kind: "dark",
    bg: "#2d353b",
    fg: "#d3c6aa",
    red: "#e67e80",
    green: "#a7c080",
    yellow: "#dbbc7f",
    blue: "#7fbbb3",
    magenta: "#d699b6",
    cyan: "#83c092",
    orange: "#e69875",
    set: {
      canvas: "#232a2e",
      sunken: "#272e33",
      raised: "#343f44",
      border: "#3d484d",
      borderStrong: "#475258",
      muted: "#9da9a0",
      subtle: "#859289",
    },
  }),
  theme("everforest-light", "Everforest Light", {
    kind: "light",
    bg: "#fdf6e3",
    fg: "#5c6a72",
    red: "#f85552",
    green: "#8da101",
    yellow: "#dfa000",
    blue: "#3a94c5",
    magenta: "#df69ba",
    cyan: "#35a77c",
    orange: "#f57d26",
    set: {
      canvas: "#efebd4",
      sunken: "#f4f0d9",
      raised: "#fffbef",
      border: "#e6e2cc",
      borderStrong: "#d8d3ba",
      muted: "#829181",
      subtle: "#939f91",
    },
  }),
  theme("one-dark", "One Dark", {
    kind: "dark",
    bg: "#282c34",
    fg: "#abb2bf",
    red: "#e06c75",
    green: "#98c379",
    yellow: "#e5c07b",
    blue: "#61afef",
    magenta: "#c678dd",
    cyan: "#56b6c2",
    orange: "#d19a66",
    set: {
      canvas: "#21252b",
      sunken: "#21252b",
      raised: "#2c313a",
      border: "#353b45",
      borderStrong: "#3e4451",
      subtle: "#5c6370",
    },
  }),
  theme("one-light", "One Light", {
    kind: "light",
    bg: "#fafafa",
    fg: "#383a42",
    red: "#e45649",
    green: "#50a14f",
    yellow: "#c18401",
    blue: "#4078f2",
    magenta: "#a626a4",
    cyan: "#0184bc",
    orange: "#986801",
    set: { canvas: "#eaeaeb", raised: "#ffffff", sunken: "#f0f0f1", muted: "#696c77", subtle: "#a0a1a7" },
  }),
  theme("nord", "Nord", {
    kind: "dark",
    bg: "#2e3440",
    fg: "#d8dee9",
    red: "#bf616a",
    green: "#a3be8c",
    yellow: "#ebcb8b",
    blue: "#81a1c1",
    magenta: "#b48ead",
    cyan: "#8fbcbb",
    orange: "#d08770",
    accent: "#88c0d0",
    set: {
      canvas: "#242933",
      sunken: "#292e39",
      raised: "#3b4252",
      border: "#3b4252",
      borderStrong: "#434c5e",
      subtle: "#616e88",
    },
  }),
  theme("dracula", "Dracula", {
    kind: "dark",
    bg: "#282a36",
    fg: "#f8f8f2",
    red: "#ff5555",
    green: "#50fa7b",
    yellow: "#f1fa8c",
    blue: "#8be9fd",
    magenta: "#ff79c6",
    cyan: "#8be9fd",
    orange: "#ffb86c",
    accent: "#bd93f9",
    set: {
      canvas: "#21222c",
      sunken: "#21222c",
      border: "#44475a",
      borderStrong: "#565970",
      subtle: "#6272a4",
    },
  }),
];

export const DEFAULT_THEME: Record<ThemeKind, string> = {
  light: "jsonbro-light",
  dark: "jsonbro-dark",
};

/** A theme read from storage or a file, with every color present and valid
 * (missing or broken ones fall back to the default theme of its kind). */
export function sanitize(input: unknown): Theme | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const kind: ThemeKind = raw.kind === "light" ? "light" : "dark";
  const id = typeof raw.id === "string" && raw.id ? raw.id : null;
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 60) : null;
  const colors = raw.colors && typeof raw.colors === "object" ? (raw.colors as Record<string, unknown>) : null;
  if (!id || !name || !colors) return null;
  const fallback = BUILTIN_THEMES.find((t) => t.id === DEFAULT_THEME[kind])!.colors;
  const out = {} as ThemeColors;
  for (const key of COLOR_KEYS) {
    const value = typeof colors[key] === "string" ? normalize(colors[key] as string) : null;
    out[key] = value ?? fallback[key];
  }
  return { id, name, kind, colors: out };
}

export function newThemeId(name: string, taken: Set<string>) {
  const body = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const slug = `custom-${body || "theme"}`;
  let id = slug;
  for (let n = 2; taken.has(id); n++) id = `${slug}-${n}`;
  return id;
}
