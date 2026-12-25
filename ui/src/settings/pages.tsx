/** The settings pages. Most are the rows of the registry. The shortcuts, the history and
 * the backup page have more to show. */
import { useRef, useState } from "react";
import { ArrowRight, Download, Eye, RotateCcw, Trash2, Upload } from "lucide-react";
import { ALL, type Action } from "../actions";
import { Button } from "../ds/Button";
import { Row, Section } from "../ds/controls";
import { size } from "../format";
import { keyParts } from "../keys";
import { DEFAULTS, type Prefs, resetPrefs, sanitizePrefs, setPrefs, usePrefs } from "../prefs";
import { download, message, send, set, toast, useStore } from "../store";
import { useHistory } from "../shell/history";
import { isChanged, type SectionId, SECTIONS, type Setting, SETTINGS } from "./registry";
import { ThemeEditor, ThemeGallery, useThemeDraft } from "./Themes";

const restore = (settings: Setting[]) => resetPrefs(settings.flatMap((setting) => setting.keys ?? []));

/** One setting: its name, what it does, its control, and the way back to the default once
 * it is changed. `onOpen` stands in for the control of what only its page can show. */
export function SettingRow({ id, onOpen }: { id: string; onOpen?: () => void }) {
  const setting = SETTINGS[id];
  const prefs = usePrefs();
  const { Control } = setting;
  const hint = typeof setting.hint === "function" ? setting.hint(prefs) : setting.hint;
  const hintId = `hint-${id}`;
  return (
    <Row
      id={`setting-${id}`}
      hintId={hintId}
      label={setting.label}
      hint={hint}
      reset={isChanged(setting, prefs) ? { title: `Back to the default (${setting.standard})`, onReset: () => restore([setting]) } : null}
    >
      {Control ? (
        <Control label={setting.label} describedBy={hint ? hintId : undefined} />
      ) : (
        onOpen && (
          <Button small aria-label={`Open ${setting.label}`} onClick={onOpen} Icon={ArrowRight}>
            Open
          </Button>
        )
      )}
    </Row>
  );
}

/** The registry's rows of a section, under their group titles. */
function SettingRows({ section }: { section: SectionId }) {
  const prefs = usePrefs();
  const native = useStore((s) => !!s.boot?.native);
  const groups = new Map<string | undefined, string[]>();
  for (const [id, setting] of Object.entries(SETTINGS)) {
    if (setting.section !== section || setting.custom || (setting.when && !setting.when({ prefs, native }))) continue;
    groups.set(setting.group, [...(groups.get(setting.group) ?? []), id]);
  }
  return (
    <>
      {[...groups].map(([title, ids]) => (
        <Section key={title ?? ""} title={title}>
          {ids.map((id) => (
            <SettingRow key={id} id={id} />
          ))}
        </Section>
      ))}
    </>
  );
}

export function Page({ section, onLeaveEditor }: { section: SectionId; onLeaveEditor: () => void }) {
  const editing = useThemeDraft((d) => d.draft !== null);
  if (section === "appearance" && editing) return <ThemeEditor onLeave={onLeaveEditor} />;
  return (
    <div className="set-stack">
      <PageHead section={section} />
      <SettingRows section={section} />
      {section === "appearance" && <ThemeGallery />}
      {section === "history" && <Kept />}
      {section === "shortcuts" && <Shortcuts />}
      {section === "advanced" && <Advanced />}
    </div>
  );
}

function PageHead({ section }: { section: SectionId }) {
  const { title, about } = SECTIONS[section];
  const prefs = usePrefs();
  const changed = Object.values(SETTINGS).filter((s) => s.section === section && isChanged(s, prefs));
  return (
    <header className="page-head">
      <div>
        <h2>{title}</h2>
        <p>{about}</p>
      </div>
      {changed.length > 0 && (
        <Button
          small
          Icon={RotateCcw}
          tip={`Put back: ${changed.map((s) => s.label).join(", ")}`}
          onClick={() => {
            restore(changed);
            toast(`${title}: defaults restored`);
          }}
        >
          Restore defaults
        </Button>
      )}
    </header>
  );
}

// ---- history ----

function Kept() {
  const { history } = useHistory();
  const file = useStore((s) => s.boot?.historyFile);
  const page = useStore((s) => s.boot?.page);
  if (!history) return null;
  const lists = [
    ["files", "Files", "The files stay where they are.", history.files.map(({ path }) => path)],
    ["documents", "Documents", "What you formatted, with its text.", history.documents.map(({ id }) => id)],
    ["comparisons", "Comparisons", "Both documents of each.", history.comparisons.map(({ id }) => id)],
  ] as const;
  return (
    <>
      <Section title="What is kept now" intro={`${size(history.bytes)} in all.`}>
        {lists.filter(([list]) => !page || list !== "files").map(([list, name, hint, ids]) => (
          <Row key={list} label={`${name} (${ids.length})`} hint={hint}>
            <Button
              small
              look="danger"
              Icon={Trash2}
              aria-label={`Remove all ${name.toLowerCase()} from the history`}
              disabled={ids.length === 0}
              onClick={() =>
                set({
                  question: {
                    title: `Remove all ${name.toLowerCase()} from the history?`,
                    text: page ? "This cannot be undone." : "JSONBro for the terminal shares this history. This cannot be undone.",
                    yes: "Remove all",
                    danger: true,
                    onYes: () => void send({ command: "historyRemove", list, ids: [...ids] }),
                  },
                })
              }
            >
              Remove all
            </Button>
          </Row>
        ))}
      </Section>
      {page ? (
        <p className="set-note">Kept by this browser, on this computer only. It goes when you delete the data of this website.</p>
      ) : (
        file && (
          <p className="set-note">
            Kept in <span className="mono">{file}</span>, on this computer only. JSONBro for the terminal shares it.
          </p>
        )
      )}
    </>
  );
}

// ---- shortcuts ----

/** Keys that belong to a list, and not to the whole window. */
const LISTS: [string, [string, string][]][] = [
  [
    "In the text, the tree and the graph",
    [
      ["up", "Go up and down, also with ↓"],
      ["left", "Close, or go to what is around it"],
      ["right", "Open, or go inside"],
      ["enter", "Open or close, also with Space or a double-click"],
      ["mod+C", "Copy the selected name and value"],
      ["PgDn", "A page down, or up with PgUp"],
      ["Home", "To the start, or the end with End"],
    ],
  ],
  [
    "In the graph",
    [
      ["-", "Smaller, or larger with +"],
      ["0", "Fit the whole graph, also with a double-click beside it"],
    ],
  ],
  [
    "In the list of changes",
    [
      ["A", "Apply, also with ↩"],
      ["R", "Reject, also with ⌫"],
      ["U", "Undo the decision"],
    ],
  ],
];

function Shortcuts() {
  const groups = new Map<string, [string, string][]>();
  for (const [, { name, group, keys }] of ALL as [string, Action][]) {
    if (keys) groups.set(group, [...(groups.get(group) ?? []), [keys[0], name.replace("…", "")]]);
  }
  return (
    <>
      {[...groups, ...LISTS].map(([group, list]) => (
        <Section key={group} title={group}>
          {list.map(([keys, what]) => (
            <Row key={keys} label={what}>
              <span className="keys">
                {keyParts(keys).map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </span>
            </Row>
          ))}
        </Section>
      ))}
    </>
  );
}

// ---- backup and reset ----

function Advanced() {
  const prefs = usePrefs();
  const file = useStore((s) => s.boot?.settingsFile);
  const page = useStore((s) => s.boot?.page);
  const input = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState(false);
  const changed = Object.entries(SETTINGS).filter(([, setting]) => isChanged(setting, prefs));
  const custom = prefs.customThemes.length;
  const resetAll = (themes: boolean) => {
    if (themes) resetPrefs();
    else resetPrefs((Object.keys(DEFAULTS) as (keyof Prefs)[]).filter((key) => key !== "customThemes"));
    setConfirm(false);
    toast("Settings reset");
  };
  const load = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as Partial<Prefs> | null;
      if (!parsed || typeof parsed !== "object" || !("lightTheme" in parsed && "codeSize" in parsed)) throw new Error(`${file.name} is not a settings file of JSONBro`);
      setPrefs(sanitizePrefs(parsed));
      toast("Settings imported");
    } catch (error) {
      toast(error instanceof SyntaxError ? `${file.name} is not valid JSON` : message(error), true);
    }
  };
  return (
    <>
      <Section title="Backup">
        <Row id="setting-export" label="Export settings" hint={SETTINGS.export.hint as string}>
          <Button small Icon={Download} onClick={() => download("jsonbro-settings.json", `${JSON.stringify(usePrefs.getState(), null, 2)}\n`)}>
            Export…
          </Button>
        </Row>
        <Row id="setting-import" label="Import settings" hint={SETTINGS.import.hint as string}>
          <Button small Icon={Upload} onClick={() => input.current?.click()}>
            Import…
          </Button>
          <input
            ref={input}
            type="file"
            accept=".json,application/json"
            aria-label="Settings file"
            hidden
            onChange={(event) => {
              const picked = event.target.files?.[0];
              event.target.value = "";
              if (picked) void load(picked);
            }}
          />
        </Row>
      </Section>
      <Section
        title={changed.length === 0 ? "Changed settings" : `Changed settings (${changed.length})`}
        intro={changed.length === 0 ? "Everything is at its default." : "What differs from the defaults."}
      >
        {changed.length > 0 &&
          changed.map(([id, setting]) => (
            <Row key={id} label={setting.label} hint={`${SECTIONS[setting.section].title}. Default: ${setting.standard}`}>
              <Button small look="ghost" Icon={Eye} aria-label={`Show ${setting.label}`} onClick={() => set({ settingsSection: setting.section })}>
                Show
              </Button>
              <Button small Icon={RotateCcw} aria-label={`Reset ${setting.label}`} onClick={() => restore([setting])}>
                Reset
              </Button>
            </Row>
          ))}
      </Section>
      <Section title="Reset">
        <Row
          id="setting-resetAll"
          label="Reset all settings"
          hint={confirm ? "This cannot be undone. Export your settings first to keep a copy." : "Themes, layout and every option as installed. The history is not touched."}
        >
          {confirm ? (
            <>
              <Button small autoFocus onClick={() => setConfirm(false)}>
                Cancel
              </Button>
              {custom > 0 && (
                <Button small look="danger" onClick={() => resetAll(true)}>
                  Reset and delete my themes
                </Button>
              )}
              <Button small look="danger" onClick={() => resetAll(false)}>
                {custom > 0 ? "Reset, keep my themes" : "Reset"}
              </Button>
            </>
          ) : (
            <Button small look="danger" Icon={RotateCcw} onClick={() => setConfirm(true)}>
              Reset…
            </Button>
          )}
        </Row>
      </Section>
      {page ? (
        <p className="set-note">Settings are kept by this browser. Export them to use them in another one, or in the app.</p>
      ) : (
        file && (
          <p className="set-note">
            Settings are kept in <span className="mono">{file}</span>.
          </p>
        )
      )}
    </>
  );
}
