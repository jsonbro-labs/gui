/** An editor for the text of a document. */
import { type Ref, useEffect, useImperativeHandle, useRef } from "react";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { Compartment, EditorState, type Range, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  MatchDecorator,
  placeholder,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import type { Severity } from "../protocol";

export interface Marked {
  start: number;
  end: number;
  kind: "source" | Severity;
  text?: string;
}
export interface EditorHandle {
  text: () => string;
  /** Replace everything. That is no change of the user's. */
  load: (text: string) => void;
  mark: (marks: Marked[], reveal?: number) => void;
  focus: () => void;
}

/** What can be told apart without reading the document: this has to be quick, and to work
 * on text that is broken. */
const WORDS =
  /("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)(\s*:)?|\b(true|false|True|False)\b|\b(null|None|undefined|NaN)\b|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|([A-Za-z_$][\w$]*)(?=\s*:)|(\/\/.*|\/\*.*?\*\/)|[{}[\]:,]/g;
const kinds = Object.fromEntries(
  ["key", "string", "number", "boolean", "null", "sign", "comment"].map((name) => [name, Decoration.mark({ class: `t-${name}` })]),
);
const words = new MatchDecorator({
  regexp: WORDS,
  decorate: (add, from, to, [all, string, colon, boolean, nothing, name, comment]) => {
    if (string) {
      add(from, from + string.length, colon ? kinds.key : kinds.string);
      if (colon) add(to - 1, to, kinds.sign);
    } else if (boolean) add(from, to, kinds.boolean);
    else if (nothing) add(from, to, kinds.null);
    else if (name) add(from, to, kinds.key);
    else if (comment) add(from, to, kinds.comment);
    else add(from, to, /^[{}[\]:,]$/.test(all) ? kinds.sign : kinds.number);
  },
});
const colors = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = words.createDeco(view);
    }
    update(update: ViewUpdate) {
      this.decorations = words.updateDeco(update, this.decorations);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

const setMarks = StateEffect.define<Marked[]>();
const marks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(shown, transaction) {
    shown = shown.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setMarks)) continue;
      const { length } = transaction.state.doc;
      const ranges: Range<Decoration>[] = [];
      for (const { start, end, kind, text } of effect.value) {
        const to = Math.min(end, length);
        // Nothing to underline at the very end, where something is missing.
        const from = Math.min(start, to === length && start >= length ? Math.max(0, length - 1) : start);
        const stop = Math.max(to, Math.min(from + 1, length));
        if (stop > from) ranges.push(Decoration.mark({ class: `m-${kind}`, attributes: text ? { title: text } : undefined }).range(from, stop));
      }
      shown = Decoration.set(ranges, true);
    }
    return shown;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const look = EditorView.theme({
  "&": { height: "100%", backgroundColor: "transparent", color: "var(--text)", fontSize: "var(--code-size)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "var(--code-row)" },
  ".cm-content": { padding: "0", caretColor: "var(--text)" },
  ".cm-cursor": { borderLeftColor: "var(--text)" },
  ".cm-gutters": { backgroundColor: "transparent", color: "var(--subtle)", border: "none" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 12px", minWidth: "3ch" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "transparent" },
  "&.cm-focused .cm-activeLine": { backgroundColor: "var(--hover)" },
  ".cm-placeholder": { color: "var(--subtle)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": { background: "var(--selection)" },
});

export function CodeEditor(props: {
  ref: Ref<EditorHandle>;
  label: string;
  hint: string;
  numbers: boolean;
  onChange: (pasted: boolean) => void;
  /** The caret went to another place without the text changing. */
  onCaret?: (offset: number) => void;
  onBlur?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(null);
  const loading = useRef(false);
  const numbers = useRef(new Compartment());
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const view = new EditorView({
      parent: box.current!,
      state: EditorState.create({
        extensions: [
          history(),
          drawSelection(),
          keymap.of([...defaultKeymap.filter((binding) => binding.key !== "Mod-Enter"), ...historyKeymap]),
          numbers.current.of(latest.current.numbers ? lineNumbers() : []),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          EditorView.lineWrapping,
          placeholder(latest.current.hint),
          EditorView.contentAttributes.of({ "aria-label": latest.current.label, spellcheck: "false", autocorrect: "off", autocapitalize: "off" }),
          colors,
          marks,
          look,
          EditorView.domEventHandlers({ blur: () => latest.current.onBlur?.() }),
          EditorView.updateListener.of((update) => {
            if (loading.current) return;
            if (update.docChanged) latest.current.onChange(update.transactions.some((transaction) => transaction.isUserEvent("input.paste")));
            else if (update.selectionSet && update.view.hasFocus) latest.current.onCaret?.(update.state.selection.main.head);
          }),
        ],
      }),
    });
    editor.current = view;
    return () => view.destroy();
  }, []);
  useEffect(() => {
    editor.current!.dispatch({ effects: numbers.current.reconfigure(props.numbers ? lineNumbers() : []) });
  }, [props.numbers]);

  useImperativeHandle(props.ref, () => ({
    // Lines end the same everywhere from here on.
    text: () => editor.current!.state.doc.sliceString(0, undefined, "\n"),
    load: (text) => {
      const view = editor.current!;
      loading.current = true;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: 0 }, effects: setMarks.of([]) });
      view.scrollDOM.scrollTop = 0;
      loading.current = false;
    },
    mark: (list, reveal) => {
      const { length } = editor.current!.state.doc;
      const effects: StateEffect<unknown>[] = [setMarks.of(list)];
      if (reveal !== undefined) effects.push(EditorView.scrollIntoView(Math.min(reveal, length), { y: "nearest", yMargin: 60 }));
      editor.current!.dispatch({ effects });
    },
    focus: () => editor.current!.focus(),
  }));
  return <div ref={box} className="editor" />;
}
