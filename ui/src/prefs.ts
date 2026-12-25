/** The user's preferences. The server keeps them (`gui-settings.json`), because the desktop
 * app has another port each time. `localStorage` belongs to one port, so it is of no use. */
import { useEffect, useState } from "react";
import { create } from "zustand";
import { call } from "./api";
import type { Scope } from "./protocol";
import { get, keepToasts, take, tellHistory, toast } from "./store";
import { BUILTIN_THEMES, DEFAULT_THEME, sanitize, type Theme, type ThemeKind, tokens } from "./themes/themes";

export type ModePref = "system" | "light" | "dark";
/** `system` follows the OS's "reduce motion". */
export type Motion = "system" | "full" | "reduced";
export type Density = "compact" | "normal" | "relaxed";
/** When a changed text is read again, besides on request. */
export type FormatWhen = "typing" | "paste" | "asked";
export type Picture = "tree" | "graph";
export type ChangesDock = "middle" | "right" | "bottom";
export type StartMode = "format" | "visual";

export interface Prefs {
  mode: ModePref;
  lightTheme: string;
  darkTheme: string;
  customThemes: Theme[];
  /** Interface text size in px. The `--text-*` tokens grow around it. */
  textSize: number;
  codeSize: number;
  /** Font families, empty for the platform's. */
  uiFont: string;
  codeFont: string;
  /** Zoom of the whole window, in percent. */
  uiScale: number;
  density: Density;
  motion: Motion;
  toastSeconds: number;

  sidebar: boolean;
  statusBar: boolean;
  /** Where each splitter is, as a share of its room. */
  splits: Record<string, number>;

  formatWhen: FormatWhen;
  indent: number;
  lineNumbers: boolean;
  indentGuides: boolean;
  repairsPanel: boolean;
  /** Largest text to edit, in MB. Larger ones are shown but not typed into. */
  editLimitMb: number;

  picture: Picture;
  sideText: boolean;
  sideSource: boolean;
  inspector: boolean;
  openAs: StartMode;
  /** Where a search looks at first. */
  searchScope: Scope;

  strict: boolean;
  changesDock: ChangesDock;
  paintAll: boolean;
  compareLimitMb: number;
  alignBudget: number;

  keepHistory: boolean;
  historyEntries: number;
  historyEntryKb: number;
  historyTotalMb: number;
}

/** Smallest and largest value of each number a user can type. */
export const LIMITS = {
  textSize: [11, 20],
  codeSize: [9, 32],
  uiScale: [50, 300],
  toastSeconds: [1, 60],
  indent: [0, 16],
  editLimitMb: [0, 20],
  compareLimitMb: [1, 1024],
  alignBudget: [0, 1_000_000_000],
  historyEntries: [1, 1000],
  historyEntryKb: [1, 10_240],
  historyTotalMb: [1, 100],
} as const satisfies Partial<Record<keyof Prefs, readonly [number, number]>>;

export const DEFAULTS: Prefs = {
  mode: "system",
  lightTheme: DEFAULT_THEME.light,
  darkTheme: DEFAULT_THEME.dark,
  customThemes: [],
  textSize: 13,
  codeSize: 13,
  uiFont: "",
  codeFont: "",
  uiScale: 100,
  density: "normal",
  motion: "system",
  toastSeconds: 4,

  sidebar: true,
  statusBar: true,
  splits: {},

  formatWhen: "typing",
  indent: 2,
  lineNumbers: true,
  indentGuides: true,
  repairsPanel: true,
  editLimitMb: 2,

  picture: "tree",
  sideText: true,
  sideSource: false,
  inspector: true,
  openAs: "format",
  searchScope: "all",

  strict: false,
  changesDock: "middle",
  paintAll: true,
  compareLimitMb: 25,
  alignBudget: 1_000_000,

  keepHistory: true,
  historyEntries: 50,
  historyEntryKb: 128,
  historyTotalMb: 5,
};

const CHOICES: Partial<Record<keyof Prefs, readonly string[]>> = {
  mode: ["system", "light", "dark"],
  density: ["compact", "normal", "relaxed"],
  motion: ["system", "full", "reduced"],
  formatWhen: ["typing", "paste", "asked"],
  picture: ["tree", "graph"],
  openAs: ["format", "visual"],
  searchScope: ["all", "keys", "values"],
  changesDock: ["middle", "right", "bottom"],
};

/** The next multiple of 10 up (`step` 1) or down (-1), within the limits. */
export function nextScale(scale: number, step: 1 | -1) {
  const [min, max] = LIMITS.uiScale;
  const next = step > 0 ? Math.floor(scale / 10) * 10 + 10 : Math.ceil(scale / 10) * 10 - 10;
  return Math.min(max, Math.max(min, next));
}

/** A font family's name without what would end the CSS string around it. */
export function cleanFont(name: string) {
  return name.replace(/["\\\n\r;{}]/g, "").slice(0, 80);
}

/** Whatever was stored, made whole and valid. An old or hand-edited file cannot break
 * the UI. */
export function sanitizePrefs(input: unknown): Prefs {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out = structuredClone(DEFAULTS);
  const fits = (key: keyof Prefs, value: unknown) => {
    if (typeof value !== typeof DEFAULTS[key]) return false;
    if (key in CHOICES) return CHOICES[key]!.includes(value as string);
    if (key in LIMITS) {
      const [min, max] = LIMITS[key as keyof typeof LIMITS];
      return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
    }
    return typeof value !== "object";
  };
  for (const key of Object.keys(DEFAULTS) as (keyof Prefs)[]) {
    if (fits(key, raw[key])) Object.assign(out, { [key]: raw[key] });
  }
  out.uiFont = cleanFont(out.uiFont);
  out.codeFont = cleanFont(out.codeFont);
  if (Array.isArray(raw.customThemes)) {
    const seen = new Set(BUILTIN_THEMES.map((t) => t.id));
    out.customThemes = raw.customThemes.map(sanitize).filter((t): t is Theme => !!t && !seen.has(t.id) && !!seen.add(t.id));
  }
  for (const [name, share] of Object.entries((raw.splits as object | null) ?? {})) {
    if (typeof share === "number" && share > 0 && share < 1) out.splits[name] = share;
  }
  return out;
}

export const usePrefs = create<Prefs>(() => structuredClone(DEFAULTS));
tellHistory(() => usePrefs.getState().keepHistory);

let saving: ReturnType<typeof setTimeout> | undefined;
/** A settings file that cannot be read is left alone, and so are changes made here. */
let writable = true;
let warned = false;

async function saveNow() {
  if (!writable) {
    if (!warned) toast(`Settings are not kept, because ${get().boot?.settingsFile ?? "their file"} cannot be read`, true);
    warned = true;
    return;
  }
  const reply = await call({ command: "settings", settings: usePrefs.getState() });
  take(reply);
  if (reply.error) toast(reply.error, true);
}

/** Change preferences. They apply at once and are saved shortly after, because dragging
 * changes them many times a second. */
export function setPrefs(change: Partial<Prefs> | ((prefs: Prefs) => Partial<Prefs>)) {
  usePrefs.setState(change);
  clearTimeout(saving);
  saving = setTimeout(() => void saveNow(), 300);
}

export function resetPrefs(keys?: (keyof Prefs)[]) {
  const fresh = structuredClone(DEFAULTS);
  setPrefs(keys ? Object.fromEntries(keys.map((key) => [key, fresh[key]])) : fresh);
}

/** Take over what the server read at the start. */
export function startPrefs(settings: unknown, canSave: boolean) {
  writable = canSave;
  usePrefs.setState(sanitizePrefs(settings), true);
}

// ---- themes ----

export function allThemes(prefs: Pick<Prefs, "customThemes"> = usePrefs.getState()): Theme[] {
  return [...BUILTIN_THEMES, ...prefs.customThemes];
}

export function findTheme(id: string, kind: ThemeKind, prefs: Pick<Prefs, "customThemes"> = usePrefs.getState()): Theme {
  const themes = allThemes(prefs);
  return themes.find((t) => t.id === id && t.kind === kind) ?? themes.find((t) => t.id === DEFAULT_THEME[kind])!;
}

/** The height of a row of code, in px. Known in advance, so that a long list needs no
 * measuring. */
export function rowHeight({ density, codeSize }: Pick<Prefs, "density" | "codeSize">) {
  return Math.round(codeSize * { compact: 1.4, normal: 1.6, relaxed: 1.9 }[density]);
}

export type DisplayPrefs = Pick<Prefs, "textSize" | "codeSize" | "uiFont" | "codeFont" | "motion" | "density" | "toastSeconds">;

/** Set the text sizes, fonts, row height and motion on `<html>`. */
export function applyDisplay(prefs: DisplayPrefs) {
  const root = document.documentElement;
  // How far each token is from the base size.
  const sizes = { "2xs": -2, xs: -1, sm: 0, base: 1, lg: 5, xl: 7 };
  for (const [name, offset] of Object.entries(sizes)) root.style.setProperty(`--text-${name}`, `${prefs.textSize + offset}px`);
  root.style.setProperty("--code-size", `${prefs.codeSize}px`);
  root.style.setProperty("--code-row", `${rowHeight(prefs)}px`);
  for (const [token, font] of [["--font-ui", prefs.uiFont], ["--font-mono", prefs.codeFont]]) {
    const name = cleanFont(font).trim();
    if (name) root.style.setProperty(token, `"${name}", var(${token}-default)`);
    else root.style.removeProperty(token);
  }
  root.dataset.motion = prefs.motion;
  keepToasts(prefs.toastSeconds);
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(tokens(theme))) root.style.setProperty(name, value);
  root.style.colorScheme = theme.kind;
  root.dataset.theme = theme.kind;
}

/** Whether a media query holds, followed live. */
export function useMedia(query: string) {
  const [holds, setHolds] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const change = () => setHolds(media.matches);
    change();
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [query]);
  return holds;
}
export const useSystemDark = () => useMedia("(prefers-color-scheme: dark)");

/** The kind of theme that shows. */
export function useKind(): ThemeKind {
  const dark = useSystemDark();
  const mode = usePrefs((p) => p.mode);
  return mode === "system" ? (dark ? "dark" : "light") : mode;
}
