/** Files, documents and comparisons that were open before. */
import { useState } from "react";
import { FileJson2, GitCompareArrows, ListChecks, Pencil, Pin, PinOff, ScanText, Search, Trash2, X } from "lucide-react";
import { showSettings } from "../actions";
import { Button, IconButton } from "../ds/Button";
import { Segmented } from "../ds/controls";
import { Empty } from "../ds/Empty";
import { count, since, size } from "../format";
import { usePrefs } from "../prefs";
import type { EntryItem, HistoryList } from "../protocol";
import { replacing, send, set, useStore } from "../store";
import { useHistory } from "./history";

interface Item {
  id: string;
  name: string;
  about: string;
  tip: string;
  time: number;
  pinned: boolean;
  entry: EntryItem | null;
}

function itemOf(entry: EntryItem): Item {
  const names = entry.names.join(" ↔ ");
  return {
    id: entry.id,
    name: entry.title ?? names,
    about: entry.names.length > 1 ? (entry.title ? names : size(entry.bytes)) : entry.preview,
    tip: `${names}, ${size(entry.bytes)}${entry.cut ? ". Only the start was kept" : ""}`,
    time: entry.time,
    pinned: entry.pinned,
    entry,
  };
}

const LISTS = {
  files: { name: "Files", Icon: FileJson2, one: "file", empty: "Files you open are listed here." },
  documents: { name: "Documents", Icon: ScanText, one: "document", empty: "What you format is kept here, so you can come back to it." },
  comparisons: { name: "Comparisons", Icon: GitCompareArrows, one: "comparison", empty: "Documents you compare are kept here." },
};

export function Sidebar() {
  const { history } = useHistory();
  const keeps = usePrefs((p) => p.keepHistory);
  const page = useStore((s) => s.boot?.page);
  // It follows the view, until another list is chosen there.
  const fits = useStore((s): HistoryList => (s.state?.mode === "diff" ? "comparisons" : "documents"));
  const [followed, setFollowed] = useState(fits);
  const [list, setList] = useState<HistoryList>(fits);
  const [query, setQuery] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The entries that are ticked, while some are to be removed. */
  const [ticked, setTicked] = useState<Set<string> | null>(null);

  if (followed !== fits) {
    setFollowed(fits);
    setList(fits);
    setTicked(null);
    setRenaming(null);
  }

  const { one, Icon, empty } = LISTS[list];
  const all: Item[] = !history
    ? []
    : list === "files"
      ? history.files.map(({ path, name, folder, time }) => ({ id: path, name, about: folder, tip: path, time, pinned: false, entry: null }))
      : history[list].map(itemOf);
  const wanted = query.trim().toLowerCase();
  const shown = all
    .filter(({ name, about, tip }) => !wanted || `${name} ${about} ${tip}`.toLowerCase().includes(wanted))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const remove = (ids: string[]) => {
    setTicked(null);
    void send({ command: "historyRemove", list, ids });
  };
  const open = (id: string) => replacing(list === "comparisons" ? "both" : "document", () => void send({ command: "historyOpen", list, id }));
  const tick = (id: string) => {
    const next = new Set(ticked);
    if (!next.delete(id)) next.add(id);
    setTicked(next);
  };

  return (
    <aside className="sidebar" aria-label="History">
      <div className="sidebar-top">
        <Segmented<HistoryList>
          label="History"
          icons
          value={list}
          onChange={(next) => {
            setList(next);
            setTicked(null);
            setRenaming(null);
          }}
          options={(Object.keys(LISTS) as HistoryList[])
            // A page is not told where a file is, so it cannot open one again.
            .filter((key) => !page || key !== "files")
            .map((key) => [key, LISTS[key].name, LISTS[key].Icon])}
        />
        <h2>{LISTS[list].name}</h2>
        <span className="spacer" />
        <IconButton Icon={ticked ? X : ListChecks} name={ticked ? "Stop choosing" : "Choose what to remove"} size={14} on={!!ticked} disabled={!all.length} onClick={() => setTicked(ticked ? null : new Set())} />
      </div>
      <label className="field">
        <Search size={13} aria-hidden />
        <input
          value={query}
          placeholder={`Filter ${LISTS[list].name.toLowerCase()}`}
          aria-label="Filter the history"
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => event.key === "Escape" && setQuery("")}
        />
      </label>
      {!history ? (
        <ul className="history" aria-busy>
          {[...Array(6).keys()].map((n) => (
            <li key={n} className="entry waiting" />
          ))}
        </ul>
      ) : shown.length === 0 ? (
        <Empty
          Icon={Icon}
          title={wanted ? "Nothing matches" : `No ${one}s yet`}
          actions={!wanted && !keeps && <Button small onClick={() => showSettings("history")}>History settings</Button>}
        >
          {wanted ? "Try another word." : keeps ? empty : "The history is turned off."}
        </Empty>
      ) : (
        <ul className="history" aria-label={LISTS[list].name}>
          {shown.map((item) => (
            <li key={item.id} className={`entry${item.pinned ? " pinned" : ""}`}>
              {renaming === item.id ? (
                <Rename
                  item={item}
                  onDone={(title) => {
                    setRenaming(null);
                    if (title !== null) void send({ command: "historyRename", list, id: item.id, title });
                  }}
                />
              ) : (
                <>
                  {ticked && <input type="checkbox" aria-label={`Choose ${item.name}`} checked={ticked.has(item.id)} onChange={() => tick(item.id)} />}
                  <button type="button" className="entry-open" title={item.tip} onClick={() => (ticked ? tick(item.id) : open(item.id))}>
                    <span className="entry-name">
                      {item.pinned && <Pin size={11} aria-label="Pinned" />}
                      <span>{item.name}</span>
                    </span>
                    <span className="entry-about">{item.about}</span>
                    <time dateTime={new Date(item.time * 1000).toISOString()}>{since(item.time, history.now)}</time>
                  </button>
                  {!ticked && (
                    <span className="entry-tools">
                      {item.entry && (
                        <>
                          <IconButton Icon={item.pinned ? PinOff : Pin} name={`${item.pinned ? "Unpin" : "Pin"} ${item.name}`} size={13} onClick={() => void send({ command: "historyPin", list, id: item.id })} />
                          <IconButton Icon={Pencil} name={`Rename ${item.name}`} size={13} onClick={() => setRenaming(item.id)} />
                        </>
                      )}
                      <IconButton Icon={Trash2} name={`Remove ${item.name} from the history`} size={13} danger onClick={() => remove([item.id])} />
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {ticked && (
        <div className="sidebar-foot">
          <Button small look="ghost" onClick={() => setTicked(ticked.size === shown.length ? new Set() : new Set(shown.map(({ id }) => id)))}>
            {ticked.size === shown.length ? "None" : "All"}
          </Button>
          <span className="spacer" />
          <Button
            small
            look="danger"
            Icon={Trash2}
            disabled={ticked.size === 0}
            onClick={() =>
              set({
                question: {
                  title: `Remove ${count(ticked.size, one)}?`,
                  text: list === "files" ? "They are only taken off this list. The files stay where they are." : page ? "This cannot be undone." : "JSONBro for the terminal shares this history. This cannot be undone.",
                  yes: "Remove",
                  danger: true,
                  onYes: () => remove([...ticked]),
                },
              })
            }
          >
            Remove {ticked.size || ""}
          </Button>
        </div>
      )}
    </aside>
  );
}

function Rename({ item, onDone }: { item: Item; onDone: (title: string | null) => void }) {
  const [text, setText] = useState(item.entry?.title ?? "");
  return (
    <label className="field">
      <input
        autoFocus
        value={text}
        maxLength={120}
        placeholder={item.entry?.names.join(" ↔ ")}
        aria-label={`New name of ${item.name}`}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => onDone(text)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onDone(text);
          else if (event.key === "Escape") onDone(null);
          else return;
          event.preventDefault();
        }}
      />
    </label>
  );
}
