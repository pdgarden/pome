/**
 * Which render blocks Rich draws (RICH_SPEC §2, §5 "Replaced blocks"), and
 * where they are in the current text. Pure.
 *
 * A render saw some text `T`; the document may have changed since. A block
 * is placed only where the current text holds the very same lines (the
 * same-source rule): blocks before the first difference keep their offsets,
 * blocks after the last one shift by the length difference, blocks in
 * between are dropped (styled source until the next render).
 */
import type { Block } from '../bridge';

/** What a replaced block is drawn as. */
export type RichKind = 'math' | 'mermaid' | 'table' | 'html' | 'meta';

export interface PlacedBlock {
  /** Start of the block's first line, end of its last line (current text). */
  from: number;
  to: number;
  kind: RichKind;
  /** The render's content key (same key = same HTML). */
  key: string;
  /** Sanitized HTML of the render (ammonia): the only HTML Rich ever inserts. */
  html: string;
}

/**
 * The kind of a render block from its source's first line and its HTML, or
 * `null` (drawn from the Lezer tree, not replaced). The source decides raw
 * HTML first: an HTML block's classes are the document's (`class="math"` can
 * be forged), so it is drawn as HTML whatever it claims to be.
 */
export function kindOf(firstLine: string, html: string, line: number): RichKind | null {
  const lead = firstLine.replace(/^ {0,3}/, '');
  if (
    line === 1 &&
    /^(---|\+\+\+)[ \t]*$/.test(firstLine) &&
    /^<(details|pre) class="front-matter/.test(html)
  )
    return 'meta';
  if (lead.startsWith('<')) return 'html';
  if (/^<div class="math"/.test(html) && /^(\$\$|```|~~~)/.test(lead)) return 'math';
  if (/^<div class="mermaid"/.test(html) && /^(```|~~~)/.test(lead)) return 'mermaid';
  if (/^<div class="table"/.test(html) && lead.includes('|')) return 'table';
  return null;
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return starts;
}

/** Length of the common prefix, and of the common suffix not overlapping it. */
export function commonEnds(a: string, b: string): [prefix: number, suffix: number] {
  const n = Math.min(a.length, b.length);
  let p = 0;
  while (p < n && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  let s = 0;
  while (s < n - p && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++;
  return [p, s];
}

/**
 * The replaced blocks of a render of `rendered`, placed in `current` (the
 * text now). Blocks whose lines changed since are left out.
 */
export function placeBlocks(
  rendered: string,
  blocks: readonly Block[],
  current: string,
): PlacedBlock[] {
  const starts = lineStarts(rendered);
  const same = rendered === current;
  const [prefix, suffix] = same ? [rendered.length, 0] : commonEnds(rendered, current);
  const shift = current.length - rendered.length;
  const out: PlacedBlock[] = [];
  for (const b of blocks) {
    const a = starts[b.line - 1];
    if (a === undefined || b.end < b.line) continue;
    const next = starts[b.end];
    const z = next === undefined ? rendered.length : next - 1;
    const kind = kindOf(
      rendered.slice(a, (starts[b.line] ?? rendered.length + 1) - 1),
      b.html,
      b.line,
    );
    if (!kind) continue;
    let from: number;
    if (same) from = a;
    // The whole block and the line break after it are unchanged…
    else if (z < prefix || (z === prefix && z === rendered.length && z === current.length))
      from = a;
    // …or the line break before it and the whole block.
    else if (a > 0 && a - 1 >= rendered.length - suffix) from = a + shift;
    else continue;
    out.push({ from, to: from + (z - a), kind, key: b.key, html: b.html });
  }
  return out;
}
