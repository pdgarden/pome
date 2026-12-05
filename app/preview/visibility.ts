/**
 * What is near the viewport (EDITOR_SPEC §13.1 "Lazy work by visibility"):
 * one `IntersectionObserver` on the top-level blocks, with a margin of one
 * screen above and below. The highlight, math and Mermaid queues ask
 * `near(node)` to do visible blocks first, the rest afterwards.
 */
import type { Feature, Page } from './page';

export class Visibility implements Feature {
  private page!: Page;
  private observer: IntersectionObserver | null = null;
  /** Blocks observed, and whether they are in the band (`undefined`: not reported yet). */
  private readonly state = new Map<Element, boolean | undefined>();

  init(page: Page): void {
    this.page = page;
    if (typeof IntersectionObserver === 'undefined') return;
    this.observer = new IntersectionObserver((entries) => this.report(entries), {
      root: page.doc,
      rootMargin: '100% 0px 100% 0px',
    });
  }

  blocksInserted(elements: Element[]): void {
    for (const el of elements) {
      // Not measured here: that would force a layout on the typing path.
      this.state.set(el, undefined);
      this.observer?.observe(el);
    }
  }

  rendered(): void {
    const article = this.page.article;
    // Blocks removed by the diff: stop observing them.
    if (this.state.size > article.childElementCount)
      for (const el of this.state.keys())
        if (el.parentElement !== article) {
          this.observer?.unobserve(el);
          this.state.delete(el);
        }
  }

  /**
   * True when `node`'s top-level block is within a screen of the viewport.
   * Before the observer's first report on a block, its position is measured.
   */
  near(node: Element): boolean {
    const block = this.blockOf(node);
    if (!block) return false;
    return this.state.get(block) ?? this.guess(block);
  }

  /** The top-level block holding `node` (a child of the article), or `null`. */
  blockOf(node: Node): Element | null {
    const article = this.page.article;
    let n: Node | null = node;
    while (n && n.parentNode !== article) n = n.parentNode;
    return n instanceof Element ? n : null;
  }

  private guess(el: Element): boolean {
    const win = this.page.doc.defaultView;
    if (!win) return true;
    const r = el.getBoundingClientRect();
    const h = win.innerHeight;
    return r.bottom >= -h && r.top <= 2 * h;
  }

  /** Observer reports; the queues read the new state at their next slice. */
  private report(entries: IntersectionObserverEntry[]): void {
    for (const e of entries)
      if (this.state.has(e.target)) this.state.set(e.target, e.isIntersecting);
  }
}

/**
 * Orders a queue: items whose block is near the viewport first, the others
 * after, each group keeping its order (stable partition).
 */
export function nearFirst<T>(items: T[], near: (item: T) => boolean): T[] {
  const a: T[] = [];
  const b: T[] = [];
  for (const it of items) (near(it) ? a : b).push(it);
  return a.length && b.length ? a.concat(b) : items;
}
