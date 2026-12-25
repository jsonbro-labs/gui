/** The Themes page: the color mode, a gallery of light and dark themes, importing a color
 * scheme, and the theme editor. A theme being edited shows in the whole window until it is
 * saved or discarded. */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { ArrowLeft, Check, ClipboardPaste, Copy, Download, Moon, Pencil, Plus, Sun, Trash2, TriangleAlert, Upload } from "lucide-react";
import { allThemes, DEFAULTS, findTheme, setPrefs, usePrefs, useSystemDark } from "../prefs";
import { download, toast, useStore } from "../store";
import { contrast, normalize } from "../themes/color";
import { importTheme } from "../themes/importers";
import { BUILTIN_THEMES, COLOR_GROUPS, type ColorKey, newThemeId, type Theme, type ThemeKind, tokens } from "../themes/themes";
import { useFocusTrap } from "../ds/Dialog";
import { Row, Section, Segmented } from "../ds/controls";

interface Draft {
  /** The theme being edited, shown across the whole window. */
  draft: Theme | null;
  /** The custom theme it replaces, if any. */
  original: string | null;
  /** The format an imported theme was read from. */
  format: string | null;
  /** The draft as the editor opened it, to know whether it has changes. */
  opened: string;
}
const NO_DRAFT: Draft = { draft: null, original: null, format: null, opened: "" };
export const useThemeDraft = create<Draft>(() => NO_DRAFT);

export function discardDraft() {
  useThemeDraft.setState(NO_DRAFT);
}

/** Whether leaving the editor now would lose something: an imported theme,
 * or a change to the theme that was opened. */
export function draftUnsaved() {
  const { draft, format, opened } = useThemeDraft.getState();
  return !!draft && (format !== null || JSON.stringify(draft) !== opened);
}

function editTheme(theme: Theme, original: string | null, format: string | null = null) {
  const draft = structuredClone({ ...theme, builtin: undefined });
  useThemeDraft.setState({ draft, original, format, opened: JSON.stringify(draft) });
}

/** `My Theme` as `my-theme.json`. */
const fileName = (name: string) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "theme"}.json`;
function exportTheme(theme: Theme) {
  return JSON.stringify({ name: theme.name, kind: theme.kind, colors: theme.colors }, null, 2) + "\n";
}

// ---- the gallery ----

export function ThemeGallery() {
  const prefs = usePrefs();
  const systemDark = useSystemDark();
  const shownKind: ThemeKind = prefs.mode === "system" ? (systemDark ? "dark" : "light") : prefs.mode;
  const themes = allThemes(prefs);
  const [paste, setPaste] = useState(false);
  const [dropping, setDropping] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const native = useStore((s) => s.boot?.native);

  const readFile = async (file: File) => {
    if (file.size > 1024 * 1024) return toast(`${file.name} is too large to be a color scheme`, true);
    try {
      const imported = importTheme(await file.text(), file.name);
      startImport(imported.name, imported.kind, imported.colors, imported.format);
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), true);
    }
  };

  const choose = (theme: Theme) => {
    setPrefs({
      [theme.kind === "dark" ? "darkTheme" : "lightTheme"]: theme.id,
      // Picking a theme of the other kind shows it, unless the OS decides.
      ...(prefs.mode !== "system" && prefs.mode !== theme.kind ? { mode: theme.kind } : {}),
    });
  };

  return (
    <div
      className={`set-stack ${dropping ? "dropping" : ""}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropping(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDropping(false);
        const file = event.dataTransfer.files[0];
        if (file) void readFile(file);
      }}
    >
      {(["dark", "light"] as ThemeKind[]).map((kind) => {
        const chosen = findTheme(kind === "dark" ? prefs.darkTheme : prefs.lightTheme, kind, prefs).id;
        return (
          <div key={kind} className="theme-group" id={`setting-${kind}Theme`}>
            <h3>
              {kind === "dark" ? <Moon size={14} /> : <Sun size={14} />}
              {kind === "dark" ? "Dark theme" : "Light theme"}
              <span className={`chip ${shownKind === kind ? "now" : ""}`}>{shownKind === kind ? "Showing now" : `Used in ${kind} mode`}</span>
            </h3>
            <div className="theme-grid">
              {themes
                .filter((t) => t.kind === kind)
                .map((theme) => (
                  <ThemeCard key={theme.id} theme={theme} selected={theme.id === chosen} onChoose={() => choose(theme)} />
                ))}
            </div>
          </div>
        );
      })}
      <Section title="Your own themes">
        <Row
          id="setting-importTheme"
          label="Import a color scheme"
          hint={`A JSONBro, RobotRun, VS Code, Base16 or terminal theme (iTerm2, Alacritty, kitty, Ghostty and others).${native ? "" : " You can also drop its file here."}`}
        >
          <button className="btn sm" onClick={() => input.current?.click()}>
            <Upload size={13} /> Choose file…
          </button>
          <button className="btn sm" onClick={() => setPaste(true)}>
            <ClipboardPaste size={13} /> Paste…
          </button>
        </Row>
        <Row label="Create a theme" hint="Starts from the theme showing now.">
          <button
            className="btn sm"
            onClick={() => {
              const base = findTheme(shownKind === "dark" ? prefs.darkTheme : prefs.lightTheme, shownKind);
              editTheme({ ...base, id: "", name: `${base.name} (custom)` }, null);
            }}
          >
            <Plus size={13} /> New theme
          </button>
        </Row>
        <input
          ref={input}
          type="file"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void readFile(file);
          }}
        />
      </Section>
      {/* Outside the pane: the sheet covers the window. */}
      {paste && createPortal(<PasteSheet onClose={() => setPaste(false)} />, document.body)}
      {dropping && <div className="drop-hint">Drop a color scheme to import it</div>}
    </div>
  );
}

function startImport(name: string, kind: ThemeKind, colors: Theme["colors"], format: string) {
  editTheme({ id: "", name, kind, colors }, null, format);
}

function PasteSheet({ onClose }: { onClose: () => void }) {
  const box = useFocusTrap<HTMLDivElement>();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const read = () => {
    try {
      const imported = importTheme(text);
      onClose();
      startImport(imported.name, imported.kind, imported.colors, imported.format);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="scrim above-settings" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal aria-labelledby="paste-title" ref={box} style={{ width: "min(680px, calc(100vw - 40px))" }}>
        <header>
          <h2 id="paste-title">Paste a color scheme</h2>
          <p>The text of a theme or scheme file; JSONBro works out the format.</p>
        </header>
        <div className="body">
          <textarea
            className="paste"
            data-autofocus
            aria-label="Color scheme"
            spellCheck={false}
            placeholder={'background #282828\nforeground #ebdbb2\ncolor1 #cc241d\n…'}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
          />
          {error && (
            <div className="pane-error" role="alert">
              <TriangleAlert size={12} /> {error}
            </div>
          )}
        </div>
        <footer>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!text.trim()} onClick={read}>
            Read theme
          </button>
        </footer>
      </div>
    </div>
  );
}

/** A theme drawn in its own colors: a tiny window with a history and a document. */
function ThemeSwatch({ theme }: { theme: Theme }) {
  const style = useMemo(() => tokens(theme) as React.CSSProperties, [theme]);
  return (
    <span className="swatch" style={style} aria-hidden>
      <span className="sw-side">
        <i className="on" />
        <i />
        <i />
      </span>
      <span className="sw-code">
        <span className="t-sign">{"{"}</span>
        <span>
          {" "}
          <span className="t-key">"id"</span>: <span className="t-number">42</span>,
        </span>
        <span className="sw-added">
          {" "}
          <span className="t-key">"ok"</span>: <span className="t-boolean">true</span>,
        </span>
        <span>
          {" "}
          <span className="t-key">"by"</span>: <span className="t-string">"Ada"</span>
        </span>
        <span className="t-sign">{"}"}</span>
      </span>
    </span>
  );
}

function ThemeCard({ theme, selected, onChoose }: { theme: Theme; selected: boolean; onChoose: () => void }) {
  const remove = () => {
    setPrefs((p) => ({
      customThemes: p.customThemes.filter((t) => t.id !== theme.id),
      darkTheme: p.darkTheme === theme.id ? DEFAULTS.darkTheme : p.darkTheme,
      lightTheme: p.lightTheme === theme.id ? DEFAULTS.lightTheme : p.lightTheme,
    }));
    toast(`Deleted the theme ${theme.name}`);
  };
  return (
    <div className={`theme-card ${selected ? "on" : ""}`}>
      <button className="pick" onClick={onChoose} aria-pressed={selected} title={`Use ${theme.name}`}>
        <ThemeSwatch theme={theme} />
        <span className="name">
          {theme.name}
          {selected && <Check size={14} />}
        </span>
        {!theme.builtin && <span className="tag">Custom</span>}
      </button>
      <div className="card-tools">
        {theme.builtin ? (
          <button className="icon-btn" title="Duplicate and edit" aria-label={`Duplicate and edit: ${theme.name}`} onClick={() => editTheme({ ...theme, id: "", name: `${theme.name} (custom)` }, null)}>
            <Pencil size={13} />
          </button>
        ) : (
          <>
            <button className="icon-btn" title="Edit" aria-label={`Edit: ${theme.name}`} onClick={() => editTheme(theme, theme.id)}>
              <Pencil size={13} />
            </button>
            <button className="icon-btn" title="Export as a file" aria-label={`Export as a file: ${theme.name}`} onClick={() => download(fileName(theme.name), exportTheme(theme))}>
              <Download size={13} />
            </button>
            <button className="icon-btn danger" title="Delete" aria-label={`Delete: ${theme.name}`} onClick={remove}>
              <Trash2 size={13} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ---- the theme editor ----

/** Colors checked for legibility against the surface they sit on. */
const LEGIBLE: Partial<Record<ColorKey, number>> = { text: 4.5, muted: 3, subtle: 2, added: 3, removed: 3, modified: 3, accent: 3, key: 4.5, string: 4.5, number: 4.5, boolean: 4.5, null: 3, punctuation: 3 };

export function ThemeEditor({ onLeave }: { onLeave: () => void }) {
  const { draft, original, format } = useThemeDraft();
  const custom = usePrefs((p) => p.customThemes);
  if (!draft) return null;
  const set = (patch: Partial<Theme>) => useThemeDraft.setState({ draft: { ...draft, ...patch } });
  const setColor = (key: ColorKey, value: string) => set({ colors: { ...draft.colors, [key]: value } });
  const nameTaken = custom.some((t) => t.id !== original && t.name.toLowerCase() === draft.name.trim().toLowerCase());
  const save = () => {
    const name = draft.name.trim();
    const taken = new Set([...BUILTIN_THEMES, ...custom].map((t) => t.id));
    const id = original ?? newThemeId(name, taken);
    const theme: Theme = { ...draft, id, name };
    setPrefs((p) => ({
      customThemes: original ? p.customThemes.map((t) => (t.id === original ? theme : t)) : [...p.customThemes, theme],
      [theme.kind === "dark" ? "darkTheme" : "lightTheme"]: id,
      // An edit that changed the kind leaves the old kind's choice pointing elsewhere.
      ...(original && theme.kind === "dark" && p.lightTheme === original ? { lightTheme: DEFAULTS.lightTheme } : {}),
      ...(original && theme.kind === "light" && p.darkTheme === original ? { darkTheme: DEFAULTS.darkTheme } : {}),
      ...(p.mode !== "system" ? { mode: theme.kind } : {}),
    }));
    toast(original ? `Saved ${name}` : `Added the theme ${name}`);
    discardDraft();
  };

  return (
    <div className="set-stack editor">
      <div className="editor-head">
        <button className="btn sm ghost" onClick={onLeave}>
          <ArrowLeft size={14} /> Themes
        </button>
        <div className="spacer" />
        <span className="hint">The window behind shows your changes as you make them.</span>
      </div>
      <Section
        title={original ? "Edit theme" : format ? "Import theme" : "New theme"}
        intro={format ? `Read from a file in ${format} format. Adjust any color before saving.` : undefined}
      >
        <Row label="Name">
          <div className={`field ${nameTaken || !draft.name.trim() ? "invalid" : ""}`} style={{ width: 280 }}>
            <input value={draft.name} onChange={(event) => set({ name: event.target.value })} aria-label="Theme name" maxLength={60} />
          </div>
        </Row>
        <Row label="Kind" hint="Which mode shows it.">
          <Segmented<ThemeKind>
            label="Kind"
            value={draft.kind}
            onChange={(kind) => set({ kind })}
            options={[
              ["dark", "Dark", Moon],
              ["light", "Light", Sun],
            ]}
          />
        </Row>
      </Section>
      {COLOR_GROUPS.map((group) => (
        <Section key={group.title} title={group.title}>
          <div className="color-grid">
            {group.keys.map(([key, label, hint]) => {
              const minimum = LEGIBLE[key];
              const ratio = minimum ? contrast(draft.colors[key], draft.colors.surface) : null;
              return (
                <ColorField
                  key={key}
                  label={label}
                  hint={hint}
                  value={draft.colors[key]}
                  onChange={(value) => setColor(key, value)}
                  warning={ratio !== null && minimum && ratio < minimum ? `${ratio.toFixed(1)}:1 on the surface: hard to read` : null}
                />
              );
            })}
          </div>
        </Section>
      ))}
      <div className="editor-foot">
        <button className="btn" onClick={() => download(fileName(draft.name), exportTheme(draft))}>
          <Download size={14} /> Export
        </button>
        <button
          className="btn"
          onClick={() => void navigator.clipboard.writeText(exportTheme(draft)).then(() => toast("Theme copied as JSON"))}
        >
          <Copy size={14} /> Copy JSON
        </button>
        <div className="spacer" />
        <button className="btn" onClick={onLeave}>
          Discard
        </button>
        <button className="btn primary" disabled={!draft.name.trim() || nameTaken} onClick={save}>
          <Check size={14} /> {original ? "Save theme" : "Add theme"}
        </button>
      </div>
    </div>
  );
}

function ColorField(props: { label: string; hint: string; value: string; onChange: (value: string) => void; warning: string | null }) {
  const [text, setText] = useState(props.value);
  useEffect(() => setText(props.value), [props.value]);
  return (
    <div className="color-field">
      <label className="well" style={{ background: props.value }} title="Pick a color">
        <input type="color" value={props.value} onChange={(event) => props.onChange(event.target.value)} aria-label={props.label} />
      </label>
      <div className="text">
        <div className="label">
          {props.label}
          {props.warning && (
            <span className="warn" title={props.warning}>
              <TriangleAlert size={12} />
            </span>
          )}
        </div>
        {props.hint && <div className="hint">{props.hint}</div>}
      </div>
      <input
        className={`hex ${normalize(text) ? "" : "invalid"}`}
        value={text}
        spellCheck={false}
        aria-label={`${props.label} hex value`}
        onChange={(event) => {
          setText(event.target.value);
          const color = normalize(event.target.value);
          if (color) props.onChange(color);
        }}
        onBlur={() => setText(props.value)}
      />
    </div>
  );
}
