/**
 * "Reveal in preview" (EDITOR_SPEC §9): scrolls the preview so the element
 * holding the editor cursor's line (the cursor marker's target) is near the
 * top third of the view, and flashes it (an accent background fading out;
 * with reduced motion, a static outline for the same time).
 */
import { adjustScroll } from './anchor';
import { blockHolding, markerTarget } from './cursor-marker';
import type { Feature, Page } from './page';
import type { BlockPosition } from './positions';

/** Flash duration, ms (matches `preview.css`). */
export const FLASH_MS = 600;
const FLASH = 'pome-flash';

/**
 * The element to reveal for `line`: the marker's target (list item, table
 * row, nested paragraph, else the block); for a line between blocks, the
 * next block (the last one after the end). `null` on an empty page.
 */
export function revealTarget(table: readonly BlockPosition[], line: number): Element | null {
  const holding = blockHolding(table, line);
  if (holding) return markerTarget(holding.el, line);
  const next = table.find((b) => b.line > 0 && b.line >= line);
  return (next ?? table.findLast((b) => b.line > 0))?.el ?? null;
}

/** `scrollTop` putting an element whose page top is `top` at a third of the view. */
export function revealScrollTop(top: number, view: { height: number; max: number }): number {
  return Math.min(Math.max(top - view.height / 3, 0), view.max);
}

export class Reveal implements Feature {
  private page!: Page;
  private flashed: Element | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  init(page: Page): void {
    this.page = page;
  }

  reveal(line: number): void {
    const page = this.page;
    const el = revealTarget(page.positions.get(), line);
    if (!el) return;
    const s = page.scroller;
    const top = el.getBoundingClientRect().top + s.scrollTop;
    // Not a user scroll: the editor doesn't follow it (§9).
    adjustScroll(s, revealScrollTop(top, page.viewport()));
    this.flash(el);
  }

  private flash(el: Element): void {
    this.flashed?.classList.remove(FLASH);
    clearTimeout(this.timer);
    // Restart the animation on the same element.
    void (el as HTMLElement).offsetWidth;
    el.classList.add(FLASH);
    this.flashed = el;
    this.timer = setTimeout(() => {
      el.classList.remove(FLASH);
      this.flashed = null;
    }, FLASH_MS);
  }
}
