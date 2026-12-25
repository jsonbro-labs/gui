/** A document as formatted lines that fold. */
import { memo, useCallback, useRef } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { rowHeight, usePrefs } from "../prefs";
import { type RowsReply, type TextRow, TOKEN_CLASSES, type View, type ViewState } from "../protocol";
import { VirtualList } from "../ds/VirtualList";
import { count, number } from "../format";
import { copy, go, read, set } from "../store";
import { useRows } from "./rows";

/** The keys that both kinds of rows share. */
export function onRowsKey(event: React.KeyboardEvent, page: number, view: View, row: number, last: number) {
  if (event.metaKey || event.ctrlKey || event.altKey) {
    const isCopy = event.key.toLowerCase() === "c" && !event.altKey && !event.shiftKey;
    // Selected text is copied by the browser.
    if (!isCopy || !getSelection()?.isCollapsed) return;
    event.preventDefault();
    return void copy("subtree", view, "the name and the value");
  }
  const to = {
    ArrowUp: { to: "rows", by: -1 },
    ArrowDown: { to: "rows", by: 1 },
    PageUp: { to: "rows", by: 1 - page },
    PageDown: { to: "rows", by: page - 1 },
    Home: { to: "row", by: 0 },
    End: { to: "row", by: last },
    ArrowRight: { to: "enter" },
    ArrowLeft: { to: "leave" },
  }[event.key] as Parameters<typeof go>[1] | undefined;
  if (to) go(view, to);
  else if (event.key === "Enter" || event.key === " ") go(view, { to: "toggle", by: row });
  else return;
  event.preventDefault();
}

export function TextRows(props: { view: View; state: ViewState; label: string; mark?: [number, number] | null; paint?: boolean }) {
  const { view, state, mark } = props;
  const prefs = usePrefs();
  const { need, row } = useRows<TextRow>(state.rev, useCallback((start, end) => read<RowsReply<TextRow>>({ command: "rows", view, start, end }), [view]));
  const widest = useRef({ rev: 0, columns: 0 });
  if (widest.current.rev !== state.rev) widest.current = { rev: state.rev, columns: 0 };
  const digits = prefs.lineNumbers ? String(state.lines).length : 0;
  const id = `rows-${view}`;
  return (
    <VirtualList
      id={id}
      label={props.label}
      className="code"
      count={state.rows}
      rowHeight={rowHeight(prefs)}
      current={state.row}
      moved={state.moved}
      version={state.rev}
      columns={widest.current.columns + digits + 5}
      onRange={need}
      onFocus={() => set({ active: view })}
      onKeyDown={(event, page) => onRowsKey(event, page, view, state.line, state.rows - 1)}
      render={(index) => {
        const data = row(index);
        // Rows of a wide document keep the list as wide as the widest one seen.
        if (data) widest.current.columns = Math.max(widest.current.columns, data.text.length + (data.fold === 2 ? 20 : 0));
        return (
          <TextLine
            key={index}
            id={`${id}-${index}`}
            view={view}
            row={data}
            digits={digits}
            current={index === state.row}
            mark={!!data && !!mark && data.line >= mark[0] && data.line < mark[1]}
            paint={props.paint}
            guide={prefs.indentGuides ? prefs.indent : 0}
          />
        );
      }}
    />
  );
}

const TextLine = memo(function TextLine(props: {
  id: string;
  view: View;
  row: TextRow | undefined;
  digits: number;
  current: boolean;
  mark: boolean;
  paint?: boolean;
  guide: number;
}) {
  const { row, view, current } = props;
  if (!row) return <div id={props.id} className="line" role="treeitem" aria-busy aria-selected={current} />;
  const change = row.change && (props.mark || props.paint) ? ` change ${row.change}` : "";
  const indent = row.text.length - row.text.trimStart().length;
  const closed = row.fold === 2;
  return (
    <div
      id={props.id}
      className={`line${current ? " current" : ""}${change}${props.mark ? " mark" : ""}`}
      role="treeitem"
      aria-selected={current}
      aria-expanded={row.fold ? !closed : undefined}
      aria-level={props.guide ? indent / props.guide + 1 : undefined}
      onClick={() => getSelection()?.isCollapsed && !current && go(view, { to: "line", by: row.line })}
      onDoubleClick={() => row.fold > 0 && go(view, { to: "toggle", by: row.line })}
    >
      <span className="gutter" aria-hidden>
        {props.digits > 0 && (
          <span className="line-number" style={{ width: `${props.digits}ch` }}>
            {row.line + 1}
          </span>
        )}
        <span className={`fold${closed ? " closed" : ""}`} onClick={(event) => (event.stopPropagation(), row.fold > 0 && go(view, { to: "toggle", by: row.line }))}>
          {row.fold > 0 && (closed ? <ChevronRight size={13} /> : <ChevronDown size={13} />)}
        </span>
      </span>
      {/* On its own, because a space between two flex items is dropped. */}
      <span className="text">
        {indent > 0 && (
          <span className={props.guide ? "guides" : undefined} style={{ "--indent": `${props.guide}ch` } as React.CSSProperties}>
            {row.text.slice(0, indent)}
          </span>
        )}
        <Tokens row={row} from={indent} />
        {closed && (
          <span className="folded" onClick={() => go(view, { to: "toggle", by: row.line })}>
            {count(row.count, "item")} {row.text.trimEnd().endsWith("[") ? "]" : "}"}
          </span>
        )}
        {row.cut > 0 && <span className="folded">… {number(row.cut)} more characters</span>}
      </span>
    </div>
  );
});

/** The text of a line in its colors, with what a search found lit. */
function Tokens({ row: { text, tokens, marks }, from }: { row: TextRow; from: number }) {
  const parts: React.ReactNode[] = [];
  let at = from;
  const add = (end: number, kind?: string) => {
    // A match can start and end anywhere, also inside of a name.
    for (const [start, stop, current] of marks) {
      if (stop <= at || start >= end) continue;
      if (start > at) parts.push(piece(at, start, kind));
      parts.push(
        <mark key={`m${start}-${at}`} className={current ? "hit current" : "hit"}>
          {piece(Math.max(at, start), Math.min(end, stop), kind)}
        </mark>,
      );
      at = Math.min(end, stop);
    }
    if (at < end) parts.push(piece(at, end, kind));
    at = Math.max(at, end);
  };
  const piece = (start: number, end: number, kind?: string) =>
    kind ? (
      <span key={start} className={kind}>
        {text.slice(start, end)}
      </span>
    ) : (
      text.slice(start, end)
    );
  for (const [kind, start, end] of tokens) {
    if (start > at) add(start);
    add(end, TOKEN_CLASSES[kind]);
  }
  add(text.length);
  return <>{parts}</>;
}
