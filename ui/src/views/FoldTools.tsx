import { ChevronsDownUp, ChevronsUpDown, Layers } from "lucide-react";
import { IconButton } from "../ds/Button";
import { Menu } from "../ds/Menu";
import type { View } from "../protocol";
import { go } from "../store";

/** Opening and closing everything in a view, or down to a level. */
export function FoldTools({ view }: { view: View }) {
  return (
    <>
      <IconButton Icon={ChevronsUpDown} name="Expand everything" size={14} onClick={() => go(view, { to: "expandAll" })} />
      <IconButton Icon={ChevronsDownUp} name="Collapse everything" size={14} onClick={() => go(view, { to: "depth", by: 1 })} />
      <Menu
        label="Levels"
        className="icon-btn"
        tip="Expand to a level"
        items={[
          { name: "One level more", run: () => go(view, { to: "deeper" }) },
          { name: "One level less", run: () => go(view, { to: "shallower" }) },
          "line",
          ...[1, 2, 3, 4, 5].map((level) => ({ name: `Expand ${level} ${level === 1 ? "level" : "levels"}`, run: () => go(view, { to: "depth", by: level }) })),
        ]}
      >
        <Layers size={14} aria-hidden />
      </Menu>
    </>
  );
}
