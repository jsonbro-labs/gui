import { type ReactNode, useEffect, useId, useRef } from "react";

const REACHABLE = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex='0']";

/** Keep the focus inside an element while it is there, and give it back after. What is
 * marked `data-autofocus` gets it first. */
export function useFocusTrap<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const box = ref.current!;
    const before = document.activeElement as HTMLElement | null;
    const reachable = () => [...box.querySelectorAll<HTMLElement>(REACHABLE)].filter((element) => element.tabIndex >= 0 && element.checkVisibility?.() !== false);
    if (!box.contains(document.activeElement)) (box.querySelector<HTMLElement>("[data-autofocus]") ?? reachable()[0] ?? box).focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const all = reachable();
      const [first, last] = [all[0], all.at(-1)];
      const edge = event.shiftKey ? first : last;
      if (document.activeElement !== edge && box.contains(document.activeElement)) return;
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    };
    box.addEventListener("keydown", onKeyDown);
    return () => {
      box.removeEventListener("keydown", onKeyDown);
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  return ref;
}

/** A question or a form over everything else. */
export function Dialog(props: { title: string; text?: ReactNode; children?: ReactNode; footer?: ReactNode; onClose: () => void; wide?: boolean; alert?: boolean }) {
  const box = useFocusTrap<HTMLDivElement>();
  const id = useId();
  return (
    <div className="scrim" onPointerDown={(event) => event.target === event.currentTarget && props.onClose()}>
      <div
        ref={box}
        tabIndex={-1}
        className={`sheet${props.wide ? " wide" : ""}`}
        role={props.alert ? "alertdialog" : "dialog"}
        aria-modal
        aria-labelledby={id}
        aria-describedby={props.text ? `${id}-text` : undefined}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.defaultPrevented) return;
          event.preventDefault();
          event.stopPropagation();
          props.onClose();
        }}
      >
        <header>
          <h2 id={id}>{props.title}</h2>
          {props.text && <p id={`${id}-text`}>{props.text}</p>}
        </header>
        {props.children && <div className="body">{props.children}</div>}
        {props.footer && <footer>{props.footer}</footer>}
      </div>
    </div>
  );
}
