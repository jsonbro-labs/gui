// Keys as the platform names them: ⌘ and ⌥ on macOS, Ctrl and Alt elsewhere (a Linux
// keyboard has no ⌘, and its fonts often lack the glyph).

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** `"mod+K"`, `"alt+R"`, `"mod+shift+enter"` → the parts as this platform names them. */
export function keyParts(chord: string): string[] {
  return chord.split("+").map((part) => {
    switch (part.toLowerCase()) {
      case "mod":
        return isMac ? "⌘" : "Ctrl";
      case "alt":
        return isMac ? "⌥" : "Alt";
      case "shift":
        return isMac ? "⇧" : "Shift";
      case "enter":
        return "↩";
      case "esc":
        return "Esc";
      case "left":
        return "←";
      case "right":
        return "→";
      case "up":
        return "↑";
      case "down":
        return "↓";
      default:
        return part.length === 1 ? part.toUpperCase() : part;
    }
  });
}

/** One label for tooltips: `⌘K` on macOS, `Ctrl+K` elsewhere. */
export function keyLabel(chord: string): string {
  return keyParts(chord).join(isMac ? "" : "+");
}

/** Whether a key press is `"mod+shift+C"`. Letters go by their place on the keyboard,
 * because Option makes others of them on macOS. */
export function isChord(event: KeyboardEvent, chord: string): boolean {
  const parts = chord.toLowerCase().split("+");
  const key = parts.pop() || "+";
  const mod = isMac ? event.metaKey : event.ctrlKey;
  const other = isMac ? event.ctrlKey : event.metaKey;
  if (mod !== parts.includes("mod") || other || event.altKey !== parts.includes("alt")) return false;
  // "+" needs Shift on some keyboards and not on others.
  if (key === "=" && (event.key === "=" || event.key === "+")) return true;
  if (event.shiftKey !== parts.includes("shift")) return false;
  const typed = event.key.toLowerCase().replace("arrow", "");
  return typed === key || (event.altKey && event.code === `Key${key.toUpperCase()}`);
}
