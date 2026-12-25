import { useEffect } from "react";
import { onShortcut, trigger } from "./actions";
import { Button } from "./ds/Button";
import { Dialog } from "./ds/Dialog";
import { Toasts } from "./ds/Toasts";
import { listenToDrops, onNativeDrag } from "./drop";
import { applyDisplay, applyTheme, findTheme, useKind, usePrefs } from "./prefs";
import { Settings } from "./settings/Settings";
import { useThemeDraft } from "./settings/Themes";
import { ErrorBoundary } from "./shell/ErrorBoundary";
import { Palette } from "./shell/Palette";
import { Sidebar } from "./shell/Sidebar";
import { StatusBar } from "./shell/StatusBar";
import { TitleBar } from "./shell/TitleBar";
import { Toolbar } from "./shell/Toolbar";
import { dismiss, send, set, setStrict, useStore } from "./store";
import { Diff } from "./views/Diff";
import { Format } from "./views/Format";
import { Visual } from "./views/Visual";

declare global {
  interface Window {
    /** What the desktop app calls. */
    jsonbro?: { run: (id: string) => void; drag: typeof onNativeDrag; refresh: () => void };
  }
}

const DROPS = { document: "open it", original: "make it the original document", modified: "make it the modified document" };

export function App() {
  const { state, settings, palette, question, toasts, dragging } = useStore();
  const { sidebar, statusBar } = usePrefs();
  useLook();
  useTitle();
  useEffect(() => {
    addEventListener("keydown", onShortcut);
    window.jsonbro = { run: (id) => trigger(id, "menu"), drag: onNativeDrag, refresh: () => void send({ command: "state" }) };
    const stop = listenToDrops();
    return () => {
      removeEventListener("keydown", onShortcut);
      delete window.jsonbro;
      stop();
    };
  }, []);

  useEffect(() => usePrefs.subscribe((now, before) => now.searchScope !== before.searchScope && set({ scope: now.searchScope })), []);
  // A setting that a comparison has too. A new one drops what was decided.
  const { strict } = usePrefs();
  const compared = state?.diff.strict;
  useEffect(() => {
    if (compared !== undefined && compared !== strict) setStrict(strict);
    // Only when it is changed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strict]);

  const mode = state?.mode ?? "format";
  const close = () => set({ question: null });
  return (
    <>
      <div className="app" inert={settings || palette || !!question}>
        <TitleBar />
        <Toolbar />
        <div className="workspace">
          {sidebar && <Sidebar />}
          <main>
            <ErrorBoundary key={mode}>
              {state && (mode === "format" ? <Format document={state.document} /> : mode === "visual" ? <Visual document={state.document} /> : <Diff diff={state.diff} />)}
            </ErrorBoundary>
          </main>
        </div>
        {statusBar && <StatusBar />}
      </div>
      {settings && <Settings />}
      {palette && <Palette />}
      {question && (
        <Dialog
          alert
          title={question.title}
          text={question.text}
          onClose={close}
          footer={
            <>
              <Button data-autofocus onClick={close}>
                Cancel
              </Button>
              <Button
                look={question.danger ? "danger" : "primary"}
                onClick={() => {
                  close();
                  question.onYes();
                }}
              >
                {question.yes}
              </Button>
            </>
          }
        />
      )}
      {dragging && <div className="drop-hint">Drop the file to {DROPS[dragging]}, or two files to compare them</div>}
      <Toasts list={toasts} onClose={dismiss} />
    </>
  );
}

/** Keep the colors, fonts and sizes as they were chosen. */
function useLook() {
  const prefs = usePrefs();
  const kind = useKind();
  const draft = useThemeDraft((d) => d.draft);
  const native = useStore((s) => s.boot?.native);
  const theme = draft ?? findTheme(kind === "dark" ? prefs.darkTheme : prefs.lightTheme, kind, prefs);
  useEffect(() => applyTheme(theme), [theme]);
  const { textSize, codeSize, uiFont, codeFont, motion, density, toastSeconds, uiScale } = prefs;
  useEffect(
    () => applyDisplay({ textSize, codeSize, uiFont, codeFont, motion, density, toastSeconds }),
    [textSize, codeSize, uiFont, codeFont, motion, density, toastSeconds],
  );
  useEffect(() => {
    if (native) void send({ command: "zoom", scale: uiScale / 100 });
  }, [native, uiScale]);
}

/** The desktop shows this as the title of the window. */
function useTitle() {
  const title = useStore(({ state }) => {
    if (state?.mode !== "diff") return state?.document?.name;
    const { original, modified, unsaved } = state.diff;
    if (!original && !modified) return "Compare";
    return `${unsaved ? "• " : ""}${original?.name ?? "…"} ↔ ${modified?.name ?? "…"}`;
  });
  useEffect(() => {
    document.title = title ? `${title} – JSONBro` : "JSONBro";
  }, [title]);
}
