/**
 * Scroll anchoring across a re-render (EDITOR_SPEC §8): the block at the top
 * of the view keeps its offset, so edits above it don't make the preview
 * jump. Done by hand: WebKit has no `overflow-anchor`.
 */

export interface Anchor {
  /** Top-level blocks before the render, in order. */
  blocks: Element[];
  /** Index of the anchor block in `blocks`. */
  index: number;
  /** Its top, relative to the viewport, before the render. */
  top: number;
}

/**
 * The first block whose bottom is below the top of the viewport (binary
 * search: blocks are in vertical order). `null` when there are no blocks.
 */
export function captureAnchor(blocks: Element[]): Anchor | null {
  const top = (i: number) => blocks[i]?.getBoundingClientRect();
  let lo = 0;
  let hi = blocks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((top(mid)?.bottom ?? 0) > 0) hi = mid;
    else lo = mid + 1;
  }
  const rect = top(lo);
  return rect ? { blocks, index: lo, top: rect.top } : null;
}

/**
 * The anchor block if it is still in the page, else the nearest surviving
 * block before it; `null` when none survived.
 */
export function anchorTarget(a: Anchor): Element | null {
  for (let i = a.index; i >= 0; i--) {
    const el = a.blocks[i];
    if (el?.isConnected) return el;
  }
  return null;
}

/** Scrolls so the anchor's block (or its stand-in) is back at its old offset. */
export function restoreAnchor(a: Anchor, scroller: Element): void {
  const el = anchorTarget(a);
  if (!el) return;
  const delta = el.getBoundingClientRect().top - a.top;
  if (delta !== 0) adjustScroll(scroller, scroller.scrollTop + delta);
}

/**
 * Scrolls without animation: the page has `scroll-behavior: smooth`
 * (RENDERING_SPEC §2), which would also animate a plain `scrollTop`
 * assignment and make re-renders visibly slide.
 */
export function scrollInstantly(scroller: Element, top: number): void {
  try {
    scroller.scrollTo({ top, behavior: 'instant' });
    return;
  } catch {
    // An older WebKit without `instant` (TypeError): plain assignment below.
  }
  const style = (scroller.ownerDocument?.documentElement as HTMLElement | undefined)?.style;
  if (!style) {
    scroller.scrollTop = top;
    return;
  }
  // Changing the root's inline style restyles the whole page: fallback only.
  const before = style.scrollBehavior;
  style.scrollBehavior = 'auto';
  scroller.scrollTop = top;
  style.scrollBehavior = before;
}

/** Position of each scroller's last `adjustScroll` (scroll sync, §9). */
const programmatic = new WeakMap<Element, number>();

/**
 * `scrollInstantly` for a scroll the user didn't ask for (an anchor
 * correction, a scroll sync follower scroll, a remembered position): its
 * scroll event is not a user scroll, so the editor doesn't follow it (§9).
 * Find, the minimap and heading jumps use `scrollInstantly`: they drive.
 */
export function adjustScroll(scroller: Element, top: number): void {
  scrollInstantly(scroller, top);
  // Read back (clamped, rounded): the position its scroll event will show.
  programmatic.set(scroller, scroller.scrollTop);
}

/**
 * For a scroll event: `true` if the scroller is where our last
 * `adjustScroll` put it, not moved by the user. Any other position forgets it.
 */
export function isProgrammaticScroll(scroller: Element): boolean {
  const expected = programmatic.get(scroller);
  if (expected === undefined) return false;
  if (Math.abs(scroller.scrollTop - expected) < 1) return true;
  programmatic.delete(scroller);
  return false;
}

function lines(el: Element): [number, number] {
  const line = Number(el.getAttribute('data-src-line'));
  const end = Number(el.getAttribute('data-src-end') ?? line);
  return [line, Math.max(end, line)];
}

/**
 * Source line at the top of the viewport (fractional: how far into its
 * block), to remember the preview scroll per file (§11). `null` when there
 * are no blocks.
 */
export function topSourceLine(blocks: Element[]): number | null {
  const a = captureAnchor(blocks);
  const el = a && blocks[a.index];
  if (!el) return null;
  const [line, end] = lines(el);
  const rect = el.getBoundingClientRect();
  const f = rect.height > 0 ? Math.min(Math.max(-rect.top / rect.height, 0), 1) : 0;
  return line + f * (end - line);
}

/**
 * Scrolls so source line `target` (fractional) is at height `at` of the view
 * (0 = top, 1 = bottom).
 */
export function scrollToSourceLine(
  blocks: Element[],
  target: number,
  scroller: Element,
  at = 0,
): void {
  let el: Element | undefined;
  for (const b of blocks) {
    if (lines(b)[0] > target) break;
    el = b;
  }
  if (!el) return;
  const [line, end] = lines(el);
  const rect = el.getBoundingClientRect();
  const f = end > line ? Math.min(Math.max((target - line) / (end - line), 0), 1) : 0;
  const offset = at * scroller.clientHeight;
  adjustScroll(scroller, scroller.scrollTop + rect.top + f * rect.height - offset);
}
