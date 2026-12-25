/** A document as a tree of names and values. */
import { memo, useCallback } from "react";
import { Braces, Brackets, ChevronDown, ChevronRight, Hash, type LucideIcon, Slash, ToggleLeft, Type } from "lucide-react";
import { VirtualList } from "../ds/VirtualList";
import { count } from "../format";
import { rowHeight, usePrefs } from "../prefs";
import type { Kind, RowsReply, TreeRow, ViewState } from "../protocol";
import { go, read, set } from "../store";
import { onRowsKey } from "./TextRows";
import { useRows } from "./rows";

export const KIND_ICONS: Record<Kind, LucideIcon> = {
  object: Braces,
  array: Brackets,
  string: Type,
  number: Hash,
  boolean: ToggleLeft,
  null: Slash,
};
const HITS = ["", "hit", "hit current"];

/** What a container says instead of a value. */
export function inside(row: Pick<TreeRow, "kind" | "count">) {
  return row.kind === "array" ? count(row.count, "item") : count(row.count, "property", "properties");
}
export function Name({ row }: { row: TreeRow }) {
  if (row.key !== null) return <span className={`name ${HITS[row.hits[0]]}`}>{row.key || '""'}</span>;
  if (row.index !== null) return <span className="name index">{row.index}</span>;
  return <span className="name index">$</span>;
}
export function Value({ row }: { row: TreeRow }) {
  if (row.value === null) return <span className="inside">{inside(row)}</span>;
  return <span className={`value t-${row.kind} ${HITS[row.hits[1]]}`}>{row.value}</span>;
}

export function TreeRows({ state }: { state: ViewState }) {
  const prefs = usePrefs();
  const { need, row } = useRows<TreeRow>(state.rev, useCallback((start, end) => read<RowsReply<TreeRow>>({ command: "rows", view: "tree", start, end }), []));
  return (
    <VirtualList
      id="rows-tree"
      label="Tree of the document"
      className="tree code"
      count={state.rows}
      rowHeight={rowHeight(prefs) + 4}
      current={state.row}
      moved={state.moved}
      version={state.rev}
      onRange={need}
      onFocus={() => set({ active: "tree" })}
      onKeyDown={(event, page) => onRowsKey(event, page, "tree", state.line, state.rows - 1)}
      render={(index) => <TreeLine key={index} id={`rows-tree-${index}`} row={row(index)} current={index === state.row} />}
    />
  );
}

const TreeLine = memo(function TreeLine({ id, row, current }: { id: string; row: TreeRow | undefined; current: boolean }) {
  if (!row) return <div id={id} className="node" role="treeitem" aria-busy aria-selected={current} />;
  const Icon = KIND_ICONS[row.kind];
  const toggle = () => row.fold > 0 && go("tree", { to: "toggle", by: row.line });
  return (
    <div
      id={id}
      className={`node${current ? " current" : ""}`}
      role="treeitem"
      aria-selected={current}
      aria-level={row.depth + 1}
      aria-expanded={row.fold ? row.fold === 1 : undefined}
      style={{ "--depth": row.depth } as React.CSSProperties}
      onClick={() => !current && go("tree", { to: "line", by: row.line })}
      onDoubleClick={toggle}
    >
      <span className="fold" aria-hidden onClick={(event) => (event.stopPropagation(), toggle())}>
        {row.fold > 0 && (row.fold === 2 ? <ChevronRight size={14} /> : <ChevronDown size={14} />)}
      </span>
      <Icon size={13} aria-hidden className={`kind t-${row.kind}`} />
      <Name row={row} />
      <Value row={row} />
    </div>
  );
});
