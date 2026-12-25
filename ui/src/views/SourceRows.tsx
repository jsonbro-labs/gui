/** The text a document was read from, when it is too large to edit: wrapped by the server to
 * the columns there are. */
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { VirtualList } from "../ds/VirtualList";
import { rowHeight, usePrefs } from "../prefs";
import type { RowsReply, SourceReply, Target } from "../protocol";
import { read } from "../store";
import type { Marked } from "./CodeEditor";
import { useRows } from "./rows";

type Row = SourceReply["rows"][number];

export function SourceRows(props: { target: Target; id: number; units: number; label: string; marks: Marked[]; reveal?: number; revealed?: number; onCaret?: (offset: number) => void }) {
  const { target, id, reveal, revealed } = props;
  const prefs = usePrefs();
  const box = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const [columns, setColumns] = useState(0);
  const [count, setCount] = useState(0);
  const [at, setAt] = useState<{ row: number; moved: number } | null>(null);
  const digits = prefs.lineNumbers ? 7 : 0;

  // How many characters fit. The ruler changes its width with the font.
  useLayoutEffect(() => {
    const widths = new Map<Element, number>();
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) widths.set(entry.target, entry.contentRect.width);
      const [room, hundred] = [widths.get(box.current!) ?? 0, widths.get(ruler.current!) ?? 0];
      if (room && hundred) setColumns(Math.max(10, Math.floor((room - 28) / (hundred / 100)) - digits));
    });
    observer.observe(box.current!);
    observer.observe(ruler.current!);
    return () => observer.disconnect();
  }, [digits]);

  const version = id * 4096 + columns;
  const { need, row } = useRows<Row>(
    version,
    useCallback(
      async (start, end): Promise<RowsReply<Row>> => {
        const reply = await read<SourceReply>({ command: "sourceRows", target, columns, start, end, find: null });
        setCount(reply.count);
        return { rev: version, rows: reply.rows };
      },
      [target, columns, version],
    ),
  );
  useEffect(() => {
    if (!columns) return;
    let isLate = false;
    read<SourceReply>({ command: "sourceRows", target, columns, start: 0, end: 0, find: reveal ?? 0 }).then(
      (reply) => {
        if (isLate) return;
        setCount(reply.count);
        setAt({ row: reply.found ?? 0, moved: revealed ?? 0 });
      },
      () => {},
    );
    return () => void (isLate = true);
  }, [target, id, columns, reveal, revealed]);

  return (
    <div ref={box} className="source-rows">
      <span ref={ruler} className="ruler" aria-hidden>
        {"0".repeat(100)}
      </span>
      {columns > 0 && (
        <VirtualList
          id={`source-${target}`}
          label={props.label}
          role="listbox"
          className="code"
          focusable={false}
          count={count}
          rowHeight={rowHeight(prefs)}
          current={at?.row ?? null}
          moved={at ? `${at.moved}-${columns}` : undefined}
          version={version}
          onRange={need}
          render={(index) => <SourceLine key={index} row={row(index)} digits={digits} marks={props.marks} onCaret={props.onCaret} />}
        />
      )}
    </div>
  );
}

const SourceLine = memo(function SourceLine({ row, digits, marks, onCaret }: { row: Row | undefined; digits: number; marks: Marked[]; onCaret?: (offset: number) => void }) {
  if (!row) return <div className="line" role="option" aria-selected={false} aria-busy />;
  const end = row.start + row.text.length;
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const mark of marks) {
    const start = Math.max(at, mark.start - row.start);
    const stop = Math.min(row.text.length, mark.end - row.start);
    if (mark.start >= end || stop <= start) continue;
    parts.push(row.text.slice(at, start));
    parts.push(
      <span key={start} className={`m-${mark.kind}`} title={mark.text}>
        {row.text.slice(start, stop)}
      </span>,
    );
    at = stop;
  }
  parts.push(row.text.slice(at));
  return (
    <div
      className="line"
      role="option"
      aria-selected={false}
      onClick={(event) => getSelection()?.isCollapsed && onCaret?.(row.start + columnAt(event))}
    >
      {digits > 0 && (
        <span className="gutter" aria-hidden>
          <span className="line-number" style={{ width: `${digits}ch` }}>
            {row.line ?? ""}
          </span>
        </span>
      )}
      <span className="text">{parts}</span>
    </div>
  );
});

/** How many characters into the row's text a click was. */
function columnAt(event: React.MouseEvent) {
  const text = event.currentTarget.querySelector(".text")!;
  const caret = getSelection();
  if (!caret?.focusNode || !text.contains(caret.focusNode)) return 0;
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(caret.focusNode, caret.focusOffset);
  return range.toString().length;
}
