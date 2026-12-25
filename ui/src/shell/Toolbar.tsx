/** What can be done in the view that shows. */
import {
  ArrowLeftRight,
  CheckCheck,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Eraser,
  FileDown,
  FolderOpen,
  GitCompareArrows,
  Search,
  Undo2,
  X,
} from "lucide-react";
import { ACTIONS, type ActionId, run } from "../actions";
import { Button } from "../ds/Button";
import { Switch } from "../ds/controls";
import { Menu, type MenuItem } from "../ds/Menu";
import { count, number } from "../format";
import { keyLabel } from "../keys";
import { setPrefs, usePrefs } from "../prefs";
import type { DiffState, Filter } from "../protocol";
import { clear, copy, filterChanges, isReady, pick, useStore } from "../store";

const item = (id: ActionId, name?: string): MenuItem => {
  const action = ACTIONS[id] as (typeof ACTIONS)["open"] & { when?: () => boolean };
  return { name: name ?? action.name, Icon: action.Icon, hint: action.keys && keyLabel(action.keys[0]), off: action.when && !action.when(), run: () => void run(id) };
};

export function Toolbar() {
  const state = useStore((s) => s.state);
  if (state?.mode === "diff") return <DiffTools diff={state.diff} />;
  const nothing = !state?.document;
  return (
    <div className="toolbar" role="toolbar" aria-label="Document">
      <Button small look="ghost" Icon={FolderOpen} tip={`Open files (${keyLabel("mod+O")})`} onClick={() => pick("document")}>
        Open
      </Button>
      <Button small look="ghost" Icon={ClipboardPaste} tip={`Open what is on the clipboard (${keyLabel("mod+shift+V")})`} onClick={ACTIONS.paste.run}>
        Paste
      </Button>
      <span className="bar" aria-hidden />
      <Button small look="ghost" Icon={Search} disabled={nothing} tip={`Find (${keyLabel("mod+F")})`} onClick={ACTIONS.find.run}>
        Find
      </Button>
      <Menu label="Copy" className="btn ghost sm" disabled={nothing} items={() => [item("copyDocument"), item("copyMinified"), "line", item("copyPath"), item("copyValue"), item("copySubtree")]}>
        <Copy size={13} aria-hidden />
        <span className="btn-text">Copy</span>
        <ChevronDown size={12} aria-hidden />
      </Menu>
      <Menu label="Save" className="btn ghost sm" disabled={nothing} items={() => [item("save", "Save formatted as…"), item("saveMinified")]}>
        <FileDown size={13} aria-hidden />
        <span className="btn-text">Save</span>
        <ChevronDown size={12} aria-hidden />
      </Menu>
      <Menu label="Compare" className="btn ghost sm" disabled={nothing} items={() => [item("compareOriginal", "As the original"), item("compareModified", "As the modified one")]}>
        <GitCompareArrows size={13} aria-hidden />
        <span className="btn-text">Compare</span>
        <ChevronDown size={12} aria-hidden />
      </Menu>
      <span className="spacer" />
      <Button small look="ghost" Icon={Eraser} disabled={nothing} tip="Close this document" onClick={() => void clear()}>
        Clear
      </Button>
    </div>
  );
}

const FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["added", "Added"],
  ["removed", "Removed"],
  ["modified", "Modified"],
];

function DiffTools({ diff }: { diff: DiffState }) {
  const ready = isReady(useStore((s) => s.state));
  const none = diff.listed === 0;
  const kind = diff.filter === "all" ? "all" : `all ${diff.filter}`;
  const decided = diff.applied + diff.rejected;
  return (
    <div className="toolbar" role="toolbar" aria-label="Comparison">
      <Button small look="ghost" Icon={FolderOpen} tip="Open two files to compare them" onClick={() => pick("document")}>
        Open
      </Button>
      <Button small look="ghost" Icon={ArrowLeftRight} disabled={!ready} onClick={ACTIONS.swap.run}>
        Swap
      </Button>
      <span className="bar" aria-hidden />
      <div className="filters" role="group" aria-label="Changes to list">
        {FILTERS.map(([filter, name], at) => (
          <button key={filter} type="button" className={`filter ${filter}`} aria-pressed={diff.filter === filter} disabled={!ready} onClick={() => filterChanges(filter)}>
            {name} <span className="number">{number(diff.counts[at])}</span>
          </button>
        ))}
      </div>
      <label className="check" title="Leave out what is only in the modified document">
        <Switch label="Strict" on={usePrefs((p) => p.strict)} onChange={(strict) => setPrefs({ strict })} /> Strict
      </label>
      <span className="spacer" />
      {decided > 0 && (
        <span className="decided-count" role="status">
          {number(diff.applied)} applied, {number(diff.rejected)} rejected of {count(diff.counts[0], "change")}
        </span>
      )}
      <Button small look="ghost" Icon={CheckCheck} disabled={none} tip={`Apply ${kind} changes`} onClick={ACTIONS.applyAll.run}>
        Apply all
      </Button>
      <Button small look="ghost" Icon={X} disabled={none} tip={`Reject ${kind} changes`} onClick={ACTIONS.rejectAll.run}>
        Reject all
      </Button>
      <Button small look="ghost" Icon={Undo2} disabled={none || !decided} tip={`Undo the decisions about ${kind} changes`} onClick={ACTIONS.undoAll.run}>
        Undo all
      </Button>
      <span className="bar" aria-hidden />
      <Menu
        label="Copy"
        className="btn ghost sm"
        disabled={!ready && !diff.original && !diff.modified}
        items={() => [
          { ...(item("copyChanges") as object), name: "The list of changes" } as MenuItem,
          { name: "The selected change", Icon: Copy, off: none, run: () => void copy("changeValues", "original", "the change") },
          "line",
          { name: "The original as it is now", Icon: Copy, off: !diff.original, run: () => void copy("original", "original", "the original") },
          { name: "The modified document", Icon: Copy, off: !diff.modified, run: () => void copy("modified", "modified", "the modified document") },
        ]}
      >
        <Copy size={13} aria-hidden />
        <span className="btn-text">Copy</span>
        <ChevronDown size={12} aria-hidden />
      </Menu>
      <Button small look={diff.unsaved ? "primary" : "ghost"} Icon={FileDown} disabled={!diff.original} tip={`Save the original with the applied changes (${keyLabel("mod+S")})`} onClick={ACTIONS.save.run}>
        Save merged
      </Button>
    </div>
  );
}
