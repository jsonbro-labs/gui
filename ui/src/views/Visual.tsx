/** The document as a tree or a graph, with its text and the selected value beside it. */
import { ListTree, PanelLeft, PanelRight, Waypoints } from "lucide-react";
import { IconButton } from "../ds/Button";
import { Segmented } from "../ds/controls";
import { Split } from "../ds/Split";
import { count } from "../format";
import { type Picture, setPrefs, usePrefs } from "../prefs";
import type { DocumentState } from "../protocol";
import { useStore } from "../store";
import { FoldTools } from "./FoldTools";
import { FormattedPane, Start, useSplit } from "./Format";
import { Graph } from "./Graph";
import { Inspector } from "./Inspector";
import { Pane } from "./Pane";
import { Path } from "./Path";
import { Search } from "./Search";
import { SourcePane } from "./SourcePane";
import { TreeRows } from "./TreeRows";

export function Visual({ document }: { document: DocumentState | null }) {
  const { picture, sideText, sideSource, inspector } = usePrefs();
  const maximized = useStore((s) => s.maximized);
  const finding = useStore((s) => s.finding);
  const left = useSplit("visual", 0.32);
  const right = useSplit("inspector", 0.74);
  const shows = (id: string) => !maximized || maximized === id;
  const side = sideSource || !document ? "source" : "formatted";

  const main = (
    <Pane
      id="picture"
      title="Structure"
      drop="document"
      size={document ? count(document.nodes, "node") : undefined}
      tools={
        <>
          <Segmented<Picture>
            label="Structure"
            value={picture}
            onChange={(picture) => setPrefs({ picture })}
            options={[
              ["tree", "Tree", ListTree],
              ["graph", "Graph", Waypoints],
            ]}
          />
          <FoldTools view="tree" />
          <IconButton Icon={PanelLeft} name="Show the text" size={14} on={sideText} onClick={() => setPrefs({ sideText: !sideText })} />
          <IconButton Icon={PanelRight} name="Show the selected value" size={14} on={inspector} onClick={() => setPrefs({ inspector: !inspector })} />
        </>
      }
    >
      {document ? (
        <>
          {finding && <Search />}
          {picture === "tree" ? <TreeRows state={document.tree} /> : <Graph state={document.tree} id={document.id} />}
          <Path view="tree" state={document.tree} />
        </>
      ) : (
        <Start>Open a file to see it as a tree or a graph.</Start>
      )}
    </Pane>
  );
  const head = (
    <Segmented
      label="Text beside the structure"
      value={side}
      onChange={(next) => setPrefs({ sideSource: next === "source" })}
      options={[
        ["formatted", "Formatted"],
        ["source", "Input"],
      ]}
    />
  );
  const text =
    sideText && shows(side) && (sideSource || !document ? <SourcePane key="source" document={document} head={head} /> : <FormattedPane key="formatted" document={document} head={head} />);
  return (
    <Split {...left} label="Width of the text">
      {text}
      {shows("picture") && (
        <Split {...right} label="Width of the selected value">
          {main}
          {inspector && document && !maximized && <Inspector state={document.tree} id={document.id} />}
        </Split>
      )}
    </Split>
  );
}
