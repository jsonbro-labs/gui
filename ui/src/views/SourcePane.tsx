/** The text of the open document: edited here, or only shown when it is too large. */
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FolderOpen, Play } from "lucide-react";
import { Button } from "../ds/Button";
import { call } from "../api";
import { ACTIONS } from "../actions";
import { size } from "../format";
import { keyLabel } from "../keys";
import { usePrefs } from "../prefs";
import type { DocumentState, RepairRow } from "../protocol";
import { editors, get, message, read, send, set, take, useStore } from "../store";
import { CodeEditor, type EditorHandle, type Marked } from "./CodeEditor";
import { Pane } from "./Pane";
import { SourceRows } from "./SourceRows";

/** Repairs that are underlined in the source. More would not be looked at one by one. */
const MAX_MARKS = 1000;
const TYPING = 350;
const NO_MARKS: Marked[] = [];

/** Where line breaks of two characters are, which the editor counts as one. */
function breaks(text: string) {
  const found: number[] = [];
  for (let at = text.indexOf("\r\n"); at >= 0; at = text.indexOf("\r\n", at + 2)) found.push(at);
  return found;
}
/** How many of a sorted list come before a place. */
function preceding(length: number, isBefore: (at: number) => boolean) {
  let [low, high] = [0, length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (isBefore(middle)) low = middle + 1;
    else high = middle;
  }
  return low;
}
const toEditor = (list: number[], offset: number) => offset - preceding(list.length, (at) => list[at] < offset);
const toSource = (list: number[], offset: number) => offset + preceding(list.length, (at) => list[at] - at < offset);

export function SourcePane({ document, head }: { document: DocumentState | null; head?: ReactNode }) {
  const prefs = usePrefs();
  const dirty = useStore((s) => s.dirty);
  const editor = useRef<EditorHandle>(null);
  /** The document whose text is in the editor. */
  const own = useRef<number | null>(null);
  const crlf = useRef<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const caretTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Whether what is open is not in the history yet, because it was read while typing. */
  const unkept = useRef(false);
  const fromCaret = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(0);
  const [repairs, setRepairs] = useState<Marked[]>(NO_MARKS);

  const id = document?.id ?? null;
  const isLarge = !!document && document.units > prefs.editLimitMb * 1024 * 1024;

  const submit = useCallback(async (remember: boolean) => {
    clearTimeout(timer.current);
    const text = editor.current?.text();
    if (text === undefined) return;
    if (!text.trim()) {
      own.current = null;
      set({ dirty: false });
      setError(null);
      if (get().state?.document) await send({ command: "close", target: "document" });
      return;
    }
    const reply = await call({ command: "edit", text, target: "document", remember });
    // It has this text already, and must not have it replaced while the user goes on.
    own.current = (reply.data as { id: number } | undefined)?.id ?? own.current;
    crlf.current = [];
    if (!reply.error) {
      unkept.current = !remember;
      if (editor.current?.text() === text) set({ dirty: false });
    }
    setError(reply.error ?? null);
    take(reply);
    setLoaded((n) => n + 1);
  }, []);

  useEffect(() => {
    if (isLarge || id === own.current) return;
    clearTimeout(timer.current);
    if (id === null) {
      own.current = null;
      editor.current?.load("");
      set({ dirty: false });
      return;
    }
    let isLate = false;
    read<string>({ command: "source", target: "document" }).then(
      (text) => {
        if (isLate) return;
        own.current = id;
        crlf.current = breaks(text);
        editor.current?.load(text);
        unkept.current = false;
        set({ dirty: false });
        setError(null);
        setLoaded((n) => n + 1);
      },
      (error) => setError(message(error)),
    );
    return () => void (isLate = true);
  }, [id, isLarge]);

  const keep = () => {
    if (!unkept.current || get().dirty) return;
    unkept.current = false;
    void send({ command: "remember" });
  };
  useEffect(() => {
    editors.set("document", { submit: () => void submit(true), focus: () => editor.current?.focus() });
    return () => {
      editors.delete("document");
      clearTimeout(timer.current);
      clearTimeout(caretTimer.current);
    };
  }, [submit]);

  // Underline what was repaired.
  const count = document?.repairs ?? 0;
  useEffect(() => {
    if (!count) return setRepairs(NO_MARKS);
    let isLate = false;
    read<RepairRow[]>({ command: "repairs", start: 0, end: MAX_MARKS }).then(
      (rows) =>
        !isLate &&
        setRepairs(rows.map(({ offset, length, severity, message }) => ({ start: offset, end: offset + Math.max(1, length), kind: severity, text: message }))),
      () => {},
    );
    return () => void (isLate = true);
  }, [id, count]);

  const [start, length] = document?.source ?? [0, 0];
  const marks = useMemo<Marked[]>(() => [...repairs, { start, end: start + length, kind: "source" }], [repairs, start, length]);
  const moved = document?.text.moved ?? 0;
  const revealed = useRef(moved);
  useEffect(() => {
    if (isLarge || dirty || own.current !== id || id === null) return;
    const shift = (offset: number) => toEditor(crlf.current, offset);
    const isMove = revealed.current !== moved && !fromCaret.current;
    revealed.current = moved;
    fromCaret.current = false;
    editor.current?.mark(
      marks.map((mark) => ({ ...mark, start: shift(mark.start), end: shift(mark.end) })),
      isMove ? shift(start) : undefined,
    );
  }, [marks, dirty, loaded, isLarge, id, moved, start]);

  const goTo = useCallback((offset: number) => void send({ command: "sourceAt", offset }), []);
  const onCaret = (offset: number) => {
    if (get().dirty || own.current === null) return;
    clearTimeout(caretTimer.current);
    caretTimer.current = setTimeout(() => {
      fromCaret.current = true;
      goTo(toSource(crlf.current, offset));
    }, 90);
  };

  return (
    <Pane
      id="source"
      title="Input"
      head={head}
      drop="document"
      note={isLarge ? `Too large to edit here (over ${prefs.editLimitMb} MB)` : dirty ? "Changed" : undefined}
      error={error}
      tools={
        <>
          <Button small look="ghost" Icon={FolderOpen} tip={`Open a file (${keyLabel("mod+O")})`} onClick={ACTIONS.open.run}>
            Open
          </Button>
          {!isLarge && (
            <Button small look={dirty ? "primary" : "ghost"} Icon={Play} tip={`Format the text (${keyLabel("mod+enter")})`} onClick={() => void submit(true)}>
              Format
            </Button>
          )}
        </>
      }
      size={document ? size(document.bytes) : undefined}
    >
      {isLarge ? (
        <SourceRows target="document" id={document.id} units={document.units} label="Input" marks={marks} reveal={start} revealed={moved} onCaret={goTo} />
      ) : (
        <CodeEditor
          ref={editor}
          label="Input"
          hint="Paste or type JSON here, or drop a file. It may be broken."
          numbers={prefs.lineNumbers}
          onCaret={onCaret}
          onBlur={keep}
          onChange={(pasted) => {
            if (!get().dirty) set({ dirty: true });
            clearTimeout(timer.current);
            const { formatWhen } = usePrefs.getState();
            if (pasted && formatWhen !== "asked") void submit(true);
            else if (formatWhen === "typing") timer.current = setTimeout(() => void submit(false), TYPING);
          }}
        />
      )}
    </Pane>
  );
}
