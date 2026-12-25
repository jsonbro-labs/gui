/** Where the cards of the graph go. The same picture as in JSONBro for the terminal. */
import type { GraphCard, TreeRow } from "../protocol";

export const ROW = 22;
export const HEAD = 28;
/** Rows of a card that are on view at once. */
export const MAX_ROWS = 20;
const GAP = 64;
const SPACE = 14;
/** A card is centered on its children unless they are taller than this. Then it is next to
 * the first of them, or it would be far from everything. */
const MAX_CENTERED = 1400;

export interface Placed {
  card: GraphCard;
  x: number;
  y: number;
  width: number;
  height: number;
  /** The first row on view, when there are more than fit. */
  first: number;
}
export interface Link {
  from: [number, number];
  to: [number, number];
  line: number;
}
export interface Layout {
  cards: Placed[];
  links: Link[];
  /** For each line drawn as a row, its card and its place there. */
  places: Map<number, [card: number, row: number]>;
  /** The card of each open container. */
  cardOf: Map<number, number>;
  width: number;
  height: number;
}

/** The text a row takes room for, besides its icon. */
export const labelOf = (row: TreeRow) => row.key ?? (row.index === null ? "" : String(row.index));
const isLong = (card: GraphCard) => card.rows.length > MAX_ROWS;

/** Where the middle of a row is on its card. Of one that is not on view it is the edge
 * nearest to it. */
function rowAt({ card, first }: Placed, row: number) {
  if (!isLong(card)) return HEAD + row * ROW + ROW / 2;
  const place = Math.min(MAX_ROWS + 1, Math.max(0, row + 1 - first));
  return HEAD + place * ROW + ROW / 2;
}

/** `measure` says how wide a text is, and `firsts` which rows the user scrolled to. */
export function place(cards: GraphCard[], cursor: number, firsts: Map<number, number>, measure: (row: TreeRow) => number, title: (text: string) => number): Layout {
  const layout: Layout = { cards: [], links: [], places: new Map(), cardOf: new Map(), width: 0, height: 0 };
  const columns: number[] = [];
  cards.forEach((card, at) => {
    layout.cardOf.set(card.line, at);
    card.rows.forEach((row, place) => layout.places.set(row.line, [at, place]));
    const width = Math.ceil(Math.max(120, title(card.title), ...card.rows.map(measure)));
    const rows = isLong(card) ? MAX_ROWS + 2 : card.rows.length;
    const last = Math.max(0, card.rows.length - MAX_ROWS);
    let first = firsts.get(card.line);
    if (first === undefined) {
      const at = card.rows.findIndex((row) => row.line === cursor);
      first = at < 0 ? 0 : at - MAX_ROWS / 2;
    }
    layout.cards.push({ card, x: 0, y: 0, width, height: HEAD + rows * ROW + 6, first: Math.min(last, Math.max(0, first)) });
    columns[card.depth] = Math.max(columns[card.depth] ?? 0, width);
  });
  const left: number[] = [];
  columns.reduce((x, width, depth) => ((left[depth] = x), x + width + GAP), 0);
  const children = cards.map((card) =>
    card.rows.flatMap((row) => {
      const child = layout.cardOf.get(row.line);
      // A document of one value is a card with itself in it.
      return child === undefined || row.line === card.line ? [] : [child];
    }),
  );
  // Children come after their container, so going backwards they are done first.
  const below: number[] = [];
  const block: number[] = [];
  for (let at = cards.length - 1; at >= 0; at--) {
    const inside = children[at].reduce((sum, child) => sum + block[child] + SPACE, 0);
    below[at] = Math.max(0, inside - SPACE);
    block[at] = Math.max(layout.cards[at].height, below[at]);
  }
  const top: number[] = [0];
  layout.cards.forEach((placed, at) => {
    placed.x = left[placed.card.depth];
    placed.y = top[at] + (block[at] > MAX_CENTERED ? 0 : (block[at] - placed.height) / 2);
    let next = top[at] + (block[at] - below[at]) / 2;
    for (const child of children[at]) {
      top[child] = next;
      next += block[child] + SPACE;
    }
    layout.width = Math.max(layout.width, placed.x + placed.width);
    layout.height = Math.max(layout.height, placed.y + placed.height);
  });
  layout.cards.forEach((placed, at) => {
    for (const child of children[at]) {
      const { card, x, y } = layout.cards[child];
      const [, row] = layout.places.get(card.line)!;
      layout.links.push({ line: card.line, from: [placed.x + placed.width, placed.y + rowAt(placed, row)], to: [x, y + HEAD / 2] });
    }
  });
  return layout;
}

/** The part of the picture a line is drawn in. */
export function areaOf(layout: Layout, line: number) {
  const row = layout.places.get(line);
  if (row) {
    const placed = layout.cards[row[0]];
    return { x: placed.x, y: placed.y + rowAt(placed, row[1]) - ROW / 2, width: placed.width, height: ROW };
  }
  const card = layout.cards[layout.cardOf.get(line) ?? -1];
  return card && { x: card.x, y: card.y, width: card.width, height: HEAD };
}

/** The line of the row above or below, going on to the next card of the same depth. */
export function lineBeside(layout: Layout, line: number, by: number): number | undefined {
  const place = layout.places.get(line);
  if (!place) return by > 0 ? layout.cards[0]?.card.rows[Math.min(by, layout.cards[0].card.rows.length) - 1]?.line : undefined;
  let [at, row] = place;
  row += by;
  const { depth } = layout.cards[at].card;
  const step = Math.sign(by);
  for (;;) {
    const { rows } = layout.cards[at].card;
    if (rows[row]) return rows[row].line;
    let next = at + step;
    while (layout.cards[next] && layout.cards[next].card.depth !== depth) next += step;
    if (!layout.cards[next]) return rows[row < 0 ? 0 : rows.length - 1].line;
    if (step > 0) row -= rows.length;
    else row += layout.cards[next].card.rows.length;
    at = next;
  }
}
