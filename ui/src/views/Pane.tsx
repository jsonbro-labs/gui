/** A titled part of a view. It can take all of the view's room, and files can be dropped
 * on it. */
import type { ReactNode } from "react";
import { CircleAlert, Maximize2, Minimize2 } from "lucide-react";
import { IconButton } from "../ds/Button";
import type { Target } from "../protocol";
import { set, useStore } from "../store";

export function Pane(props: {
  id: string;
  title: string;
  /** Shown in place of the title. */
  head?: ReactNode;
  /** What is in it, such as the name of a file. */
  subject?: ReactNode;
  size?: string;
  note?: string;
  error?: string | null;
  tools?: ReactNode;
  drop?: Target;
  children: ReactNode;
}) {
  const isMaximized = useStore((s) => s.maximized === props.id);
  return (
    <section className="pane" aria-label={props.title} data-drop={props.drop}>
      <header className="pane-head">
        {props.head ?? <h2>{props.title}</h2>}
        {props.subject && <span className="subject">{props.subject}</span>}
        {props.size && <span className="size">{props.size}</span>}
        {props.note && <span className="note">{props.note}</span>}
        <span className="spacer" />
        {props.tools}
        <IconButton
          Icon={isMaximized ? Minimize2 : Maximize2}
          name={isMaximized ? `Show the other panes beside ${props.title}` : `Give ${props.title} all the room`}
          size={13}
          onClick={() => set({ maximized: isMaximized ? null : props.id })}
        />
      </header>
      <div className="pane-body">{props.children}</div>
      {props.error && (
        <div className="pane-error" role="alert">
          <CircleAlert size={14} aria-hidden /> {props.error}
        </div>
      )}
    </section>
  );
}
