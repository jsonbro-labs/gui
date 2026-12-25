import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./theme.css";
import "./fonts.css";
import "./ds/ds.css";
import "./app.css";
import "./settings/settings.css";
import { App } from "./App";
import { call } from "./api";
import { isMac } from "./keys";
import { applyDisplay, applyTheme, findTheme, startPrefs, usePrefs } from "./prefs";
import type { Boot } from "./protocol";
import { get, send, set, take, toast } from "./store";

// Linux gets fonts of our own (fonts.css), because its own are wider.
document.documentElement.dataset.platform = isMac ? "mac" : /Linux|X11/.test(navigator.platform || navigator.userAgent) ? "linux" : "other";

async function start() {
  const reply = await call({ command: "boot" });
  const boot = (reply.data as Boot | undefined) ?? null;
  set({ boot });
  if (boot) startPrefs(boot.settings, boot.writable);
  if (boot?.page) addEventListener("beforeunload", (event) => get().state?.diff.unsaved && event.preventDefault());
  // Before anything is drawn, or it would flash in other colors.
  const prefs = usePrefs.getState();
  const isDark = prefs.mode === "dark" || (prefs.mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  applyTheme(findTheme(isDark ? prefs.darkTheme : prefs.lightTheme, isDark ? "dark" : "light", prefs));
  applyDisplay(prefs);
  set({ scope: prefs.searchScope });
  take(reply);
  if (reply.error) toast(reply.error, true);
  if (reply.state?.mode === "format" && prefs.openAs === "visual") await send({ command: "mode", mode: "visual" });
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
void start();
