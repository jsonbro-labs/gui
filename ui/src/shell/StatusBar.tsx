/** Facts about what shows, and the settings one changes most. */
import { CircleCheck, Rows3, TriangleAlert, Wrench } from "lucide-react";
import { ACTIONS, showSettings } from "../actions";
import { Menu, type MenuItem } from "../ds/Menu";
import { count, number, size } from "../format";
import { findTheme, setPrefs, useKind, usePrefs } from "../prefs";
import type { DocumentState } from "../protocol";
import { send, useStore } from "../store";

const INDENTS = [0, 1, 2, 3, 4, 8];

export function StatusBar() {
  const { state, boot, busy } = useStore();
  const prefs = usePrefs();
  const kind = useKind();
  const isDiff = state?.mode === "diff";
  const view = isDiff ? state.diff.original?.view : state?.mode === "visual" ? state.document?.tree : state?.document?.text;
  const indents: MenuItem[] = [
    { title: "Spaces for each level" },
    ...[...new Set([...INDENTS, prefs.indent])].sort((a, b) => a - b).map((indent) => ({ name: indent === 0 ? "None" : String(indent), on: indent === prefs.indent, run: () => setPrefs({ indent }) })),
  ];
  return (
    <footer className="statusbar">
      {isDiff ? (
        <span>{count(state.diff.counts[0], "change")}</span>
      ) : (
        state?.document && <Facts document={state.document} />
      )}
      {view && (
        <span>
          Line {number(view.line + 1)} of {number(view.lines)}
        </span>
      )}
      <span className={`busy${busy ? " on" : ""}`} role="status">
        {busy > 0 && "Working…"}
      </span>
      <span className="spacer" />
      <Menu label={`Indent: ${prefs.indent}. Change it`} className="status-button" items={indents} tip="Spaces for each level">
        Indent: {prefs.indent}
      </Menu>
      {boot?.native && prefs.uiScale !== 100 && (
        <button type="button" className="status-button" title="Back to 100%" onClick={ACTIONS.zoomReset.run}>
          {prefs.uiScale}%
        </button>
      )}
      <button type="button" className="status-button" title="Choose another theme" onClick={() => showSettings("appearance")}>
        {findTheme(kind === "dark" ? prefs.darkTheme : prefs.lightTheme, kind, prefs).name}
      </button>
      <span title={boot ? `JSONBro ${boot.version}` : undefined}>v{boot?.version}</span>
    </footer>
  );
}

function Facts({ document }: { document: DocumentState }) {
  const open = usePrefs((p) => p.repairsPanel);
  const { valid, repairs, problems, unlisted, records } = document;
  return (
    <>
      {valid ? (
        <span className="fact valid">
          <CircleCheck size={13} aria-hidden /> Valid JSON
        </span>
      ) : repairs ? (
        <button type="button" className="status-button fact repaired" aria-pressed={open} title={open ? "Hide the repairs" : "Show the repairs"} onClick={() => setPrefs({ repairsPanel: !open })}>
          {problems ? <TriangleAlert size={13} aria-hidden /> : <Wrench size={13} aria-hidden />}
          {count(repairs, "repair")}
        </button>
      ) : (
        <span className="fact repaired" title={unlisted ?? undefined}>
          <Wrench size={13} aria-hidden /> Repaired: {unlisted}
        </span>
      )}
      <Menu
        label={records === null ? "JSON. How to read the input" : `${count(records, "record")}. How to read the input`}
        className="status-button"
        tip="How to read the input"
        items={[
          { name: "Decide by the content", run: () => void send({ command: "lines", lines: false }) },
          { name: "Every line is a document (NDJSON)", run: () => void send({ command: "lines", lines: true }) },
        ]}
      >
        <Rows3 size={12} aria-hidden /> {records === null ? "JSON" : count(records, "record")}
      </Menu>
      <span>{size(document.bytes)}</span>
      <span>{count(document.nodes, "node")}</span>
    </>
  );
}
