/** The input beside the formatted document, and what was repaired below. */
import type { ReactNode } from "react";
import { ClipboardPaste, FileJson2, FolderOpen, Sparkles } from "lucide-react";
import { Button } from "../ds/Button";
import { Empty } from "../ds/Empty";
import { Split } from "../ds/Split";
import { ACTIONS } from "../actions";
import { count } from "../format";
import { setPrefs, usePrefs } from "../prefs";
import type { DocumentState } from "../protocol";
import { openText, useStore } from "../store";
import { FoldTools } from "./FoldTools";
import { Pane } from "./Pane";
import { Path } from "./Path";
import { Repairs } from "./Repairs";
import { Search } from "./Search";
import { SourcePane } from "./SourcePane";
import { TextRows } from "./TextRows";

const EXAMPLE = `{
  // Copied from a log, so it is a little broken
  'order': "A-1042",
  customer: { name: "Ada", vip: True },
  "items": [
    {"sku": "KB-75", "qty": 1, "price": 129.90},
    {"sku": "MS-02", "qty": 2, "price": 39.5,},
  ],
  "note": undefined
`;

export function useSplit(name: string, standard: number) {
  const share = usePrefs((p) => p.splits[name] ?? standard);
  return { share, standard, onShare: (share: number) => setPrefs((p) => ({ splits: { ...p.splits, [name]: share } })) };
}

/** What to do while no document is open. */
export function Start({ children }: { children: ReactNode }) {
  return (
    <Empty
      Icon={FileJson2}
      title="No document yet"
      actions={
        <>
          <Button Icon={FolderOpen} look="primary" onClick={ACTIONS.open.run}>
            Open a file
          </Button>
          <Button Icon={ClipboardPaste} onClick={ACTIONS.paste.run}>
            Paste
          </Button>
          <Button Icon={Sparkles} look="ghost" onClick={() => openText("Example", EXAMPLE, "document")}>
            Try an example
          </Button>
        </>
      }
    >
      {children}
    </Empty>
  );
}

export function FormattedPane({ document, head }: { document: DocumentState; head?: ReactNode }) {
  const finding = useStore((s) => s.finding);
  const isVisual = useStore((s) => s.state?.mode === "visual");
  return (
    <Pane id="formatted" title="Formatted" head={head} size={count(document.text.lines, "line")} tools={<FoldTools view="text" />}>
      {finding && !isVisual && <Search />}
      <TextRows view="text" state={document.text} label="Formatted document" />
      <Path view="text" state={document.text} />
    </Pane>
  );
}

export function Format({ document }: { document: DocumentState | null }) {
  const maximized = useStore((s) => s.maximized);
  const repairsPanel = usePrefs((p) => p.repairsPanel);
  const beside = useSplit("format", 0.45);
  const below = useSplit("repairs", 0.76);
  const right = document ? (
    <FormattedPane document={document} />
  ) : (
    <Pane id="formatted" title="Formatted">
      <Start>Open a file, or paste or type into the input. Broken JSON is repaired, and each repair is listed.</Start>
    </Pane>
  );
  return (
    <Split down {...below} label="Height of the repairs">
      <Split {...beside} label="Width of the input">
        {maximized !== "formatted" && <SourcePane key="source" document={document} />}
        {maximized !== "source" && right}
      </Split>
      {!!document?.repairs && repairsPanel && !maximized && <Repairs document={document} />}
    </Split>
  );
}
