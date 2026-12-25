/** Every setting, once: where it is, what it is called, what it does, the control that
 * changes it and its default. The pages, the search, the "Reset" next to a changed setting
 * and the list of changed settings all come from this table. */
import type { ComponentType, ReactNode } from "react";
import {
  Braces,
  GitCompareArrows,
  History,
  Keyboard,
  LayoutDashboard,
  ListTree,
  type LucideIcon,
  Monitor as SystemIcon,
  Moon,
  Palette,
  Sun,
  Type,
  Waypoints,
  Wrench,
} from "lucide-react";
import { FontField, NumberField, type Options, Segmented, Select, Switch } from "../ds/controls";
import { keyLabel } from "../keys";
import { allThemes, DEFAULTS, findTheme, LIMITS, type Prefs, setPrefs, usePrefs } from "../prefs";
import type { ThemeKind } from "../themes/themes";

export type SectionId = "appearance" | "text" | "layout" | "format" | "visual" | "compare" | "history" | "shortcuts" | "advanced";

export const SECTIONS: Record<SectionId, { title: string; about: string; Icon: LucideIcon }> = {
  appearance: { title: "Themes", about: "Light and dark colors. You can import a color scheme or make your own.", Icon: Palette },
  text: { title: "Text & display", about: "How large things are, which fonts they use, and how much moves.", Icon: Type },
  layout: { title: "Layout", about: "Which bars and panes show, and where.", Icon: LayoutDashboard },
  format: { title: "Format", about: "How documents are read and written out.", Icon: Braces },
  visual: { title: "Visual", about: "The tree, the graph, and what is beside them.", Icon: Waypoints },
  compare: { title: "Compare", about: "What counts as a change, and how much work goes into finding them.", Icon: GitCompareArrows },
  history: { title: "History", about: "What is kept, so that you can come back to it. JSONBro for the terminal shares it.", Icon: History },
  shortcuts: { title: "Shortcuts", about: "What the keyboard does.", Icon: Keyboard },
  advanced: { title: "Backup & reset", about: "Move your settings to another computer, or go back to the defaults.", Icon: Wrench },
};

export const NAV: { title: string; sections: SectionId[] }[] = [
  { title: "Interface", sections: ["appearance", "text", "layout"] },
  { title: "Documents", sections: ["format", "visual", "compare", "history"] },
  { title: "JSONBro", sections: ["shortcuts", "advanced"] },
];

export const sectionOf = (name: string): SectionId => (name in SECTIONS ? (name as SectionId) : "appearance");

export interface ControlProps {
  label: string;
  describedBy?: string;
}

/** How a setting is read, changed and put back. */
interface Binding {
  Control?: ComponentType<ControlProps>;
  value?: (prefs: Prefs) => unknown;
  /** The preferences to put back to their defaults. */
  keys?: (keyof Prefs)[];
  /** The default, in words. */
  standard?: string;
}

export interface Setting extends Binding {
  section: SectionId;
  group?: string;
  label: string;
  hint?: ReactNode | ((prefs: Prefs) => ReactNode);
  /** Other words someone may search for. */
  keywords?: string;
  /** Found by the search, but laid out by its page rather than as a row. */
  custom?: boolean;
  /** Hidden while this is false. */
  when?: (context: { prefs: Prefs; native: boolean }) => boolean;
}

// ---- controls for a preference ----

type KeysOf<T> = { [K in keyof Prefs]: Prefs[K] extends T ? K : never }[keyof Prefs];

function bind<K extends keyof Prefs>(key: K, words: (value: Prefs[K]) => string): Binding {
  return { value: (p) => p[key], keys: [key], standard: words(DEFAULTS[key]) };
}

function toggle(key: KeysOf<boolean>): Binding {
  return {
    ...bind(key, (on) => (on ? "on" : "off")),
    Control: (props) => <Switch {...props} on={usePrefs((p) => p[key])} onChange={(on) => setPrefs({ [key]: on })} />,
  };
}

function number(key: keyof typeof LIMITS, unit: string, step = 1): Binding {
  const [min, max] = LIMITS[key];
  return {
    ...bind(key, (n) => (unit === "%" ? `${n}%` : `${n} ${unit}`)),
    Control: (props) => <NumberField {...props} min={min} max={max} step={step} unit={unit} value={usePrefs((p) => p[key])} onChange={(n) => setPrefs({ [key]: n })} />,
  };
}

function choice<K extends KeysOf<string>>(key: K, options: Options<Prefs[K]>): Binding {
  return {
    ...bind(key, (value) => options.find(([v]) => v === value)?.[1] ?? value),
    Control: (props) => <Segmented<Prefs[K]> {...props} value={usePrefs((p) => p[key])} options={options} onChange={(value) => setPrefs({ [key]: value })} />,
  };
}

function font(key: "uiFont" | "codeFont", known: readonly string[]): Binding {
  return {
    ...bind(key, () => "the system's"),
    Control: (props) => <FontField {...props} known={known} value={usePrefs((p) => p[key])} onChange={(name) => setPrefs({ [key]: name })} />,
  };
}

function theme(kind: ThemeKind): Binding {
  const key = kind === "dark" ? "darkTheme" : "lightTheme";
  return {
    ...bind(key, (id) => findTheme(id, kind, DEFAULTS).name),
    Control: (props) => {
      const prefs = usePrefs();
      const options = allThemes(prefs)
        .filter((t) => t.kind === kind)
        .map((t) => [t.id, t.name] as const);
      return <Select {...props} value={findTheme(prefs[key], kind, prefs).id} options={options} onChange={(id) => setPrefs({ [key]: id })} />;
    },
  };
}

const UI_FONTS = [
  "Inter", "SF Pro Text", "Helvetica Neue", "Avenir Next", "Segoe UI", "Roboto", "Ubuntu", "Cantarell", "Noto Sans",
  "Open Sans", "IBM Plex Sans", "Source Sans 3", "Atkinson Hyperlegible", "OpenDyslexic", "Verdana", "Arial",
] as const;
const CODE_FONTS = [
  "JetBrains Mono", "Fira Code", "SF Mono", "Menlo", "Monaco", "Cascadia Code", "Consolas", "Source Code Pro",
  "IBM Plex Mono", "Hack", "Iosevka", "Geist Mono", "Ubuntu Mono", "DejaVu Sans Mono", "Roboto Mono", "Noto Sans Mono",
  "Inconsolata", "Victor Mono", "Berkeley Mono", "MesloLGS NF", "Courier New",
] as const;

// ---- the table ----

const keeps = ({ prefs }: { prefs: Prefs }) => prefs.keepHistory;

export const SETTINGS: Record<string, Setting> = {
  mode: {
    section: "appearance",
    label: "Color mode",
    hint: "System follows your computer's setting.",
    keywords: "appearance dark light night day",
    ...choice("mode", [
      ["system", "System", SystemIcon],
      ["light", "Light", Sun],
      ["dark", "Dark", Moon],
    ]),
  },
  darkTheme: { section: "appearance", label: "Dark theme", hint: "Shown in dark mode.", keywords: "colors scheme gruvbox catppuccin tokyo nord dracula", custom: true, ...theme("dark") },
  lightTheme: { section: "appearance", label: "Light theme", hint: "Shown in light mode.", keywords: "colors scheme gruvbox catppuccin solarized", custom: true, ...theme("light") },
  importTheme: { section: "appearance", label: "Import, create or edit a theme", keywords: "vs code base16 terminal iterm alacritty kitty color scheme custom export", custom: true },

  textSize: { section: "text", group: "Text", label: "Text size", hint: "Menus, buttons and lists. Icons and spacing stay as they are.", keywords: "font size bigger smaller letters", ...number("textSize", "px") },
  uiFont: { section: "text", group: "Text", label: "Interface font", hint: "Menus, lists and buttons.", keywords: "typeface family", ...font("uiFont", UI_FONTS) },
  codeSize: { section: "text", group: "Text", label: "Document text size", hint: "The input, the formatted text and the tree.", keywords: "font code size bigger smaller json", ...number("codeSize", "px") },
  codeFont: { section: "text", group: "Text", label: "Document font", hint: "The input, the formatted text, the tree and the graph.", keywords: "code monospace typeface family json", ...font("codeFont", CODE_FONTS) },
  density: {
    section: "text",
    group: "Display",
    label: "Row spacing",
    hint: "Compact fits more lines on the screen.",
    keywords: "line height density compact relaxed",
    ...choice("density", [
      ["compact", "Compact"],
      ["normal", "Normal"],
      ["relaxed", "Relaxed"],
    ]),
  },
  uiScale: {
    section: "text",
    group: "Display",
    label: "Zoom",
    hint: `Everything together: text, icons and spacing. Also ${keyLabel("mod+=")} and ${keyLabel("mod+-")}, or ${keyLabel("mod+0")} for 100%.`,
    keywords: "interface size scale bigger smaller magnify",
    when: ({ native }) => native,
    ...number("uiScale", "%", 10),
  },
  motion: {
    section: "text",
    group: "Display",
    label: "Animations",
    hint: "System follows your computer's setting.",
    keywords: "reduce motion accessibility",
    ...choice("motion", [
      ["system", "System"],
      ["full", "On"],
      ["reduced", "Reduced"],
    ]),
  },
  toastSeconds: { section: "text", group: "Display", label: "Hide messages after", hint: "Errors stay until you close them.", keywords: "toast notification duration time seconds", ...number("toastSeconds", "s") },

  sidebar: { section: "layout", group: "Window", label: "History sidebar", hint: `Files, documents and comparisons from before. Also ${keyLabel("mod+B")}.`, keywords: "recent panel left", ...toggle("sidebar") },
  statusBar: { section: "layout", group: "Window", label: "Status bar", hint: "Facts about the document, at the bottom of the window.", keywords: "bottom bar", ...toggle("statusBar") },
  openAs: {
    section: "layout",
    group: "Window",
    label: "Start with",
    hint: "The view that JSONBro opens with.",
    keywords: "default view launch",
    ...choice("openAs", [
      ["format", "Format", Braces],
      ["visual", "Visual", Waypoints],
    ]),
  },
  repairsPanel: { section: "layout", group: "Panes", label: "List of repairs", hint: "Below the Format view, when a document had to be repaired.", keywords: "errors problems panel", ...toggle("repairsPanel") },
  changesDock: {
    section: "layout",
    group: "Panes",
    label: "List of changes",
    hint: "Where it is in the Diff view.",
    keywords: "compare diff panel dock",
    ...choice("changesDock", [
      ["middle", "In the middle"],
      ["right", "Right"],
      ["bottom", "Bottom"],
    ]),
  },
  splits: {
    section: "layout",
    group: "Panes",
    label: "Sizes of the panes",
    hint: "Drag the line between two panes. A double-click puts it back.",
    keywords: "split width height resize",
    value: (p) => p.splits,
    keys: ["splits"],
    standard: "as installed",
  },

  formatWhen: {
    section: "format",
    group: "Reading",
    label: "Format the input",
    hint: (p) =>
      ({
        typing: "Shortly after you stop typing.",
        paste: `When you paste, and when you press ${keyLabel("mod+enter")}.`,
        asked: `Only when you press ${keyLabel("mod+enter")}.`,
      })[p.formatWhen],
    keywords: "automatic live typing paste",
    ...choice("formatWhen", [
      ["typing", "While typing"],
      ["paste", "On paste"],
      ["asked", "When asked"],
    ]),
  },
  editLimitMb: { section: "format", group: "Reading", label: "Largest input to edit", hint: "Larger documents are shown but cannot be typed into, which keeps the window quick.", keywords: "size limit megabytes", ...number("editLimitMb", "MB") },
  indent: { section: "format", group: "Formatted text", label: "Indent", hint: "Spaces for each level. Also used for what you copy and save.", keywords: "spaces tab width indentation", ...number("indent", "spaces") },
  lineNumbers: { section: "format", group: "Formatted text", label: "Line numbers", keywords: "gutter", ...toggle("lineNumbers") },
  indentGuides: { section: "format", group: "Formatted text", label: "Indent guides", hint: "Thin lines that show the levels.", keywords: "vertical lines", ...toggle("indentGuides") },
  searchScope: {
    section: "format",
    group: "Search",
    label: "Look in",
    hint: "Where a search looks at first. You can change it for each one.",
    keywords: "find keys names values scope default",
    ...choice("searchScope", [
      ["all", "Names and values"],
      ["keys", "Names"],
      ["values", "Values"],
    ]),
  },

  picture: {
    section: "visual",
    label: "Show documents as",
    keywords: "tree graph picture",
    ...choice("picture", [
      ["tree", "Tree", ListTree],
      ["graph", "Graph", Waypoints],
    ]),
  },
  sideText: { section: "visual", label: "Text beside the picture", hint: "Selecting in one selects in the other.", keywords: "formatted input pane", ...toggle("sideText") },
  sideSource: { section: "visual", label: "Show the input there", hint: "Instead of the formatted text.", keywords: "source raw", when: ({ prefs }) => prefs.sideText, ...toggle("sideSource") },
  inspector: { section: "visual", label: "Selected value", hint: "A pane with the whole value, its path and its type.", keywords: "details inspector", ...toggle("inspector") },

  strict: { section: "compare", group: "Changes", label: "Strict", hint: "Leave out what is only in the modified document.", keywords: "ignore added extra", ...toggle("strict") },
  paintAll: { section: "compare", group: "Changes", label: "Color all changes", hint: "When off, only the selected change is colored in the documents.", keywords: "highlight paint", ...toggle("paintAll") },
  compareLimitMb: { section: "compare", group: "Limits", label: "Largest document to compare", keywords: "size limit megabytes", ...number("compareLimitMb", "MB") },
  alignBudget: {
    section: "compare",
    group: "Limits",
    label: "Work for matching arrays",
    hint: "Items of arrays are matched by what is in them. Beyond this many steps they are matched by position.",
    keywords: "align budget array order performance",
    ...number("alignBudget", "steps", 100_000),
  },

  keepHistory: { section: "history", label: "Keep a history", hint: "When off, nothing new is written down. What is there stays until you remove it.", keywords: "privacy recent save", ...toggle("keepHistory") },
  historyEntries: { section: "history", group: "Limits", label: "Entries of each kind", hint: "The oldest go first. Pinned ones stay.", when: keeps, ...number("historyEntries", "entries", 10) },
  historyEntryKb: { section: "history", group: "Limits", label: "Text kept of each document", hint: "Of a longer one only the start is kept.", keywords: "size kilobytes", when: keeps, ...number("historyEntryKb", "KB", 64) },
  historyTotalMb: { section: "history", group: "Limits", label: "Size of the whole history", keywords: "megabytes disk", when: keeps, ...number("historyTotalMb", "MB") },

  shortcuts: { section: "shortcuts", label: "Keyboard shortcuts", hint: "Every key JSONBro listens to.", keywords: "keys hotkeys bindings", custom: true },
  export: { section: "advanced", label: "Export settings", hint: "Save everything here as one file.", keywords: "backup save file", custom: true },
  import: { section: "advanced", label: "Import settings", hint: "Load a file exported from JSONBro. It replaces your current settings.", keywords: "backup restore file load", custom: true },
  resetAll: { section: "advanced", label: "Reset all settings", hint: "Go back to how JSONBro was installed.", keywords: "default factory restore", custom: true },
};

/** Whether a setting's value is not the default. */
export function isChanged(setting: Setting, prefs: Prefs) {
  return !!setting.value && JSON.stringify(setting.value(prefs)) !== JSON.stringify(setting.value(DEFAULTS));
}

/** The settings whose words all appear in what is known about them, the ones matching by
 * name first. */
export function searchSettings(query: string): [string, Setting][] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits: { entry: [string, Setting]; rank: number }[] = [];
  for (const entry of Object.entries(SETTINGS)) {
    const [, s] = entry;
    const label = s.label.toLowerCase();
    const hint = typeof s.hint === "string" ? s.hint : "";
    const all = [label, s.keywords, SECTIONS[s.section].title, s.group, hint].join(" ").toLowerCase();
    if (!words.every((word) => all.includes(word))) continue;
    hits.push({ entry, rank: label.startsWith(words[0]) ? 0 : words.every((word) => label.includes(word)) ? 1 : 2 });
  }
  return hits.sort((a, b) => a.rank - b.rank).map((hit) => hit.entry);
}
