import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

/** The tallest a scrolled element may be. Browsers stop at 17 to 33 million pixels, which is
 * around a million rows. Beyond this a pixel of the scrollbar stands for several. */
const MAX_HEIGHT = 15_000_000;
const SPARE_ROWS = 10;

/** A list of any length that has only the rows on screen in the page. It takes the focus as
 * a whole, and says which row is the current one. */
export function VirtualList(props: {
  count: number;
  rowHeight: number;
  /** The row the keyboard is at. */
  current: number | null;
  /** The current row is brought on view whenever this changes. */
  moved?: number | string;
  render: (index: number) => ReactNode;
  /** Rows that are about to be rendered, `end` not included. */
  onRange?: (start: number, end: number) => void;
  /** Whatever makes the same rows others, so that they are asked for again. */
  version?: number | string;
  id: string;
  label: string;
  role?: "tree" | "listbox" | "table";
  /** The least width of a row in characters. Rows wider than the list scroll sideways. */
  columns?: number;
  onKeyDown?: (event: React.KeyboardEvent, page: number) => void;
  onFocus?: () => void;
  className?: string;
  focusable?: boolean;
}) {
  const { count, rowHeight, current, moved, onRange, version } = props;
  const viewport = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, []);

  const total = count * rowHeight;
  const tall = Math.min(total, MAX_HEIGHT);
  const scale = total > tall ? (total - height) / (tall - height) : 1;
  const shownTop = Math.min(top, Math.max(0, tall - height)) * scale;
  const page = Math.max(1, Math.floor(height / rowHeight));
  const start = Math.max(0, Math.floor(shownTop / rowHeight) - SPARE_ROWS);
  const end = height ? Math.min(count, start + page + 1 + 2 * SPARE_ROWS) : 0;
  const offset = shownTop / scale - (shownTop - start * rowHeight);

  useEffect(() => {
    if (end > start) onRange?.(start, end);
  }, [start, end, version, onRange]);

  const scrolled = useRef<typeof moved>(undefined);
  useLayoutEffect(() => {
    if (current === null || !height || scrolled.current === moved) return;
    scrolled.current = moved;
    const box = viewport.current!;
    const at = current * rowHeight;
    const above = at < shownTop + rowHeight;
    const below = at + 2 * rowHeight > shownTop + height;
    if (!above && !below) return;
    // A row nearby is only just brought on view, and one far away to the middle.
    const isNear = at > shownTop - height / 2 && at < shownTop + height * 1.5;
    const next = !isNear ? at - height / 2 : above ? at - rowHeight : at + 2 * rowHeight - height;
    box.scrollTop = Math.max(0, next) / scale;
    setTop(box.scrollTop);
  }, [moved, current, height, rowHeight, shownTop, scale]);

  const rows = [];
  for (let index = start; index < end; index++) rows.push(props.render(index));
  const { role = "tree", focusable = true } = props;
  return (
    <div
      ref={viewport}
      id={props.id}
      className={`vlist ${props.className ?? ""}`}
      role={role}
      aria-label={props.label}
      aria-activedescendant={focusable && current !== null && current >= start && current < end ? `${props.id}-${current}` : undefined}
      tabIndex={0}
      onFocus={props.onFocus}
      onScroll={(event) => setTop(event.currentTarget.scrollTop)}
      onKeyDown={(event) => props.onKeyDown?.(event, page)}
    >
      <div className="vlist-room" role="presentation" style={{ height: tall, minWidth: props.columns ? `${props.columns}ch` : undefined }}>
        <div className="vlist-rows" role="presentation" style={{ transform: `translateY(${offset}px)` }}>
          {rows}
        </div>
      </div>
    </div>
  );
}
