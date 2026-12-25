/** The settings. They float above the document, which stays in view and shows each change
 * as it is made. What there is to change is in registry.tsx. */
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, Search, SearchX, X } from "lucide-react";
import { keyLabel } from "../keys";
import { usePrefs } from "../prefs";
import { set, useStore } from "../store";
import { ErrorBoundary } from "../shell/ErrorBoundary";
import { Section } from "../ds/controls";
import { useFocusTrap } from "../ds/Dialog";
import { Page, SettingRow } from "./pages";
import { NAV, searchSettings, type SectionId, SECTIONS, sectionOf } from "./registry";
import { discardDraft, draftUnsaved, useThemeDraft } from "./Themes";

/** Where the pane was last dragged to, from the centre; kept while the
 * window is open. */
let lastOffset = { x: 0, y: 0 };

export function Settings() {
  const section = sectionOf(useStore((s) => s.settingsSection));
  const [query, setQuery] = useState("");
  /** What to do once an unsaved theme is discarded. */
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const pane = useFocusTrap<HTMLDivElement>();
  const { layer, offset, dragHandlers } = useDraggable(pane);

  /** Do `next`, asking first when it would lose an edited theme. */
  const leaveEditor = (next: () => void) => {
    const leave = () => {
      discardDraft();
      setLeaving(null);
      next();
    };
    if (draftUnsaved()) setLeaving(() => leave);
    else leave();
  };
  const close = () => leaveEditor(() => set({ settings: false }));
  const show = (id: SectionId, setting?: string) =>
    leaveEditor(() => {
      setQuery("");
      set({ settingsSection: id });
      if (setting) requestAnimationFrame(() => highlight(setting));
    });

  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || document.querySelector(".above-settings")) return;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && ["k", "f"].includes(event.key.toLowerCase())) {
      event.preventDefault();
      search.current?.focus();
      search.current?.select();
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (leaving) setLeaving(null);
      else if (event.target === search.current && query) setQuery("");
      else if (useThemeDraft.getState().draft) leaveEditor(() => {});
      else close();
    }
  };
  const latestKey = useRef(onKey);
  latestKey.current = onKey;
  const latestClose = useRef(close);
  latestClose.current = close;
  useEffect(() => {
    // ⌘F means another search here, so it is taken before the shortcuts of the window. The
    // fields go first with Escape.
    const onCapture = (event: KeyboardEvent) => event.key !== "Escape" && latestKey.current(event);
    const onBubble = (event: KeyboardEvent) => event.key === "Escape" && latestKey.current(event);
    const onClose = () => latestClose.current();
    window.addEventListener("keydown", onCapture, true);
    window.addEventListener("keydown", onBubble);
    window.addEventListener("close-settings", onClose);
    return () => {
      window.removeEventListener("keydown", onCapture, true);
      window.removeEventListener("keydown", onBubble);
      window.removeEventListener("close-settings", onClose);
    };
  }, []);
  // Reset, or the window reconnecting, unmounts the editor: its preview ends too.
  useEffect(() => discardDraft, []);
  // A page starts at its top. (Not scrollTo: it may return a promise, which
  // React would take for the effect's cleanup.)
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [section, query]);

  return (
    <div className="settings-layer" ref={layer} onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div
        ref={pane}
        className="settings-pane"
        role="dialog"
        aria-modal
        aria-label="Settings"
        style={{ left: offset.x, top: offset.y }}
      >
        <header className="settings-top" title="Drag to move, double-click to centre" {...dragHandlers}>
          <strong>Settings</strong>
          <span className="saved-note">Changes apply right away</span>
          <div className="spacer" />
          <button className="icon-btn" title="Close (Esc)" aria-label="Close settings" onClick={close}>
            <X size={16} />
          </button>
        </header>
        <div className="settings-main">
          <nav className="settings-nav" aria-label="Settings sections">
            <label className="field settings-search">
              <Search size={13} />
              <input
                ref={search}
                data-autofocus
                value={query}
                placeholder="Search settings"
                aria-label="Search settings"
                spellCheck={false}
                onChange={(event) => {
                  const { value } = event.target;
                  if (useThemeDraft.getState().draft) leaveEditor(() => setQuery(value));
                  else setQuery(value);
                }}
              />
              {query ? (
                <button className="icon-btn" aria-label="Clear the search" onClick={() => setQuery("")}>
                  <X size={12} />
                </button>
              ) : (
                <kbd aria-hidden>{keyLabel("mod+F")}</kbd>
              )}
            </label>
            {NAV.map((group) => (
              <div key={group.title} className="nav-group" role="group" aria-label={group.title}>
                <div className="nav-title">{group.title}</div>
                {group.sections.map((id) => {
                  const { title, Icon } = SECTIONS[id];
                  const on = id === section && !query;
                  return (
                    <button key={id} className={on ? "on" : ""} aria-current={on ? "page" : undefined} onClick={() => show(id)}>
                      <Icon size={15} /> {title}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="settings-content" ref={content} role="region" aria-label={query.trim() ? "Search results" : SECTIONS[section].title} tabIndex={0}>
            {/* A page that breaks leaves the pane, and the way out, working. */}
            <ErrorBoundary key={query.trim() ? "search" : section}>
              {query.trim() ? <Results query={query} onShow={show} /> : <Page section={section} onLeaveEditor={() => leaveEditor(() => {})} />}
            </ErrorBoundary>
          </div>
        </div>
        {leaving && (
          <div className="leave-bar" role="alertdialog" aria-label="Unsaved theme">
            <span>This theme has changes you have not saved.</span>
            <div className="spacer" />
            <button className="btn sm danger" onClick={leaving}>
              Discard changes
            </button>
            <button className="btn sm primary" autoFocus onClick={() => setLeaving(null)}>
              Keep editing
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** What the search found, with each setting's own control: change it right
 * there, or go to its page. */
function Results({ query, onShow }: { query: string; onShow: (section: SectionId, setting: string) => void }) {
  const prefs = usePrefs();
  const native = useStore((s) => !!s.boot?.native);
  const found = searchSettings(query).filter(([, s]) => !s.when || s.when({ prefs, native }));
  if (found.length === 0) {
    return (
      <div className="empty" role="status">
        <SearchX size={26} />
        <strong>No setting matches “{query.trim()}”</strong>
        <span>Try another word, such as font, theme or indent.</span>
      </div>
    );
  }
  const sections = new Map<SectionId, string[]>();
  for (const [id, setting] of found) sections.set(setting.section, [...(sections.get(setting.section) ?? []), id]);
  return (
    <div className="set-stack">
      {[...sections].map(([section, ids]) => (
        <Section
          key={section}
          title={SECTIONS[section].title}
          actions={
            <button className="btn sm ghost" onClick={() => onShow(section, ids[0])}>
              Go to page <ArrowRight size={13} />
            </button>
          }
        >
          {ids.map((id) => (
            <SettingRow key={id} id={id} onOpen={() => onShow(section, id)} />
          ))}
        </Section>
      ))}
    </div>
  );
}

/** Scroll to a setting's row and light it up for a moment. */
function highlight(setting: string) {
  const row = document.getElementById(`setting-${setting}`);
  if (!row) return;
  row.scrollIntoView({ block: "center" });
  row.classList.add("found");
  setTimeout(() => row.classList.remove("found"), 1600);
}

/** Moving the pane by its header, never out of the window's reach. */
function useDraggable(pane: RefObject<HTMLDivElement | null>) {
  const layer = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(lastOffset);
  const drag = useRef<{ x: number; y: number; from: typeof offset } | null>(null);

  const place = (x: number, y: number) => {
    const area = layer.current;
    const box = pane.current;
    if (!area || !box) return;
    // At least this much of the pane stays in the window, its header always.
    const visible = 160;
    const sideways = (area.clientWidth + box.offsetWidth) / 2 - visible;
    const above = (area.clientHeight - box.offsetHeight) / 2;
    lastOffset = {
      x: Math.round(Math.min(sideways, Math.max(-sideways, x))),
      y: Math.round(Math.min(area.clientHeight - above - 48, Math.max(-above, y))),
    };
    setOffset(lastOffset);
  };
  useEffect(() => {
    // The layer's size changes with the window and with the zoom.
    const fit = new ResizeObserver(() => place(lastOffset.x, lastOffset.y));
    if (layer.current) fit.observe(layer.current);
    return () => fit.disconnect();
  }, []);

  return {
    layer,
    offset,
    dragHandlers: {
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
        if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, y: event.clientY, from: offset };
      },
      onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
        const start = drag.current;
        const area = layer.current;
        if (!start || !area) return;
        // Pointer distances are the screen's; the offset is in zoomed pixels.
        const zoom = area.getBoundingClientRect().width / area.offsetWidth || 1;
        place(start.from.x + (event.clientX - start.x) / zoom, start.from.y + (event.clientY - start.y) / zoom);
      },
      onPointerUp: () => void (drag.current = null),
      onPointerCancel: () => void (drag.current = null),
      onDoubleClick: (event: React.MouseEvent) => {
        if (!(event.target as HTMLElement).closest("button")) place(0, 0);
      },
    },
  };
}
