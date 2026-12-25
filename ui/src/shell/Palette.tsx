/** Everything that can be done, by name. */
import { useMemo, useState } from "react";
import { FileJson2, Search } from "lucide-react";
import { ALL, run } from "../actions";
import { useFocusTrap } from "../ds/Dialog";
import { keyLabel } from "../keys";
import { send, set, useStore } from "../store";
import { useHistory } from "./history";

export function Palette() {
  const box = useFocusTrap<HTMLDivElement>();
  const { history } = useHistory();
  const hint = useStore((s) => (s.boot?.page ? "Search commands" : "Search commands and recent files"));
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  // What can be done is decided when it opens, by what was in use then.
  const actions = useMemo(() => ALL.filter(([id, action]) => id !== "palette" && (!("when" in action) || action.when!())), []);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every((word) => text.toLowerCase().includes(word));
  const items = [
    ...actions
      .filter(([, action]) => matches(`${action.name} ${action.group}`))
      .map(([id, { name, group, Icon, keys }]) => ({ id: id as string, name, about: group as string, Icon: Icon ?? Search, keys: keys?.[0], run: () => void run(id) })),
    ...(history?.files ?? [])
      .filter((file) => words.length > 0 && matches(`${file.name} ${file.folder}`))
      .map((file) => ({
        id: file.path,
        name: file.name,
        about: file.folder,
        Icon: FileJson2,
        keys: undefined,
        run: () => void send({ command: "historyOpen", list: "files", id: file.path }),
      })),
  ];
  const current = Math.min(at, items.length - 1);
  const close = () => set({ palette: false });
  const choose = (item: (typeof items)[number] | undefined) => {
    if (!item) return;
    close();
    // After the focus went back to where it was, which some of them move on.
    requestAnimationFrame(item.run);
  };
  return (
    <div className="scrim" onPointerDown={(event) => event.target === event.currentTarget && close()}>
      <div ref={box} className="sheet palette" role="dialog" aria-modal aria-label="Commands">
        <label className="palette-field">
          <Search size={15} aria-hidden />
          <input
            data-autofocus
            role="combobox"
            aria-expanded
            aria-controls="palette-list"
            aria-activedescendant={items[current] ? `palette-${current}` : undefined}
            aria-label={hint}
            placeholder={hint}
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setAt(0);
            }}
            onKeyDown={(event) => {
              const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
              if (by && items.length) {
                const next = (current + by + items.length) % items.length;
                setAt(next);
                document.getElementById(`palette-${next}`)?.scrollIntoView({ block: "nearest" });
              } else if (event.key === "Enter") choose(items[current]);
              else if (event.key === "Escape") close();
              else return;
              event.preventDefault();
            }}
          />
        </label>
        <div id="palette-list" className="palette-list" role="listbox" aria-label="Commands">
          {items.map((item, index) => (
            <div
              key={item.id}
              id={`palette-${index}`}
              role="option"
              aria-selected={index === current}
              className={index === current ? "on" : ""}
              onPointerMove={() => index !== current && setAt(index)}
              onClick={() => choose(item)}
            >
              <item.Icon size={14} aria-hidden />
              <span>{item.name}</span>
              <span className="about">{item.about}</span>
              {item.keys && <kbd>{keyLabel(item.keys)}</kbd>}
            </div>
          ))}
        </div>
        {items.length === 0 && (
          <p className="none" role="status">
            Nothing matches “{query}”
          </p>
        )}
      </div>
    </div>
  );
}
