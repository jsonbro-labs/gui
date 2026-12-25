/** Two documents, and what is different between them. */
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeftRight, Check, ClipboardPaste, Copy, FileText, FolderOpen, GitCompareArrows, Pencil, Route, Trash2, Undo2, X } from "lucide-react";
import { Button, IconButton } from "../ds/Button";
import { Empty } from "../ds/Empty";
import { Split } from "../ds/Split";
import { VirtualList } from "../ds/VirtualList";
import { ACTIONS, decide } from "../actions";
import { call } from "../api";
import { count, size } from "../format";
import { keyLabel } from "../keys";
import { rowHeight, usePrefs } from "../prefs";
import type { ChangeRow, DiffState, SideState, Target } from "../protocol";
import { copy, editors, get, isReady, message, paste, pick, read, replacing, selectChange, send, set, take, toast, useStore, withChange } from "../store";
import { CodeEditor, type EditorHandle } from "./CodeEditor";
import { FoldTools } from "./FoldTools";
import { useSplit } from "./Format";
import { Pane } from "./Pane";
import { Path } from "./Path";
import { TextRows } from "./TextRows";
import { useRows } from "./rows";

type SideName = "original" | "modified";
const TITLES: Record<SideName, string> = { original: "Original", modified: "Modified" };

export function Diff({ diff }: { diff: DiffState }) {
  const dock = usePrefs((p) => p.changesDock);
  const maximized = useStore((s) => s.maximized);
  const outer = useSplit(`diff-${dock}-outer`, { middle: 0.36, right: 0.72, bottom: 0.66 }[dock]);
  const inner = useSplit(`diff-${dock}-inner`, dock === "middle" ? 0.44 : 0.5);
  const shows = (id: string) => !maximized || maximized === id;
  const original = shows("original") && <SidePane key="original" name="original" side={diff.original} />;
  const modified = shows("modified") && <SidePane key="modified" name="modified" side={diff.modified} />;
  const changes = shows("changes") && <Changes key="changes" diff={diff} />;
  const label = "Room of the changes";
  if (dock === "middle") {
    return (
      <Split {...outer} label="Width of the original">
        {original}
        {(changes || modified) && (
          <Split {...inner} label={label}>
            {changes}
            {modified}
          </Split>
        )}
      </Split>
    );
  }
  return (
    <Split {...outer} down={dock === "bottom"} label={label}>
      {(original || modified) && (
        <Split {...inner} label="Width of the original">
          {original}
          {modified}
        </Split>
      )}
      {changes}
    </Split>
  );
}

function SidePane({ name, side }: { name: SideName; side: SideState | null }) {
  const paintAll = usePrefs((p) => p.paintAll);
  const limit = usePrefs((p) => p.editLimitMb);
  const editing = useStore((s) => s.editing === name);
  const hasDocument = useStore((s) => !!s.state?.document);
  const title = TITLES[name];
  const isLarge = !!side && side.units > limit * 1024 * 1024;
  if (editing) return <SideEditor name={name} isNew={!side} />;
  const edit = () => {
    if (get().editing) return toast(`Finish editing the ${get().editing} document first`, true);
    set({ editing: name });
  };
  return (
    <Pane
      id={name}
      title={title}
      drop={name}
      subject={side && <span title={side.path ?? undefined}>{side.name}</span>}
      size={side ? size(side.bytes) : undefined}
      note={side?.repairs ? count(side.repairs, "repair") : undefined}
      tools={
        side && (
          <>
            <FoldTools view={name} />
            <IconButton Icon={FolderOpen} name={`Open another file as the ${name} document`} size={14} onClick={() => pick(name)} />
            <IconButton Icon={Pencil} name={isLarge ? "Too large to edit here" : `Edit the ${name} document`} size={13} disabled={isLarge} onClick={edit} />
            <IconButton
              Icon={Trash2}
              name={`Remove the ${name} document`}
              size={13}
              onClick={() => replacing(name, () => void send({ command: "close", target: name }))}
            />
          </>
        )
      }
    >
      {side ? (
        <>
          <TextRows view={name} state={side.view} label={`${title} document`} mark={side.mark} paint={paintAll} />
          <Path view={name} state={side.view} />
        </>
      ) : (
        <Empty
          Icon={FileText}
          title={name === "original" ? "The document to compare from" : "The document to compare to"}
          actions={
            <>
              <Button look="primary" Icon={FolderOpen} onClick={() => pick(name)}>
                Open a file
              </Button>
              <Button Icon={ClipboardPaste} onClick={() => void paste(name)}>
                Paste
              </Button>
              <Button Icon={Pencil} onClick={edit}>
                Type
              </Button>
              {hasDocument && (
                <Button look="ghost" Icon={FileText} onClick={() => void send({ command: "toDiff", target: name })}>
                  Use the open document
                </Button>
              )}
            </>
          }
        >
          Or drop a file here.
        </Empty>
      )}
    </Pane>
  );
}

/** The text of one side, until it is done or cancelled. */
function SideEditor({ name, isNew }: { name: SideName; isNew: boolean }) {
  const editor = useRef<EditorHandle>(null);
  const before = useRef("");
  const numbers = usePrefs((p) => p.lineNumbers);
  const [error, setError] = useState<string | null>(null);
  const cancel = () => set({ editing: null });
  const submit = useCallback(async () => {
    const text = editor.current!.text();
    if (text === before.current) return set({ editing: null });
    if (!text.trim()) {
      set({ editing: null });
      return void send({ command: "close", target: name });
    }
    const reply = await call({ command: "edit", text, target: name, remember: true });
    take(reply);
    if (reply.error) setError(reply.error);
    else set({ editing: null });
  }, [name]);
  useEffect(() => {
    const handle = editor.current!;
    editors.set(name, { submit: () => void submit(), focus: () => handle.focus() });
    handle.focus();
    if (!isNew) {
      read<string>({ command: "source", target: name as Target }).then(
        (text) => {
          handle.load(text);
          before.current = handle.text();
        },
        (error) => setError(message(error)),
      );
    }
    return () => void editors.delete(name);
  }, [name, isNew, submit]);
  return (
    <Pane
      id={name}
      title={TITLES[name]}
      note="Editing"
      error={error}
      tools={
        <>
          <Button small look="ghost" onClick={cancel}>
            Cancel
          </Button>
          <Button small look="primary" Icon={Check} tip={`Compare again (${keyLabel("mod+enter")})`} onClick={() => void submit()}>
            Done
          </Button>
        </>
      }
    >
      <CodeEditor ref={editor} label={`${TITLES[name]} text`} hint="Paste or type JSON here" numbers={numbers} onChange={() => setError(null)} />
    </Pane>
  );
}

const SIGNS = { all: "", added: "+", removed: "−", modified: "~" };
const KIND_NAMES = { all: "", added: "Added", removed: "Removed", modified: "Modified" };

function Changes({ diff }: { diff: DiffState }) {
  const prefs = usePrefs();
  const { rev, listed, selected, counts } = diff;
  const { need, row } = useRows<ChangeRow>(
    rev,
    useCallback(async (start, end) => ({ rev, rows: await read<ChangeRow[]>({ command: "changes", start, end }) }), [rev]),
  );
  const ready = isReady({ diff } as Parameters<typeof isReady>[0]);
  const show = (position: number) => withChange(() => ({ command: "change", position }));
  const current = row(selected);
  return (
    <Pane
      id="changes"
      title="Changes"
      size={ready ? count(counts[0], "change") : undefined}
      tools={<IconButton Icon={ArrowLeftRight} name="Swap the two documents" size={14} disabled={!ready} onClick={ACTIONS.swap.run} />}
    >
      {!ready ? (
        <Empty Icon={GitCompareArrows} title="Nothing to compare yet">
          Open a document on each side. Order of properties and spaces do not count as changes.
        </Empty>
      ) : counts[0] === 0 ? (
        <Empty Icon={Check} title="No differences">
          {diff.strict ? "Nothing in the original was changed or removed." : "Both documents say the same."}
        </Empty>
      ) : listed === 0 ? (
        <Empty Icon={GitCompareArrows} title="No changes of this kind" />
      ) : (
        <>
          <VirtualList
            id="changes"
            label="Changes"
            role="listbox"
            count={listed}
            rowHeight={rowHeight(prefs) * 2 + 10}
            current={selected}
            moved={`${rev}-${selected}`}
            version={rev}
            onRange={need}
            onFocus={() => get().active === "tree" && set({ active: "original" })}
            onKeyDown={(event, page) => {
              const by = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page, Home: -listed, End: listed }[event.key];
              const decision = ({ a: "applied", r: "rejected", u: "pending", Enter: "applied", Backspace: "rejected" } as const)[event.key as "a"];
              if (event.metaKey || event.ctrlKey || event.altKey) {
                if (event.key !== "c" || event.altKey || !getSelection()?.isCollapsed) return;
                void copy("changeValues", "original", "the change");
              } else if (by) selectChange(by);
              else if (decision) decide(decision);
              else return;
              event.preventDefault();
            }}
            render={(index) => <Change key={index} index={index} row={row(index)} current={index === selected} onShow={show} />}
          />
          <footer className="change-tools">
            <Button small look="primary" Icon={Check} tip={`Apply it to the original (${keyLabel("alt+A")})`} disabled={current?.decision === "applied"} onClick={() => decide("applied")}>
              Apply
            </Button>
            <Button small Icon={X} tip={`Leave the original as it is (${keyLabel("alt+R")})`} disabled={current?.decision === "rejected"} onClick={() => decide("rejected")}>
              Reject
            </Button>
            <Button small look="ghost" Icon={Undo2} tip={`Undecided again (${keyLabel("alt+U")})`} disabled={!current || current.decision === "pending"} onClick={() => decide("pending")}>
              Undo
            </Button>
            <span className="spacer" />
            <IconButton Icon={Route} name="Copy the path of the change" size={14} onClick={() => void copy("changePath", "original", "the path")} />
            <IconButton Icon={Copy} name="Copy the change" size={14} onClick={() => void copy("changeValues", "original", "the change")} />
          </footer>
        </>
      )}
    </Pane>
  );
}

function Change({ index, row, current, onShow }: { index: number; row: ChangeRow | undefined; current: boolean; onShow: (index: number) => void }) {
  if (!row) return <div id={`changes-${index}`} className="diff-row" role="option" aria-selected={current} aria-busy />;
  const name = row.path.at(-1) ?? "$";
  const around = row.path.slice(0, -1);
  return (
    <div
      id={`changes-${index}`}
      className={`diff-row ${row.kind} ${row.decision}${current ? " current" : ""}`}
      role="option"
      aria-selected={current}
      onClick={() => onShow(index)}
    >
      <span className="sign">
        <span aria-hidden>{SIGNS[row.kind]}</span>
        <span className="unseen">{KIND_NAMES[row.kind]}</span>
      </span>
      <span className="where" title={row.path.join(" › ")}>
        {around.length > 0 && <span className="around">{around.join(" › ")} › </span>}
        <strong>{name}</strong>
      </span>
      <span className="decided">
        {row.decision === "applied" && (
          <>
            <Check size={12} aria-hidden /> Applied
          </>
        )}
        {row.decision === "rejected" && (
          <>
            <X size={12} aria-hidden /> Rejected
          </>
        )}
      </span>
      <span className="values">
        {row.old !== null && <del>{row.old}</del>}
        {row.old !== null && row.new !== null && <span aria-hidden>→</span>}
        {row.new !== null && <ins>{row.new}</ins>}
      </span>
    </div>
  );
}
