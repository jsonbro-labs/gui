/** Files dropped on the window. The pane under them decides what they become. */
import type { Target } from "./protocol";
import { get, openFiles, replacing, send, set } from "./store";

let over: Element | null = null;

function mark(next: Element | null) {
  if (over === next) return;
  over?.removeAttribute("data-over");
  next?.setAttribute("data-over", "");
  over = next;
}

/** What a file dropped here becomes: what the pane under it is for, or the first empty side
 * of a comparison. */
function targetAt(x: number, y: number): [Target, Element | null] {
  const pane = document.elementFromPoint(x, y)?.closest("[data-drop]") ?? null;
  const named = pane?.getAttribute("data-drop") as Target | undefined;
  const { state } = get();
  if (named) return [named, pane];
  if (state?.mode !== "diff") return ["document", null];
  return [!state.diff.original ? "original" : !state.diff.modified ? "modified" : "document", null];
}

const isBusy = () => get().settings || get().palette || !!get().question;

function hold(x: number, y: number) {
  const [target, pane] = targetAt(x, y);
  mark(pane);
  if (get().dragging !== target) set({ dragging: target });
}
function leave() {
  mark(null);
  if (get().dragging) set({ dragging: null });
}

/** What the desktop tells about files held over the window, which the page cannot see. */
export function onNativeDrag(event: { kind: "over" | "drop" | "leave"; x: number | null; y: number | null; paths: string[] }) {
  // The desktop knows nothing of the zoom of the page.
  const zoom = outerWidth && innerWidth ? outerWidth / innerWidth : 1;
  const [x, y] = [(event.x ?? 0) / zoom, (event.y ?? 0) / zoom];
  if (isBusy() || event.kind === "leave") return leave();
  if (event.kind === "over") return hold(x, y);
  const [target] = targetAt(x, y);
  leave();
  if (event.paths.length) replacing(event.paths.length === 2 ? "both" : target, () => void send({ command: "open", paths: event.paths, target }));
}

/** The same in a browser, which hands over the files themselves. */
export function listenToDrops() {
  const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes("Files");
  const onOver = (event: DragEvent) => {
    if (!hasFiles(event) || isBusy()) return;
    event.preventDefault();
    hold(event.clientX, event.clientY);
  };
  const onLeave = (event: DragEvent) => event.relatedTarget === null && leave();
  const onDrop = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    // Or the browser would go to the file.
    event.preventDefault();
    if (isBusy()) return;
    const [target] = targetAt(event.clientX, event.clientY);
    leave();
    void openFiles([...event.dataTransfer!.files], target);
  };
  addEventListener("dragover", onOver);
  addEventListener("dragleave", onLeave);
  addEventListener("drop", onDrop);
  return () => {
    removeEventListener("dragover", onOver);
    removeEventListener("dragleave", onLeave);
    removeEventListener("drop", onDrop);
  };
}
