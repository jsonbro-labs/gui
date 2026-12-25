/** What was repaired, and where. */
import { useCallback } from "react";
import { CircleAlert, Info, TriangleAlert, X } from "lucide-react";
import { IconButton } from "../ds/Button";
import { VirtualList } from "../ds/VirtualList";
import { count } from "../format";
import { rowHeight, setPrefs, usePrefs } from "../prefs";
import type { DocumentState, RepairRow } from "../protocol";
import { read, send } from "../store";
import { useRows } from "./rows";

const ICONS = { info: Info, warning: TriangleAlert, error: CircleAlert };

export function Repairs({ document }: { document: DocumentState }) {
  const prefs = usePrefs();
  const { id, repairs, repair } = document;
  const { need, row } = useRows<RepairRow>(
    id,
    useCallback(async (start, end) => ({ rev: id, rows: await read<RepairRow[]>({ command: "repairs", start, end }) }), [id]),
  );
  const show = (index: number) => void send({ command: "repair", index: Math.min(repairs - 1, Math.max(0, index)) });
  return (
    <section className="pane repairs" aria-label="Repairs">
      <header className="pane-head">
        <h2>{count(repairs, "repair")}</h2>
        <span className="note">The input was not valid JSON. This is what was changed to read it.</span>
        <span className="spacer" />
        <IconButton Icon={X} name="Hide the repairs" size={13} onClick={() => setPrefs({ repairsPanel: false })} />
      </header>
      <VirtualList
        id="repairs"
        label="Repairs"
        role="listbox"
        count={repairs}
        rowHeight={rowHeight(prefs) + 4}
        current={repair}
        moved={repair ?? -1}
        version={id}
        onRange={need}
        onKeyDown={(event, page) => {
          const by = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page, Home: -repairs, End: repairs }[event.key];
          if (!by) return;
          event.preventDefault();
          show((repair ?? (by > 0 ? -1 : 0)) + by);
        }}
        render={(index) => {
          const data = row(index);
          const Icon = data && ICONS[data.severity];
          return (
            <div
              key={index}
              id={`repairs-${index}`}
              role="option"
              aria-selected={index === repair}
              className={`repair${index === repair ? " current" : ""}`}
              onClick={() => show(index)}
            >
              {data && Icon && (
                <>
                  <Icon size={14} aria-label={data.severity} className={`s-${data.severity}`} />
                  <span className="at">
                    {data.at[0]}:{data.at[1]}
                  </span>
                  <span className="what" title={data.message}>
                    {data.message}
                  </span>
                </>
              )}
            </div>
          );
        }}
      />
    </section>
  );
}
