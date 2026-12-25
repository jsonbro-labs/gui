/** A document as cards for its open containers, linked to those inside them. */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Minus, Plus, Scan } from "lucide-react";
import { IconButton } from "../ds/Button";
import { count } from "../format";
import { usePrefs } from "../prefs";
import type { GraphReply, TreeRow, ViewState } from "../protocol";
import { go, message, read, set, toast } from "../store";
import { areaOf, HEAD, labelOf, type Layout, lineBeside, MAX_ROWS, place, type Placed, ROW } from "./layout";
import { inside, KIND_ICONS, Name, Value } from "./TreeRows";

const FONT = 12;
const [LEAST, MOST] = [0.15, 2.5];
const clampZoom = (zoom: number) => Math.min(MOST, Math.max(LEAST, zoom));

/** Measures text in the code font. A canvas does that without laying out the page. */
function useMeasure() {
  const font = usePrefs((p) => p.codeFont);
  return useMemo(() => {
    const context = document.createElement("canvas").getContext("2d")!;
    context.font = `${FONT}px ${getComputedStyle(document.documentElement).getPropertyValue("--font-mono").replace(/var\([^)]*\)/, "monospace")}`;
    // The font of a theme can still be loading, so a little more than it says.
    const width = (text: string) => context.measureText(text).width * 1.02;
    return {
      row: (row: TreeRow) => width(labelOf(row)) + width(row.value ?? inside(row)) + 66,
      title: (text: string) => width(text) * 1.08 + 64,
    };
    // Another font measures anew.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [font]);
}

export function Graph({ state, id }: { state: ViewState; id: number }) {
  const [graph, setGraph] = useState<GraphReply | null>(null);
  const [firsts, setFirsts] = useState(new Map<number, number>());
  const measure = useMeasure();
  const viewport = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  /** Where the picture is. Moving it renders nothing, it only sets the transform. */
  const view = useRef({ x: 24, y: 24, zoom: 1 });
  const [zoom, setZoom] = useState(1);
  const room = useRef({ width: 0, height: 0 });

  useEffect(() => {
    let isLate = false;
    read<GraphReply>({ command: "graph" }).then(
      (reply) => !isLate && setGraph(reply),
      (error) => toast(message(error), true),
    );
    return () => void (isLate = true);
  }, [state.rev]);
  // What was scrolled to belongs to one document.
  const [shown, setShown] = useState(id);
  if (shown !== id) {
    setShown(id);
    setFirsts(new Map());
  }

  // The keyboard and a search can go to a row that was scrolled away.
  const [seen, setSeen] = useState(state.moved);
  if (seen !== state.moved) {
    setSeen(state.moved);
    const card = graph?.cards.find((card) => firsts.has(card.line) && card.rows.some((row) => row.line === state.line));
    const row = card ? card.rows.findIndex((row) => row.line === state.line) - firsts.get(card.line)! : 0;
    if (card && (row < 0 || row >= MAX_ROWS)) setFirsts((before) => new Map([...before].filter(([line]) => line !== card.line)));
  }

  // The selected row decides which rows of its card are on view, unless they were chosen.
  const layout = useMemo(
    () => graph && place(graph.cards, state.line, firsts, measure.row, measure.title),
    [graph, state.line, firsts, measure],
  );

  const draw = useCallback((glide = false) => {
    const { x, y, zoom } = view.current;
    const { style } = layer.current!;
    layer.current!.classList.toggle("glide", glide);
    style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    viewport.current!.style.setProperty("--dots", `${24 * zoom}px`);
    viewport.current!.style.backgroundPosition = `${x}px ${y}px`;
    setZoom(zoom);
  }, []);
  const zoomTo = useCallback(
    (next: number, x = room.current.width / 2, y = room.current.height / 2, glide = false) => {
      const now = view.current;
      const to = clampZoom(next);
      // What is under the pointer stays there.
      view.current = { zoom: to, x: x - ((x - now.x) * to) / now.zoom, y: y - ((y - now.y) * to) / now.zoom };
      draw(glide);
    },
    [draw],
  );
  const fit = useCallback(
    (layout: Layout) => {
      const { width, height } = room.current;
      const zoom = clampZoom(Math.min(1, (width - 48) / layout.width, (height - 48) / layout.height));
      view.current = { zoom, x: Math.max(24, (width - layout.width * zoom) / 2), y: Math.max(24, (height - layout.height * zoom) / 2) };
      draw(true);
    },
    [draw],
  );

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => (room.current = { width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(viewport.current!);
    room.current = { width: viewport.current!.clientWidth, height: viewport.current!.clientHeight };
    draw();
    return () => observer.disconnect();
  }, [draw]);

  // Bring the selected row on view when it moved there, and not when the user did.
  const followed = useRef<number | null>(null);
  useEffect(() => {
    if (!layout || followed.current === state.moved) return;
    const isFirst = followed.current === null;
    followed.current = state.moved;
    // A small graph is shown whole at first.
    const whole = Math.min((room.current.width - 48) / layout.width, (room.current.height - 48) / layout.height);
    if (isFirst && whole >= 0.6) return fit(layout);
    const area = areaOf(layout, state.line);
    if (!area) return;
    const { width, height } = room.current;
    const now = view.current;
    if (isFirst) {
      // In the middle, but the start of the graph stays at the edge.
      now.x = Math.min(32, width / 2 - (area.x + area.width / 2) * now.zoom);
      now.y = height / 2 - (area.y + area.height / 2) * now.zoom;
      return draw();
    }
    const [left, top] = [area.x * now.zoom + now.x, area.y * now.zoom + now.y];
    const [w, h] = [area.width * now.zoom, area.height * now.zoom];
    const pad = 32;
    if (left < pad) now.x += pad - left;
    else if (left + w > width - pad) now.x -= Math.min(left - pad, left + w - width + pad);
    if (top < pad) now.y += pad - top;
    else if (top + h > height - pad) now.y -= top + h - height + pad;
    draw(true);
  }, [layout, state.moved, state.line, draw, fit]);

  // React listens to the wheel without being able to stop the page from scrolling. Safari
  // and the app on macOS tell of a pinch with events of their own.
  useEffect(() => {
    const box = viewport.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const at = box.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) {
        return zoomTo(view.current.zoom * Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.004)), event.clientX - at.left, event.clientY - at.top);
      }
      const step = event.deltaMode ? 30 : 1;
      const [dx, dy] = event.shiftKey && !event.deltaX ? [event.deltaY, 0] : [event.deltaX, event.deltaY];
      view.current.x -= dx * step;
      view.current.y -= dy * step;
      draw();
    };
    let before = 1;
    const onPinch = (event: Event) => {
      event.preventDefault();
      const { scale, clientX, clientY } = event as Event & { scale: number; clientX: number; clientY: number };
      if (event.type === "gesturestart") before = view.current.zoom;
      const at = box.getBoundingClientRect();
      zoomTo(before * scale, clientX - at.left, clientY - at.top);
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    box.addEventListener("gesturestart", onPinch);
    box.addEventListener("gesturechange", onPinch);
    return () => {
      box.removeEventListener("wheel", onWheel);
      box.removeEventListener("gesturestart", onPinch);
      box.removeEventListener("gesturechange", onPinch);
    };
  }, [draw, zoomTo]);

  const drag = useRef<{ x: number; y: number } | null>(null);
  const endDrag = () => {
    drag.current = null;
    delete viewport.current!.dataset.dragging;
  };
  const scrollCard = useCallback((line: number, first: number) => setFirsts((before) => new Map(before).set(line, first)), []);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || !layout) return;
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[event.key];
    if (by) {
      const line = lineBeside(layout, state.line, by);
      if (line !== undefined) go("tree", { to: "line", by: line });
    } else if (event.key === "ArrowRight") go("tree", { to: "enter" });
    // The container stays open, unlike in the tree, or its card would go away.
    else if (event.key === "ArrowLeft") go("tree", { to: "out" });
    else if (event.key === "Enter" || event.key === " ") go("tree", { to: "toggle", by: state.line });
    else if (event.key === "Home") go("tree", { to: "line", by: 0 });
    else if (event.key === "+" || event.key === "=") zoomTo(view.current.zoom * 1.2, undefined, undefined, true);
    else if (event.key === "-") zoomTo(view.current.zoom / 1.2, undefined, undefined, true);
    else if (event.key === "0") fit(layout);
    else return;
    event.preventDefault();
  };
  const atCard = layout?.places.get(state.line)?.[0] ?? layout?.cardOf.get(state.line);
  return (
    <div className="graph">
      <div
        ref={viewport}
        className="graph-view"
        role="tree"
        aria-label="Graph of the document"
        aria-activedescendant={`graph-${state.line}`}
        tabIndex={0}
        onFocus={() => set({ active: "tree" })}
        onKeyDown={onKeyDown}
        // Focusing scrolls to what has it, and here only the transform may move things.
        onScroll={(event) => void (event.currentTarget.scrollTop = event.currentTarget.scrollLeft = 0)}
        onPointerDown={(event) => {
          if (event.button !== 0 || (event.target as Element).closest(".card")) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY };
          event.currentTarget.dataset.dragging = "";
        }}
        onPointerMove={(event) => {
          const from = drag.current;
          if (!from) return;
          view.current.x += event.clientX - from.x;
          view.current.y += event.clientY - from.y;
          drag.current = { x: event.clientX, y: event.clientY };
          draw();
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={(event) => layout && !(event.target as Element).closest(".card") && fit(layout)}
      >
        <div ref={layer} className="graph-layer" role="presentation" style={{ fontSize: FONT }}>
          {layout && <Links layout={layout} current={state.line} />}
          {layout?.cards.map((placed, at) => (
            <Card key={placed.card.line} placed={placed} current={at === atCard ? state.line : -1} onScroll={scrollCard} />
          ))}
        </div>
      </div>
      {graph?.truncated && (
        <div className="graph-note" role="status">
          Only the first {count(graph.nodes, "node")} are drawn. Collapse something to see the rest.
        </div>
      )}
      <div className="graph-tools" role="group" aria-label="Zoom of the graph">
        <IconButton Icon={Minus} name="Smaller" keys="-" onClick={() => zoomTo(view.current.zoom / 1.2, undefined, undefined, true)} />
        <button type="button" className="zoom-value" title="Back to 100%" onClick={() => zoomTo(1, undefined, undefined, true)}>
          {Math.round(zoom * 100)}%
        </button>
        <IconButton Icon={Plus} name="Larger" keys="+" onClick={() => zoomTo(view.current.zoom * 1.2, undefined, undefined, true)} />
        <IconButton Icon={Scan} name="Fit the whole graph" keys="0" onClick={() => layout && fit(layout)} />
      </div>
    </div>
  );
}

const Links = memo(function Links({ layout, current }: { layout: Layout; current: number }) {
  return (
    <svg className="graph-links" width={layout.width} height={layout.height} aria-hidden>
      {layout.links.map(({ from: [x, y], to: [u, v], line }) => {
        const bend = Math.max(24, (u - x) / 2);
        return <path key={line} className={line === current ? "current" : undefined} d={`M${x} ${y}C${x + bend} ${y} ${u - bend} ${v} ${u} ${v}`} />;
      })}
    </svg>
  );
});

const Card = memo(
  function Card({ placed, current, onScroll }: { placed: Placed; current: number; onScroll: (line: number, first: number) => void }) {
    const { card, x, y, width, height, first } = placed;
    const Icon = KIND_ICONS[card.kind];
    const isLong = card.rows.length > MAX_ROWS;
    const after = card.rows.length - first - MAX_ROWS;
    // A document of one value, or a folded one, is a row of its own.
    const isWhole = card.rows[0]?.line === card.line;
    const more = (hidden: number, to: number, where: string) => (
      <button type="button" className="card-more" style={{ height: ROW }} disabled={hidden <= 0} tabIndex={-1} onClick={() => onScroll(card.line, to)}>
        {hidden > 0 ? `${hidden} more ${where}` : ""}
      </button>
    );
    return (
      <div className={`card${current === card.line ? " current" : ""}`} role="group" aria-label={card.title} style={{ transform: `translate(${x}px, ${y}px)`, width, height }}>
        <div
          className="card-head"
          id={isWhole ? undefined : `graph-${card.line}`}
          role="treeitem"
          aria-selected={current === card.line}
          aria-expanded={!isWhole}
          aria-level={card.depth + 1}
          style={{ height: HEAD }}
          onClick={() => go("tree", { to: "line", by: card.line })}
          onDoubleClick={() => go("tree", { to: "toggle", by: card.line })}
        >
          <Icon size={13} aria-hidden className={`kind t-${card.kind}`} />
          <span className="card-title">{card.title}</span>
          {!isWhole && (
            <button
              type="button"
              className="icon-btn"
              tabIndex={-1}
              title="Collapse"
              aria-label={`Collapse ${card.title}`}
              onClick={(event) => (event.stopPropagation(), go("tree", { to: "toggle", by: card.line }))}
            >
              <ChevronDown size={13} aria-hidden />
            </button>
          )}
        </div>
        {isLong && more(first, Math.max(0, first - MAX_ROWS), "above")}
        {card.rows.slice(first, first + MAX_ROWS).map((row) => (
          <div
            key={row.line}
            id={`graph-${row.line}`}
            role="treeitem"
            aria-selected={row.line === current}
            aria-expanded={row.fold ? row.fold === 1 : undefined}
            aria-level={card.depth + 2}
            className={`card-row${row.line === current ? " current" : ""}`}
            style={{ height: ROW }}
            onClick={() => go("tree", { to: "line", by: row.line })}
            onDoubleClick={() => row.fold > 0 && go("tree", { to: "toggle", by: row.line })}
          >
            <Name row={row} />
            <Value row={row} />
            {row.fold > 0 && (
              <button
                type="button"
                className="icon-btn"
                tabIndex={-1}
                title={row.fold === 2 ? "Expand" : "Collapse"}
                aria-label={`${row.fold === 2 ? "Expand" : "Collapse"} ${labelOf(row)}`}
                onClick={(event) => (event.stopPropagation(), go("tree", { to: "toggle", by: row.line }))}
              >
                {row.fold === 2 ? <ChevronRight size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
              </button>
            )}
          </div>
        ))}
        {isLong && more(after, Math.min(card.rows.length - MAX_ROWS, first + MAX_ROWS), "below")}
      </div>
    );
  },
  (a, b) =>
    a.current === b.current &&
    a.placed.card === b.placed.card &&
    a.placed.first === b.placed.first &&
    a.placed.x === b.placed.x &&
    a.placed.y === b.placed.y &&
    a.placed.width === b.placed.width,
);
