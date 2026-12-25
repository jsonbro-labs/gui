/** Everything the user can do, once: the shortcuts, the command palette, the menu bar of
 * macOS and the list of shortcuts all come from this table. */
import {
  ArrowDownToLine,
  ArrowLeftRight,
  Braces,
  Check,
  CheckCheck,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardPaste,
  Copy,
  FileDown,
  FilePlus2,
  FolderOpen,
  GitCompareArrows,
  History,
  Keyboard,
  ListTree,
  type LucideIcon,
  Maximize,
  Moon,
  Play,
  Route,
  Search,
  Settings,
  Sun,
  Undo2,
  Waypoints,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { isChord } from "./keys";
import { nextScale, setPrefs, usePrefs } from "./prefs";
import type { Decision, View } from "./protocol";
import { clear, copy, editors, get, go, isReady, openSearch, paste, pick, save, selectChange, send, set, stepSearch, toast, withChange } from "./store";

export interface Action {
  name: string;
  group: "File" | "View" | "Document" | "Search" | "Compare" | "Window";
  Icon?: LucideIcon;
  /** The first one is shown. */
  keys?: string[];
  /** Whether it can be done now. */
  when?: () => boolean;
  run: () => void;
}

const isNative = () => !!get().boot?.native;
const mode = () => get().state?.mode;
const hasDocument = () => !!get().state?.document;
const inDocument = () => hasDocument() && mode() !== "diff";
const inDiff = () => mode() === "diff";
const hasChanges = () => inDiff() && !!get().state?.diff.listed;

/** The rows that copying is about. */
export function activeView(): View {
  const { active, state } = get();
  if (state?.mode === "diff") return active === "modified" && state.diff.modified ? "modified" : state.diff.original ? "original" : "modified";
  if (state?.mode === "visual") return active === "text" && usePrefs.getState().sideText ? "text" : "tree";
  return "text";
}
const hasView = () => {
  const state = get().state;
  return state?.mode === "diff" ? !!(state.diff.original || state.diff.modified) : !!state?.document;
};

export function decide(decision: Decision, all = false) {
  const diff = get().state?.diff;
  if (!diff?.listed) return;
  withChange(({ selected }) => ({ command: "decide", decision, position: all ? null : selected }));
  if (all) {
    const said = { applied: "Applied", rejected: "Rejected", pending: "Undecided again:" }[decision];
    toast(`${said} ${diff.filter === "all" ? "all" : `all ${diff.filter}`} changes`);
  }
}

export function zoom(scale: number) {
  setPrefs({ uiScale: scale });
}

export function showSettings(section?: string) {
  set((s) => ({ settings: true, settingsSection: section ?? s.settingsSection }));
}

function setMode(next: "format" | "visual" | "diff") {
  if (next !== mode()) set({ maximized: null });
  if (next === "diff") set({ finding: false });
  void send({ command: "mode", mode: next });
}

export const ACTIONS = {
  new: { name: "New document", group: "File", Icon: FilePlus2, keys: ["mod+N"], run: () => void (setMode("format"), clear()) },
  open: { name: "Open files…", group: "File", Icon: FolderOpen, keys: ["mod+O"], run: () => pick("document") },
  paste: { name: "Open what is on the clipboard", group: "File", Icon: ClipboardPaste, keys: ["mod+shift+V"], run: () => void paste("document") },
  save: {
    name: "Save as…",
    group: "File",
    Icon: FileDown,
    keys: ["mod+S"],
    when: () => (inDiff() ? !!get().state?.diff.original : hasDocument()),
    run: () => void save(inDiff() ? "merged" : "formatted"),
  },
  saveMinified: { name: "Save minified as…", group: "File", Icon: FileDown, when: inDocument, run: () => void save("minified") },

  format: { name: "Go to Format", group: "View", Icon: Braces, keys: ["mod+1"], run: () => setMode("format") },
  visual: { name: "Go to Visual", group: "View", Icon: Waypoints, keys: ["mod+2"], run: () => setMode("visual") },
  diff: { name: "Go to Diff", group: "View", Icon: GitCompareArrows, keys: ["mod+3"], run: () => setMode("diff") },
  picture: {
    name: "Switch between tree and graph",
    group: "View",
    Icon: ListTree,
    keys: ["mod+G"],
    when: () => mode() === "visual",
    run: () => setPrefs((p) => ({ picture: p.picture === "tree" ? "graph" : "tree" })),
  },

  submit: {
    name: "Read the edited text",
    group: "Document",
    Icon: Play,
    keys: ["mod+enter"],
    run: () => editors.get(get().editing ?? "document")?.submit(),
  },
  expandAll: { name: "Expand everything", group: "Document", Icon: ChevronsUpDown, keys: ["mod+alt+E"], when: hasView, run: () => go(activeView(), { to: "expandAll" }) },
  collapseAll: { name: "Collapse everything", group: "Document", Icon: ChevronsDownUp, keys: ["mod+alt+W"], when: hasView, run: () => go(activeView(), { to: "depth", by: 1 }) },
  deeper: { name: "Expand one more level", group: "Document", Icon: ChevronsUpDown, when: hasView, run: () => go(activeView(), { to: "deeper" }) },
  shallower: { name: "Collapse one level", group: "Document", Icon: ChevronsDownUp, when: hasView, run: () => go(activeView(), { to: "shallower" }) },
  copyPath: { name: "Copy the path", group: "Document", Icon: Route, keys: ["mod+shift+C"], when: hasView, run: () => void copy("path", activeView(), "the path") },
  copyValue: { name: "Copy the value", group: "Document", Icon: Copy, keys: ["mod+alt+C"], when: hasView, run: () => void copy("value", activeView(), "the value") },
  copySubtree: { name: "Copy the name and the value", group: "Document", Icon: Copy, when: hasView, run: () => void copy("subtree", activeView(), "the name and the value") },
  copyDocument: { name: "Copy the formatted document", group: "Document", Icon: Copy, when: inDocument, run: () => void copy("document", "text", "the document") },
  copyMinified: { name: "Copy the minified document", group: "Document", Icon: Copy, when: inDocument, run: () => void copy("minified", "text", "the minified document") },

  find: { name: "Find…", group: "Search", Icon: Search, keys: ["mod+F"], when: inDocument, run: openSearch },
  findNext: { name: "Next match", group: "Search", keys: ["F3"], when: inDocument, run: () => stepSearch(true) },
  findPrevious: { name: "Previous match", group: "Search", keys: ["shift+F3"], when: inDocument, run: () => stepSearch(false) },

  compareOriginal: { name: "Compare this document, as the original", group: "Compare", Icon: GitCompareArrows, when: inDocument, run: () => toDiff("original") },
  compareModified: { name: "Compare this document, as the modified one", group: "Compare", Icon: GitCompareArrows, when: inDocument, run: () => toDiff("modified") },
  swap: { name: "Swap the two documents", group: "Compare", Icon: ArrowLeftRight, when: () => inDiff() && isReady(get().state), run: swap },
  nextChange: { name: "Next change", group: "Compare", Icon: ArrowDownToLine, keys: ["alt+down"], when: hasChanges, run: () => selectChange(1) },
  previousChange: { name: "Previous change", group: "Compare", keys: ["alt+up"], when: hasChanges, run: () => selectChange(-1) },
  apply: { name: "Apply the change", group: "Compare", Icon: Check, keys: ["alt+A"], when: hasChanges, run: () => decide("applied") },
  reject: { name: "Reject the change", group: "Compare", Icon: X, keys: ["alt+R"], when: hasChanges, run: () => decide("rejected") },
  undo: { name: "Undo the decision", group: "Compare", Icon: Undo2, keys: ["alt+U"], when: hasChanges, run: () => decide("pending") },
  applyAll: { name: "Apply all listed changes", group: "Compare", Icon: CheckCheck, when: hasChanges, run: () => decide("applied", true) },
  rejectAll: { name: "Reject all listed changes", group: "Compare", Icon: X, when: hasChanges, run: () => decide("rejected", true) },
  undoAll: { name: "Undo all listed decisions", group: "Compare", Icon: Undo2, when: hasChanges, run: () => decide("pending", true) },
  copyChanges: { name: "Copy the list of changes", group: "Compare", Icon: Copy, when: hasChanges, run: () => void copy("changes", "original", "the list of changes") },

  palette: { name: "Commands…", group: "Window", Icon: Search, keys: ["mod+K"], run: () => set((s) => ({ palette: !s.palette })) },
  sidebar: { name: "Show or hide the history", group: "Window", Icon: History, keys: ["mod+B"], run: () => setPrefs((p) => ({ sidebar: !p.sidebar })) },
  settings: { name: "Settings…", group: "Window", Icon: Settings, keys: ["mod+,"], run: () => showSettings() },
  shortcuts: { name: "Keyboard shortcuts", group: "Window", Icon: Keyboard, keys: ["F1"], run: () => showSettings("shortcuts") },
  light: { name: "Light colors", group: "Window", Icon: Sun, run: () => setPrefs({ mode: "light" }) },
  dark: { name: "Dark colors", group: "Window", Icon: Moon, run: () => setPrefs({ mode: "dark" }) },
  zoomIn: { name: "Zoom in", group: "Window", Icon: ZoomIn, keys: ["mod+="], when: isNative, run: () => zoom(nextScale(usePrefs.getState().uiScale, 1)) },
  zoomOut: { name: "Zoom out", group: "Window", Icon: ZoomOut, keys: ["mod+-"], when: isNative, run: () => zoom(nextScale(usePrefs.getState().uiScale, -1)) },
  zoomReset: { name: "Zoom to 100%", group: "Window", keys: ["mod+0"], when: isNative, run: () => zoom(100) },
  fullscreen: { name: "Full screen", group: "Window", Icon: Maximize, keys: ["F11"], when: isNative, run: () => void send({ command: "fullscreen" }) },
} satisfies Record<string, Action>;

export type ActionId = keyof typeof ACTIONS;
export const ALL = Object.entries(ACTIONS) as [ActionId, Action][];

function toDiff(target: "original" | "modified") {
  void send({ command: "toDiff", target });
}
function swap() {
  if (!get().state?.diff.applied) return void send({ command: "swap" });
  set({
    question: {
      title: "Swap and drop the applied changes?",
      text: "The documents change places as they were read, without the changes you applied.",
      yes: "Swap",
      danger: true,
      onYes: () => void send({ command: "swap" }),
    },
  });
}

const allowed = (id: string) => {
  const action = (ACTIONS as Record<string, Action>)[id];
  return !!action && (!action.when || action.when());
};

/** Do an action by name, if it can be done now. */
export function run(id: string): boolean {
  if (!allowed(id)) return false;
  (ACTIONS as Record<string, Action>)[id].run();
  return true;
}

/** What goes on behind a dialog too. */
const ALWAYS: ActionId[] = ["zoomIn", "zoomOut", "zoomReset", "fullscreen"];
let last = { id: "", by: "", at: 0 };

/** Do an action for a key or the menu bar. One key press can come as both. */
export function trigger(id: string, by: "key" | "menu") {
  const now = performance.now();
  if (last.id === id && last.by !== by && now - last.at < 250) return;
  last = { id, by, at: now };
  const { settings, question, palette } = get();
  if (settings && id === "settings") return void dispatchEvent(new Event("close-settings"));
  if (palette && id === "palette") return set({ palette: false });
  if ((settings || question || palette) && !ALWAYS.includes(id as ActionId)) return;
  run(id);
}

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export function onShortcut(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return;
  for (const [id, action] of ALL as [ActionId, Action][]) {
    const chord = action.keys?.find((chord) => isChord(event, chord));
    if (!chord) continue;
    // Option with a letter types a character on macOS.
    if (chord.startsWith("alt+") && isTyping(event.target)) return;
    // The browser has a zoom and a full screen of its own.
    if (ALWAYS.includes(id) && !allowed(id)) return;
    event.preventDefault();
    trigger(id, "key");
    return;
  }
}
