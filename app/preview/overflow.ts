/**
 * Marks the code blocks and tables whose content doesn't fit (`overflows`):
 * only those offer Wrap and Expand (RENDERING_SPEC §7, §8). Checked once per
 * frame, for the boxes just inserted, or for all of them after a layout
 * change (the page's `ResizeObserver`) or a mode change, never on a plain
 * scroll. All sizes are read first, then the classes written (one layout).
 */
import type { Feature, Page } from './page';

/** The element of a box that scrolls horizontally. */
export function scrollerOf(box: Element): Element | null {
  return box.querySelector(':scope > pre, :scope > .table-wrap');
}

/** Wrap / wide boxes keep their mark (their buttons stay offered). */
const settled = (box: Element): boolean =>
  box.classList.contains('wrap') || box.classList.contains('wide');

export class Overflow implements Feature {
  private page!: Page;
  /** Boxes set up by the code / table features (raw HTML may forge the classes). */
  private readonly known = new WeakSet<Element>();
  private readonly dirty = new Set<Element>();
  private all = false;
  /** Boxes measured by the last check (tests). */
  measured = 0;

  init(page: Page): void {
    this.page = page;
  }

  /** A new box: checked at the next frame. */
  watch(box: Element): void {
    this.known.add(box);
    this.dirty.add(box);
    this.page.requestFrame();
  }

  /** Every box: checked at the next frame (mode change). */
  markAll(): void {
    this.all = true;
    // Widths changed: the minimap redraws too.
    this.page.relayout();
  }

  layoutChanged(): void {
    this.all = true;
  }

  scrolled(): void {
    if (!this.all && !this.dirty.size) {
      this.measured = 0;
      return;
    }
    const boxes = this.all
      ? [...this.page.article.querySelectorAll(':is(.code, .table)')].filter((b) =>
          this.known.has(b),
        )
      : [...this.dirty].filter((b) => b.isConnected);
    this.all = false;
    this.dirty.clear();
    const marks = boxes
      .filter((b) => !settled(b))
      .map((b) => {
        const s = scrollerOf(b);
        return [b, s !== null && s.scrollWidth > s.clientWidth] as const;
      });
    this.measured = marks.length;
    for (const [b, on] of marks) b.classList.toggle('overflows', on);
  }
}
