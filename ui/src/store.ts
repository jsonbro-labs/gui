/** The server's state, and what only the window knows. */
import { create } from "zustand";
import { call } from "./api";
import type { Boot, Command, DiffState, Filter, Go, Reply, Scope, State, Target, View } from "./protocol";

export interface Toast {
  id: number;
  text: string;
  error: boolean;
}
/** A question that has to be answered before something is lost. */
export interface Question {
  title: string;
  text: string;
  yes: string;
  danger?: boolean;
  onYes: () => void;
}

interface Store {
  boot: Boot | null;
  state: State | null;
  /** Commands the user waits for. */
  busy: number;
  toasts: Toast[];
  question: Question | null;
  settings: boolean;
  settingsSection: string;
  palette: boolean;
  /** The search bar of the Format and Visual views. */
  finding: boolean;
  term: string;
  matchCase: boolean;
  regex: boolean;
  scope: Scope;
  searchError: string | null;
  /** The pane that takes the whole view. */
  maximized: string | null;
  /** The rows pane that had the focus last, which copying is about. */
  active: View;
  /** Whether the text in the editor was changed since it was read. */
  dirty: boolean;
  /** The side of the comparison whose text is being edited. */
  editing: Target | null;
  /** What files that are held over the window would become. */
  dragging: Target | null;
  /** Goes up when the search field is to be focused. */
  focusFind: number;
}

export const useStore = create<Store>(() => ({
  boot: null,
  state: null,
  busy: 0,
  toasts: [],
  question: null,
  settings: false,
  settingsSection: "appearance",
  palette: false,
  finding: false,
  term: "",
  matchCase: false,
  regex: false,
  scope: "all",
  searchError: null,
  maximized: null,
  active: "text",
  dirty: false,
  editing: null,
  dragging: null,
  focusFind: 0,
}));

export const set = useStore.setState;
export const get = useStore.getState;

// ---- messages ----

let toastId = 0;
let toastTime = 4000;
export function keepToasts(seconds: number) {
  toastTime = seconds * 1000;
}

export function toast(text: string, error = false) {
  const id = ++toastId;
  // The same message again starts anew instead of piling up.
  set((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text), { id, text, error }].slice(-4) }));
  if (!error) setTimeout(() => dismiss(id), toastTime);
}
export function dismiss(id: number) {
  set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

// ---- commands ----

/** Use the state of an answer, unless a newer one overtook it. */
export function take(reply: Reply) {
  const { state } = reply;
  if (state && state.seq > (get().state?.seq ?? 0)) set({ state });
  if (reply.notice) toast(reply.notice);
}

/** Send a command and take over the state it is answered with. */
export async function send<Data = unknown>(command: Command, quiet = false): Promise<Data | undefined> {
  set((s) => ({ busy: s.busy + 1 }));
  const reply = await call(command);
  set((s) => ({ busy: s.busy - 1 }));
  take(reply);
  if (reply.error) {
    if (quiet) throw new Error(reply.error);
    toast(reply.error, true);
    return undefined;
  }
  return reply.data as Data;
}

/** Ask for something to show. Failures are the caller's to show. */
export async function read<Data>(command: Command): Promise<Data> {
  const reply = await call(command);
  take(reply);
  if (reply.error) throw new Error(reply.error);
  return reply.data as Data;
}

// Moving is sent one step after another, or a held key would arrive out of order. Steps
// that wait together become one.
let moving = false;
let waiting: { view: View; go: Go }[] = [];

export function go(view: View, go: Go) {
  const last = waiting.at(-1);
  if (last?.view === view && last.go.to === "rows" && go.to === "rows") last.go = { to: "rows", by: last.go.by + go.by };
  else waiting.push({ view, go: { ...go } });
  if (!moving) void move();
}
async function move() {
  moving = true;
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    await send({ command: "go", view: next.view, ...next.go });
  }
  moving = false;
}

export async function copy(what: Extract<Command, { command: "copy" }>["what"], view: View, said: string) {
  try {
    const data = await send<{ text: string }>({ command: "copy", what, view }, true);
    // Without a desktop around the page, it copies itself.
    if (data?.text !== undefined) await navigator.clipboard.writeText(data.text);
    toast(`Copied ${said}`);
  } catch (error) {
    toast(message(error), true);
  }
}

export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function save(what: Extract<Command, { command: "save" }>["what"]) {
  const data = await send<{ name: string; text: string }>({ command: "save", what });
  if (data) download(data.name, data.text);
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Do something that replaces the original document, after asking about changes that were
 * applied to it and not saved. */
export function replacing(target: Target | "both", then: () => void) {
  const { state } = get();
  if (target === "document" || target === "modified" || !state?.diff.unsaved) return then();
  set({
    question: {
      title: "Lose the applied changes?",
      text: "You applied changes to the original document and have not saved it.",
      yes: "Go on without saving",
      danger: true,
      onYes: then,
    },
  });
}

/** Files or text of the user, from a dialog, the clipboard or a drop. */
export function openText(name: string, text: string, target: Target) {
  replacing(target, () => void send({ command: "openText", name, text, target }));
}

export async function paste(target: Target) {
  if (get().boot?.native) return replacing(target, () => void send({ command: "paste", target }));
  try {
    const text = await navigator.clipboard.readText();
    if (!text.trim()) return toast("The clipboard has no text", true);
    openText("Clipboard", text, target);
  } catch {
    toast("The browser does not let this page read the clipboard. Paste into the editor instead", true);
  }
}

export function pick(target: Target) {
  // The system's dialog can open two files, which are then compared.
  const what = target === "document" && !get().state?.diff.unsaved ? "document" : target;
  replacing(what, () => {
    if (get().boot?.native) return void send({ command: "pick", target });
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = target === "document";
    input.onchange = () => void openFiles([...(input.files ?? [])], target);
    input.click();
  });
}

/** Files the browser hands over: one is opened, and two are compared. */
export async function openFiles(files: File[], target: Target) {
  if (files.length > 2) return toast(`${files.length} files are too many. Open one, or two to compare`, true);
  const texts = await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() })));
  replacing(texts.length === 2 ? "both" : target, async () => {
    const targets: Target[] = texts.length === 2 ? ["original", "modified"] : [target];
    for (const [at, { name, text }] of texts.entries()) await send({ command: "openText", name, text, target: targets[at] });
  });
}

// ---- search ----

let searching: ReturnType<typeof setTimeout> | undefined;

export function find(change: Partial<Pick<Store, "term" | "matchCase" | "regex" | "scope">>, wait = 150) {
  set(change);
  clearTimeout(searching);
  searching = setTimeout(() => void search(), wait);
}

async function search() {
  const { term, matchCase, regex, scope, state } = get();
  if (!state?.document) return;
  try {
    await send({ command: "search", term, matchCase, regex, scope }, true);
    set({ searchError: null });
  } catch (error) {
    set({ searchError: message(error) });
  }
}

export function openSearch() {
  if (get().state?.mode === "diff" || !get().state?.document) return;
  set((s) => ({ finding: true, focusFind: s.focusFind + 1 }));
  if (get().term) find({}, 0);
}
export function closeSearch() {
  clearTimeout(searching);
  set({ finding: false, searchError: null });
  void send({ command: "search", term: "", matchCase: false, regex: false, scope: "all" });
}
export function stepSearch(forward: boolean) {
  if (get().state?.document?.search) void send({ command: "searchStep", forward });
}

// ---- the editors ----

/** What the editor of each text does when asked to have it read, while there is one. */
export const editors = new Map<Target, { submit: () => void; focus: () => void }>();

/** Empty the Format and Visual views. The history keeps the document. */
export async function clear() {
  const { state, boot } = get();
  if (state?.document) {
    await send({ command: "remember" });
    await send({ command: "close", target: "document" });
    toast(boot && historyKept() ? "Cleared. The history still has it" : "Cleared");
  }
  set({ finding: false, term: "", dirty: false });
  editors.get("document")?.focus();
}
/** Whether the user wants a history. Set by the preferences, which know. */
let historyKept = () => true;
export const tellHistory = (kept: () => boolean) => void (historyKept = kept);

// ---- comparison ----

export const isReady = (state: State | null) => !!state?.diff.original && !!state.diff.modified;

let last: Promise<unknown> = Promise.resolve();
/** Do something about the selected change after what was asked before is done, because
 * deciding goes on to another one. */
export function withChange(then: (diff: DiffState) => Command) {
  last = last.then(async () => {
    const diff = get().state?.diff;
    if (diff?.listed) await send(then(diff));
  });
}
export function selectChange(by: number) {
  withChange((diff) => ({ command: "change", position: Math.min(diff.listed - 1, Math.max(0, diff.selected + by)) }));
}
export function filterChanges(filter: Filter) {
  void send({ command: "filter", filter });
}
/** A new comparison drops what was decided, and what was applied stays in the original. */
export function setStrict(strict: boolean) {
  void send({ command: "strict", strict });
}
