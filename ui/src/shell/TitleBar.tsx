/** What is open, which view of it shows, and the way to everything else. */
import { Braces, ChevronDown, CircleHelp, FileJson2, FolderOpen, GitCompareArrows, History, Moon, Search, Settings, Sun, SunMoon, Waypoints } from "lucide-react";
import { ACTIONS, run } from "../actions";
import { IconButton } from "../ds/Button";
import { Segmented } from "../ds/controls";
import { Menu, type MenuItem } from "../ds/Menu";
import { keyLabel } from "../keys";
import { type ModePref, setPrefs, usePrefs } from "../prefs";
import type { Mode } from "../protocol";
import { pick, send, useStore } from "../store";
import { useHistory } from "./history";
import { Mark } from "./Mark";

const NEXT: Record<ModePref, ModePref> = { system: "light", light: "dark", dark: "system" };
const COLORS = { system: ["System colors", SunMoon], light: ["Light colors", Sun], dark: ["Dark colors", Moon] } as const;

export function TitleBar() {
  const state = useStore((s) => s.state);
  const { sidebar, mode: color } = usePrefs();
  const mode = state?.mode ?? "format";
  const [colorName, ColorIcon] = COLORS[color];
  return (
    <header className="titlebar">
      <div className="start">
        <IconButton Icon={History} name={sidebar ? "Hide the history" : "Show the history"} keys={keyLabel("mod+B")} on={sidebar} onClick={ACTIONS.sidebar.run} />
        <Mark />
        <Opened />
      </div>
      <Segmented<Mode>
        label="View"
        value={mode}
        onChange={(mode) => run(mode)}
        options={[
          ["format", "Format", Braces],
          ["visual", "Visual", Waypoints],
          ["diff", "Diff", GitCompareArrows],
        ]}
      />
      <div className="end">
        <button type="button" className="palette-button" onClick={ACTIONS.palette.run}>
          <Search size={13} aria-hidden />
          <span>Search commands</span>
          <kbd aria-hidden>{keyLabel("mod+K")}</kbd>
        </button>
        <IconButton Icon={ColorIcon} name={`${colorName}. Change to ${COLORS[NEXT[color]][0].toLowerCase()}`} onClick={() => setPrefs({ mode: NEXT[color] })} />
        <IconButton Icon={CircleHelp} name="Keyboard shortcuts" keys="F1" onClick={ACTIONS.shortcuts.run} />
        <IconButton Icon={Settings} name="Settings" keys={keyLabel("mod+,")} onClick={ACTIONS.settings.run} />
      </div>
    </header>
  );
}

/** The name of what is open, with the files that were open before. */
function Opened() {
  const state = useStore((s) => s.state);
  const { history } = useHistory();
  const diff = state?.diff;
  const inDiff = state?.mode === "diff";
  const compared = inDiff && (diff?.original || diff?.modified);
  const name = inDiff
    ? compared
      ? `${diff?.original?.name ?? "…"} ↔ ${diff?.modified?.name ?? "…"}`
      : "Nothing to compare"
    : (state?.document?.name ?? "No document");
  const files = history?.files ?? [];
  const items: MenuItem[] = [
    { name: "Open files…", Icon: FolderOpen, hint: keyLabel("mod+O"), run: () => pick("document") },
    ...(files.length ? [{ title: "Recent files" }] : []),
    ...files.slice(0, 12).map((file) => ({
      name: file.name,
      Icon: FileJson2,
      hint: file.folder,
      run: () => void send({ command: "historyOpen", list: "files", id: file.path }),
    })),
  ];
  return (
    <Menu label={`${name}. Open another`} className="opened" tip={state?.document?.path ?? undefined} items={items}>
      <span className="opened-name">{name}</span>
      {diff?.unsaved && inDiff && <span className="unsaved" title="Applied changes are not saved" />}
      <ChevronDown size={13} aria-hidden />
    </Menu>
  );
}
