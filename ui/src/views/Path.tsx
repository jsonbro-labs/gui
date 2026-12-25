/** Where the selected value is: the containers around it, and what to copy of it. */
import { ChevronRight, Copy } from "lucide-react";
import { Fragment } from "react";
import { Menu } from "../ds/Menu";
import { keyLabel } from "../keys";
import type { View, ViewState } from "../protocol";
import { copy, go } from "../store";

export function Path({ view, state }: { view: View; state: ViewState }) {
  return (
    <nav className="path" aria-label="Path of the selected value">
      <ol>
        {state.crumbs.map(({ label, line }, at) => (
          <Fragment key={line}>
            {at > 0 && <ChevronRight size={12} aria-hidden />}
            <li>
              <button type="button" aria-current={at === state.crumbs.length - 1 || undefined} onClick={() => go(view, { to: "line", by: line })}>
                {label}
              </button>
            </li>
          </Fragment>
        ))}
      </ol>
      <Menu
        label="Copy the selected value"
        className="icon-btn"
        tip="Copy the selected value"
        items={[
          { name: "Copy the path", hint: keyLabel("mod+shift+C"), run: () => void copy("path", view, "the path") },
          { name: "Copy the value", hint: keyLabel("mod+alt+C"), run: () => void copy("value", view, "the value") },
          { name: "Copy the name and the value", hint: keyLabel("mod+C"), run: () => void copy("subtree", view, "the name and the value") },
        ]}
      >
        <Copy size={13} aria-hidden />
      </Menu>
    </nav>
  );
}
