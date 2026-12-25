/** Everything about the selected value. */
import { useEffect, useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { Button, IconButton } from "../ds/Button";
import { count, number } from "../format";
import type { NodeReply, ViewState } from "../protocol";
import { copy, message, read, send, toast } from "../store";
import { KIND_ICONS } from "./TreeRows";

/** What else a value can be read as. Only what is almost certainly meant. */
function meaning(node: NodeReply): [string, string] | null {
  const { kind, text } = node;
  if (kind === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(text) && !Number.isNaN(Date.parse(text))) return ["Local time", time(Date.parse(text))];
  // Seconds or milliseconds of the years 2001 to 2100.
  if (kind === "number" && /^\d{10}$|^\d{13}$/.test(text)) {
    const at = text.length === 10 ? Number(text) * 1000 : Number(text);
    if (at > 978e9 && at < 4102e9) return ["As a time", time(at)];
  }
  if (kind === "string" && /^#[0-9a-f]{6}$/i.test(text)) return ["Color", text];
  return null;
}
const time = (at: number) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" }).format(at);
const isJson = (node: NodeReply) => node.kind === "string" && /^\s*[[{][^]*[\]}]\s*$/.test(node.text) && node.text.length > 2;

export function Inspector({ state, id }: { state: ViewState; id: number }) {
  const [node, setNode] = useState<NodeReply | null>(null);
  useEffect(() => {
    let isLate = false;
    read<NodeReply | null>({ command: "node", view: "tree" }).then(
      (reply) => !isLate && setNode(reply),
      (error) => toast(message(error), true),
    );
    return () => void (isLate = true);
  }, [id, state.line]);
  const Icon = node && KIND_ICONS[node.kind];
  const more = node && meaning(node);
  const isContainer = node?.kind === "object" || node?.kind === "array";
  return (
    <section className="pane inspector" aria-label="Selected value">
      <header className="pane-head">
        <h2>Selected value</h2>
      </header>
      {node && Icon && (
        <div className="pane-body scroll">
          <dl>
            <dt>Type</dt>
            <dd>
              <Icon size={13} aria-hidden className={`t-${node.kind}`} /> {node.kind}
            </dd>
            <dt>Path</dt>
            <dd className="copyable">
              <code>{node.path}</code>
              <IconButton Icon={Copy} name="Copy the path" size={13} onClick={() => void copy("path", "tree", "the path")} />
            </dd>
            {isContainer && (
              <>
                <dt>Holds</dt>
                <dd>{node.kind === "array" ? count(node.count, "item") : count(node.count, "property", "properties")}</dd>
              </>
            )}
            {node.kind === "string" && (
              <>
                <dt>Length</dt>
                <dd>{count(node.units - 2, "character")}</dd>
              </>
            )}
            {more && (
              <>
                <dt>{more[0]}</dt>
                <dd>
                  {more[0] === "Color" && <span className="color" style={{ background: more[1] }} />}
                  {more[1]}
                </dd>
              </>
            )}
          </dl>
          <div className="value-head">
            <h3>Value</h3>
            <span className="spacer" />
            {isJson(node) && (
              <Button
                small
                look="ghost"
                Icon={ExternalLink}
                tip="This text is JSON itself"
                onClick={() => void send({ command: "openText", name: `${node.path} as JSON`, text: node.text, target: "document" })}
              >
                Open as JSON
              </Button>
            )}
            <IconButton Icon={Copy} name="Copy the value" size={13} onClick={() => void copy("text", "tree", "the value")} />
          </div>
          <pre tabIndex={0} aria-label="Value" className={isContainer ? undefined : `t-${node.kind}`}>
            {node.text}
          </pre>
          {node.units > node.text.length + 1000 && <p className="hint">The first {number(node.text.length)} characters. Copying takes all of it.</p>}
        </div>
      )}
    </section>
  );
}
