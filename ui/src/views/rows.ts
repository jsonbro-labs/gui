/** Rows of a list of any length, fetched in blocks as they come on view. */
import { useCallback, useMemo, useReducer, useRef } from "react";
import type { RowsReply } from "../protocol";
import { message, toast } from "../store";

const BLOCK = 128;

interface Cache<Row> {
  blocks: Map<number, Row[]>;
  asked: Set<number>;
  /** What was there before, which stays on view until the new rows are in. */
  before: Map<number, Row[]>;
}

/** `rev` is the version of the list. Rows of another one are of no use. */
export function useRows<Row>(rev: number, fetch: (start: number, end: number) => Promise<RowsReply<Row>>) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const last = useRef<Cache<Row> | null>(null);
  const cache = useMemo<Cache<Row>>(() => {
    const before = last.current;
    const kept = before && (before.blocks.size ? before.blocks : before.before);
    return { blocks: new Map(), asked: new Set(), before: kept ?? new Map() };
    // Another list is another cache.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev]);
  last.current = cache;
  const fetchRef = useRef(fetch);
  fetchRef.current = fetch;

  const need = useCallback(
    (start: number, end: number) => {
      for (let block = Math.floor(start / BLOCK); block * BLOCK < end; block++) {
        if (cache.asked.has(block)) continue;
        cache.asked.add(block);
        fetchRef.current(block * BLOCK, (block + 1) * BLOCK).then(
          (reply) => {
            // The state with the newer version is on its way, and asks again.
            if (reply.rev !== rev) return void cache.asked.delete(block);
            cache.blocks.set(block, reply.rows);
            if (last.current === cache) redraw();
          },
          (error) => {
            cache.asked.delete(block);
            toast(message(error), true);
          },
        );
      }
    },
    [cache, rev],
  );
  const row = (index: number): Row | undefined => {
    const block = Math.floor(index / BLOCK);
    return (cache.blocks.get(block) ?? cache.before.get(block))?.[index % BLOCK];
  };
  return { need, row };
}
