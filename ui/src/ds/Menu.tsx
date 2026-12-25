import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, type LucideIcon } from "lucide-react";

export type MenuItem =
  | { name: string; Icon?: LucideIcon; hint?: string; on?: boolean; off?: boolean; danger?: boolean; run: () => void }
  | { title: string }
  | "line";

/** A button that opens a list of actions. `children` is what the button shows. */
export function Menu(props: {
  items: MenuItem[] | (() => MenuItem[]);
  label: string;
  className?: string;
  tip?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  }, []);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={props.className ?? "btn"}
        aria-label={props.label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={props.tip}
        disabled={props.disabled}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || event.altKey) return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        {props.children}
      </button>
      {open && <List anchor={button.current!} items={typeof props.items === "function" ? props.items() : props.items} label={props.label} onClose={close} />}
    </>
  );
}

function List({ anchor, items, label, onClose }: { anchor: HTMLElement; items: MenuItem[]; label: string; onClose: (refocus?: boolean) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  useLayoutEffect(() => {
    const at = anchor.getBoundingClientRect();
    const box = list.current!.getBoundingClientRect();
    const below = innerHeight - at.bottom - 12;
    const up = below < box.height && at.top > below;
    setPlace({
      left: Math.max(8, Math.min(at.left, innerWidth - box.width - 8)),
      top: up ? Math.max(8, at.top - box.height - 4) : at.bottom + 4,
      maxHeight: (up ? at.top : below) - 4,
    });
  }, [anchor]);
  const placed = place !== null;
  useEffect(() => {
    if (!placed) return;
    const enabled = list.current!.querySelector<HTMLElement>("button:not(:disabled)");
    enabled?.focus({ preventScroll: true });
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !anchor.contains(target)) onClose(false);
    };
    addEventListener("pointerdown", away, true);
    const blur = () => onClose(false);
    addEventListener("blur", blur);
    return () => {
      removeEventListener("pointerdown", away, true);
      removeEventListener("blur", blur);
    };
  }, [placed, anchor, onClose]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const buttons = [...list.current!.querySelectorAll<HTMLElement>("button:not(:disabled)")];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (to !== undefined) buttons[(to + buttons.length) % buttons.length]?.focus();
    else if (event.key === "Escape") onClose();
    else if (event.key === "Tab") onClose();
    else if (event.key.length === 1 && event.key !== " " && !event.metaKey && !event.ctrlKey) {
      const starts = (button: HTMLElement) => button.textContent!.toLowerCase().startsWith(event.key.toLowerCase());
      [...buttons.slice(at + 1), ...buttons.slice(0, at + 1)].find(starts)?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return createPortal(
    <div ref={list} className="menu" role="menu" aria-label={label} onKeyDown={onKeyDown} style={place ?? { left: 0, top: 0, visibility: "hidden" }}>
      {items.map((item, at) => {
        if (item === "line") return <div key={at} className="menu-sep" role="separator" />;
        if ("title" in item) {
          return (
            <div key={at} className="menu-label" role="presentation">
              {item.title}
            </div>
          );
        }
        const { Icon } = item;
        return (
          <button
            key={at}
            type="button"
            role={item.on === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={item.on}
            disabled={item.off}
            tabIndex={-1}
            className={item.danger ? "danger" : ""}
            onClick={() => {
              onClose();
              item.run();
            }}
          >
            {Icon && <Icon size={14} aria-hidden />}
            <span className="menu-name">{item.name}</span>
            {item.hint && <span className="hint">{item.hint}</span>}
            {item.on !== undefined && <Check size={14} aria-hidden className="tick" style={{ visibility: item.on ? "visible" : "hidden" }} />}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
