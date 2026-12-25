/** The search bar over the formatted text or the picture. */
import { useEffect, useRef } from "react";
import { CaseSensitive, ChevronDown, ChevronUp, Regex, Search as SearchIcon, X } from "lucide-react";
import { IconButton } from "../ds/Button";
import { Select } from "../ds/controls";
import { number } from "../format";
import type { Scope } from "../protocol";
import { closeSearch, find, stepSearch, useStore } from "../store";

const SCOPES: readonly (readonly [Scope, string])[] = [
  ["all", "Names and values"],
  ["keys", "Names"],
  ["values", "Values"],
];

export function Search() {
  const { term, matchCase, regex, scope, searchError, focusFind } = useStore();
  const found = useStore((s) => s.state?.document?.search);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusFind]);
  const said = searchError ?? (!term ? "" : !found ? "No match" : `${number(found.current + 1)} of ${number(found.count)}${found.truncated ? "+" : ""}`);
  return (
    <div className="search" role="search">
      <label className={`field${searchError ? " invalid" : ""}`}>
        <SearchIcon size={13} aria-hidden />
        <input
          ref={input}
          value={term}
          placeholder="Find"
          aria-label="Find"
          aria-describedby="search-count"
          spellCheck={false}
          onChange={(event) => find({ term: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Enter") stepSearch(!event.shiftKey);
            else if (event.key === "Escape") closeSearch();
            else return;
            event.preventDefault();
          }}
        />
      </label>
      <IconButton Icon={CaseSensitive} name="Match case" on={matchCase} onClick={() => find({ matchCase: !matchCase }, 0)} />
      <IconButton Icon={Regex} name="Regular expression" on={regex} onClick={() => find({ regex: !regex }, 0)} />
      <Select label="Where to look" value={scope} options={SCOPES} onChange={(scope) => find({ scope }, 0)} />
      <span id="search-count" className={`search-count${searchError ? " error" : ""}`} role="status">
        {said}
      </span>
      <IconButton Icon={ChevronUp} name="Previous match" keys="⇧↩" disabled={!found} onClick={() => stepSearch(false)} />
      <IconButton Icon={ChevronDown} name="Next match" keys="↩" disabled={!found} onClick={() => stepSearch(true)} />
      <IconButton Icon={X} name="Close the search" keys="Esc" onClick={closeSearch} />
    </div>
  );
}
