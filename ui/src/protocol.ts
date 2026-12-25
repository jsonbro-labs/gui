/** What the server answers with. Its twin is `src/wire.rs`, which explains each part. */

export type Target = "document" | "original" | "modified";
export type Mode = "format" | "visual" | "diff";
export type View = "text" | "tree" | "original" | "modified";
export type Scope = "all" | "keys" | "values";
export type Filter = "all" | "added" | "removed" | "modified";
export type Decision = "pending" | "applied" | "rejected";
export type HistoryList = "files" | "documents" | "comparisons";
export type Kind = "object" | "array" | "string" | "number" | "boolean" | "null";
export type Severity = "info" | "warning" | "error";

export type CopyWhat =
  | "path"
  | "value"
  | "subtree"
  | "text"
  | "document"
  | "minified"
  | "changePath"
  | "changeValues"
  | "changes"
  | "original"
  | "modified";
export type SaveWhat = "formatted" | "minified" | "merged";

export type Go =
  | { to: "rows" | "row" | "line" | "toggle" | "depth"; by: number }
  | { to: "enter" | "leave" | "out" | "expandAll" | "deeper" | "shallower" };

export type Command =
  | { command: "boot" | "state" | "swap" | "graph" | "history" | "fullscreen" | "remember" }
  | { command: "settings"; settings: unknown }
  | { command: "mode"; mode: Mode }
  | { command: "open"; paths: string[]; target: Target }
  | { command: "clear"; id: number }
  | { command: "pick" | "paste" | "close" | "toDiff" | "source"; target: Target }
  | { command: "openText"; name: string; text: string; target: Target }
  | { command: "edit"; text: string; target: Target; remember: boolean }
  | { command: "lines"; lines: boolean }
  | { command: "sourceRows"; target: Target; columns: number; start: number; end: number; find: number | null }
  | { command: "sourceAt"; offset: number }
  | { command: "rows"; view: View; start: number; end: number }
  | ({ command: "go"; view: View } & Go)
  | { command: "node"; view: View }
  | { command: "repairs" | "changes"; start: number; end: number }
  | { command: "repair"; index: number | null }
  | { command: "search"; term: string; matchCase: boolean; regex: boolean; scope: Scope }
  | { command: "searchStep"; forward: boolean }
  | { command: "change"; position: number }
  | { command: "filter"; filter: Filter }
  | { command: "decide"; decision: Decision; position: number | null }
  | { command: "strict"; strict: boolean }
  | { command: "copy"; what: CopyWhat; view: View }
  | { command: "save"; what: SaveWhat }
  | { command: "historyOpen" | "historyPin"; list: HistoryList; id: string }
  | { command: "historyRemove"; list: HistoryList; ids: string[] }
  | { command: "historyRename"; list: HistoryList; id: string; title: string }
  | { command: "zoom"; scale: number };

export interface Crumb {
  label: string;
  line: number;
}
export interface ViewState {
  rev: number;
  moved: number;
  rows: number;
  lines: number;
  row: number;
  line: number;
  path: string;
  crumbs: Crumb[];
}
export interface SearchState {
  count: number;
  current: number;
  truncated: boolean;
}
export interface DocumentState {
  id: number;
  name: string;
  path: string | null;
  bytes: number;
  units: number;
  nodes: number;
  records: number | null;
  valid: boolean;
  repairs: number;
  problems: number;
  unlisted: string | null;
  repair: number | null;
  text: ViewState;
  tree: ViewState;
  source: [number, number];
  search: SearchState | null;
}
export interface SideState {
  id: number;
  name: string;
  path: string | null;
  bytes: number;
  units: number;
  repairs: number;
  view: ViewState;
  mark: [number, number] | null;
}
export interface DiffState {
  rev: number;
  original: SideState | null;
  modified: SideState | null;
  strict: boolean;
  filter: Filter;
  counts: [number, number, number, number];
  listed: number;
  selected: number;
  applied: number;
  rejected: number;
  unsaved: boolean;
}
export interface State {
  seq: number;
  mode: Mode;
  document: DocumentState | null;
  diff: DiffState;
  history: number;
}

export interface Reply {
  state?: State;
  data?: unknown;
  notice?: string;
  error?: string;
}

export interface Boot {
  version: string;
  platform: string;
  native: boolean;
  settings: unknown;
  /** Whether the engine runs in this page, with no program behind it. */
  page: boolean;
  settingsFile: string | null;
  historyFile: string | null;
  writable: boolean;
}

export interface TextRow {
  line: number;
  text: string;
  /** Kind (see `TOKEN_CLASSES`), start and end. */
  tokens: [number, number, number][];
  marks: [number, number, number][];
  /** 0 does not fold, 1 is open, 2 is closed. */
  fold: 0 | 1 | 2;
  count: number;
  cut: number;
  change: Filter | null;
}
export interface TreeRow {
  line: number;
  depth: number;
  kind: Kind;
  key: string | null;
  index: number | null;
  value: string | null;
  count: number;
  fold: 0 | 1 | 2;
  /** For the name and the value: 0 no match, 1 a match, 2 the current one. */
  hits: [number, number];
}
export interface RowsReply<Row> {
  rev: number;
  rows: Row[];
}
export interface GraphCard {
  line: number;
  depth: number;
  kind: Kind;
  title: string;
  rows: TreeRow[];
}
export interface GraphReply {
  cards: GraphCard[];
  nodes: number;
  truncated: boolean;
}
export interface NodeReply {
  path: string;
  kind: Kind;
  key: string | null;
  index: number | null;
  count: number;
  depth: number;
  units: number;
  text: string;
}
export interface RepairRow {
  at: [number, number];
  severity: Severity;
  message: string;
  offset: number;
  length: number;
}
export interface ChangeRow {
  kind: Filter;
  path: string[];
  old: string | null;
  new: string | null;
  decision: Decision;
}
export interface SourceReply {
  count: number;
  rows: { line: number | null; start: number; text: string }[];
  found: number | null;
}
export interface FileItem {
  path: string;
  name: string;
  folder: string;
  time: number;
}
export interface EntryItem {
  id: string;
  title: string | null;
  names: string[];
  preview: string;
  bytes: number;
  cut: boolean;
  time: number;
  pinned: boolean;
}
export interface HistoryReply {
  files: FileItem[];
  documents: EntryItem[];
  comparisons: EntryItem[];
  bytes: number;
  now: number;
}

/** The classes of the token kinds, in the order of the server's numbers. */
export const TOKEN_CLASSES = ["key", "string", "number", "boolean", "null", "brace", "brace", "sign", "sign"].map((name) => `t-${name}`);
