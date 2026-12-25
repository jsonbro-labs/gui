import { Children, type ReactNode, useRef } from "react";

/** Two panes with a bar between them that can be moved. `share` is the first one's part of
 * the room. With one child it takes all of it. */
export function Split(props: { down?: boolean; share: number; standard: number; min?: number; label: string; onShare: (share: number) => void; children: ReactNode }) {
  const { down, min = 0.12, onShare } = props;
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; room: number; share: number } | null>(null);
  const [first, second] = Children.toArray(props.children);
  const clamp = (share: number) => Math.min(1 - min, Math.max(min, share));
  const place = (event: React.PointerEvent) => (down ? event.clientY : event.clientX);
  const share = clamp(props.share);
  const end = () => {
    if (!drag.current) return;
    onShare(drag.current.share);
    drag.current = null;
    delete box.current!.dataset.dragging;
  };
  if (!first || !second) return <div className="split only">{first ?? second}</div>;
  return (
    <div ref={box} className={`split${down ? " down" : ""}`} style={{ "--share": share } as React.CSSProperties}>
      <div className="split-pane first">{first}</div>
      <div
        className="split-bar"
        role="separator"
        tabIndex={0}
        aria-label={props.label}
        aria-orientation={down ? "horizontal" : "vertical"}
        aria-valuemin={Math.round(min * 100)}
        aria-valuemax={Math.round((1 - min) * 100)}
        aria-valuenow={Math.round(share * 100)}
        title="Drag to resize, double-click to reset"
        onDoubleClick={() => onShare(props.standard)}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.focus();
          const room = box.current!.getBoundingClientRect();
          drag.current = { start: down ? room.top : room.left, room: down ? room.height : room.width, share };
          box.current!.dataset.dragging = "";
        }}
        onPointerMove={(event) => {
          const from = drag.current;
          if (!from) return;
          from.share = clamp((place(event) - from.start) / from.room);
          // Straight to the style: only the panes are laid out again, not rendered.
          box.current!.style.setProperty("--share", String(from.share));
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={(event) => {
          const [less, more] = down ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
          const step = event.key === less ? -0.02 : event.key === more ? 0.02 : 0;
          if (!step) return;
          event.preventDefault();
          onShare(clamp(share + step));
        }}
      />
      <div className="split-pane">{second}</div>
    </div>
  );
}
