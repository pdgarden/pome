/**
 * Keyed DOM diff of the preview (EDITOR_SPEC §8): each render is a list of
 * top-level blocks `{ key, line, end, html }` (see `pome-render`'s `Block`);
 * the container's children are matched against it by key.
 *
 * - Kept blocks stay the same DOM nodes; only their `data-src-*` change. Equal
 *   keys mean equal HTML with equal positions *relative to the block*, so the
 *   inner `data-src-*` are shifted by the block's line delta.
 * - New blocks are parsed (in one inert `<template>`) and inserted; blocks
 *   that are gone are removed.
 * - Matching: common prefix and suffix, then the middle by key (duplicate
 *   keys matched in order), keeping the longest increasing run of old
 *   positions in place (LIS, O(n log n)) and moving the other matched nodes.
 *   Same result as a longest common subsequence on typical edits, without the
 *   O(n²) on a big paste.
 */
import type { Block } from '../src/bridge';

export interface DiffStats {
  kept: number;
  inserted: number;
  removed: number;
  /** True when the whole content was rebuilt (first render, reset, error). */
  rebuilt: boolean;
}

/** Called on a parsed fragment of new blocks before it enters the page. */
export type Prepare = (root: DocumentFragment) => void;

interface Entry {
  key: string;
  line: number;
  end: number;
  el: Element;
}

/** `xs[i]`, checked: a bad index is a bug, and throwing makes `apply` rebuild. */
function at<T>(xs: readonly T[], i: number): T {
  const v = xs[i];
  if (v === undefined) throw new RangeError(`index ${i} out of ${xs.length}`);
  return v;
}

const LINE = 'data-src-line';
const END = 'data-src-end';

function shiftInner(el: Element, delta: number): void {
  for (const inner of el.querySelectorAll(`[${LINE}]`)) {
    inner.setAttribute(LINE, String(Number(inner.getAttribute(LINE)) + delta));
    const end = inner.getAttribute(END);
    if (end !== null) inner.setAttribute(END, String(Number(end) + delta));
  }
}

function setPositions(el: Element, line: number, end: number): void {
  el.setAttribute(LINE, String(line));
  el.setAttribute(END, String(end));
}

/** Updates a kept block's positions from `old` to `b`. */
function move(e: Entry, b: Block): void {
  if (e.line !== b.line) {
    shiftInner(e.el, b.line - e.line);
    setPositions(e.el, b.line, b.end);
  } else if (e.end !== b.end) {
    e.el.setAttribute(END, String(b.end));
  }
}

/**
 * Parses blocks into elements, one per block. Batched in one template; if a
 * block doesn't parse to exactly one element there (malformed HTML can't come
 * from `pome-render`, but never trust it), each block is parsed alone and
 * wrapped in a `<div>` when needed.
 */
function parse(doc: Document, blocks: Block[], prepare: Prepare): Element[] {
  if (blocks.length === 0) return [];
  const tpl = doc.createElement('template');
  tpl.innerHTML = blocks.map((b) => b.html).join('');
  let els = Array.from(tpl.content.children);
  if (els.length !== blocks.length || tpl.content.childNodes.length !== blocks.length) {
    els = blocks.map((b) => {
      const one = doc.createElement('template');
      one.innerHTML = b.html;
      const c = one.content;
      if (c.childNodes.length === 1 && c.firstElementChild) return c.firstElementChild;
      const div = doc.createElement('div');
      div.append(c);
      return div;
    });
    const frag = doc.createDocumentFragment();
    frag.append(...els);
    prepare(frag);
  } else {
    prepare(tpl.content);
  }
  els.forEach((el, i) => {
    const b = at(blocks, i);
    setPositions(el, b.line, b.end);
  });
  return els;
}

/**
 * Indices (into `seq`) of a longest strictly increasing subsequence of the
 * values `>= 0` (`-1` = unmatched, skipped).
 */
export function longestIncreasing(seq: readonly number[]): Set<number> {
  const tails: number[] = []; // index in seq of the smallest tail of each length
  const prev = new Array<number>(seq.length).fill(-1);
  for (let i = 0; i < seq.length; i++) {
    const v = at(seq, i);
    if (v < 0) continue;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (at(seq, at(tails, mid)) < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = at(tails, lo - 1);
    tails[lo] = i;
  }
  const out = new Set<number>();
  for (let i = tails.length ? at(tails, tails.length - 1) : -1; i >= 0; i = at(prev, i)) out.add(i);
  return out;
}

/** The preview content, as a keyed list of top-level blocks. */
export class BlockList {
  private entries: Entry[] = [];
  /** No diff state: the next `apply` rebuilds everything. */
  private fresh = true;
  /**
   * The top-level elements the last `apply` inserted (parsed from new
   * blocks), in document order: what the preview features hook on.
   */
  inserted: Element[] = [];

  constructor(private readonly container: Element) {}

  /** The next `apply` rebuilds everything (e.g. the resource folder changed). */
  reset(): void {
    this.fresh = true;
  }

  /** Top-level elements in order, as of the last `apply`. */
  elements(): Element[] {
    return this.entries.map((e) => e.el);
  }

  /** Makes the container show `blocks`, touching only what changed. */
  apply(blocks: Block[], prepare: Prepare): DiffStats {
    if (this.fresh) return this.rebuild(blocks, prepare);
    try {
      return this.patch(blocks, prepare);
    } catch (error) {
      console.error('preview diff failed, rebuilding:', error);
      return this.rebuild(blocks, prepare);
    }
  }

  private rebuild(blocks: Block[], prepare: Prepare): DiffStats {
    const removed = this.container.childElementCount;
    const els = parse(this.container.ownerDocument, blocks, prepare);
    this.container.replaceChildren(...els);
    this.inserted = els;
    this.entries = blocks.map((b, i) => ({ key: b.key, line: b.line, end: b.end, el: at(els, i) }));
    this.fresh = false;
    return { kept: 0, inserted: els.length, removed, rebuilt: true };
  }

  private patch(blocks: Block[], prepare: Prepare): DiffStats {
    const old = this.entries;
    const next: Entry[] = new Array<Entry>(blocks.length);
    const keep = (e: Entry, j: number): void => {
      const b = at(blocks, j);
      move(e, b);
      next[j] = { key: b.key, line: b.line, end: b.end, el: e.el };
    };

    // Common prefix and suffix.
    let start = 0;
    while (
      start < old.length &&
      start < blocks.length &&
      at(old, start).key === at(blocks, start).key
    ) {
      keep(at(old, start), start);
      start++;
    }
    let oldEnd = old.length;
    let newEnd = blocks.length;
    while (
      oldEnd > start &&
      newEnd > start &&
      at(old, oldEnd - 1).key === at(blocks, newEnd - 1).key
    ) {
      keep(at(old, --oldEnd), --newEnd);
    }

    // Middle: match by key, in order for duplicates.
    const byKey = new Map<string, number[]>();
    for (let i = oldEnd - 1; i >= start; i--) {
      const k = at(old, i).key;
      const q = byKey.get(k);
      if (q) q.push(i);
      else byKey.set(k, [i]);
    }
    const matched: number[] = []; // per new middle index: old index or -1
    for (let j = start; j < newEnd; j++) matched.push(byKey.get(at(blocks, j).key)?.pop() ?? -1);
    const stay = longestIncreasing(matched);

    // Remove the old blocks that aren't matched.
    const used = new Set(matched);
    let removed = 0;
    for (let i = start; i < oldEnd; i++) {
      if (!used.has(i)) {
        at(old, i).el.remove();
        removed++;
      }
    }

    // Parse the new blocks in one go.
    const fresh: Block[] = [];
    for (let j = start; j < newEnd; j++) if (at(matched, j - start) < 0) fresh.push(at(blocks, j));
    const els = parse(this.container.ownerDocument, fresh, prepare);

    // Place the middle, right to left, before the first suffix block.
    let anchor: Element | null = newEnd < blocks.length ? at(next, newEnd).el : null;
    let f = els.length;
    for (let j = newEnd - 1; j >= start; j--) {
      const m = at(matched, j - start);
      let el: Element;
      if (m >= 0) {
        keep(at(old, m), j);
        el = at(old, m).el;
        if (!stay.has(j - start)) this.container.insertBefore(el, anchor);
      } else {
        el = at(els, --f);
        const b = at(blocks, j);
        next[j] = { key: b.key, line: b.line, end: b.end, el };
        this.container.insertBefore(el, anchor);
      }
      anchor = el;
    }

    this.entries = next;
    this.inserted = els;
    return {
      kept: blocks.length - fresh.length,
      inserted: fresh.length,
      removed,
      rebuilt: false,
    };
  }
}
