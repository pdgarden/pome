/**
 * Find in page (RENDERING_SPEC §15): `/`, `Mod+F` or the toolbar button open
 * a small panel; case-insensitive substring search over the rendered text
 * (UI, diagrams and front matter excluded), at most 5 000 matches, shown with
 * the CSS Custom Highlight API (fallback: the selection for the current one).
 *
 * The query survives re-renders (EDITOR_SPEC §8): matches are recomputed after
 * each diff and after later changes inside blocks (highlighting, formulas),
 * and the current match stays where it was. Ranges are live: when its block
 * is replaced, the old current range collapses where the block was, so the
 * new current match is the first one from there.
 */
import { HistoryCursor } from '../src/find-history';
import { scrollInstantly } from './anchor';
import { el, type Feature, type Page } from './page';

export const MAX_MATCHES = 5000;
export const FIND_DEBOUNCE_MS = 120;
/** Not searched: block toolbars, gutters, anchors, diagrams, front matter. */
export const FIND_SKIP = '.bar, .lnums, .hlink, .mermaid, .front-matter, .front-matter-raw';

/** Lowercases keeping one code unit per code unit, so offsets stay valid. */
export function foldCase(text: string): string {
  const lower = text.toLowerCase();
  if (lower.length === text.length) return lower;
  let out = '';
  for (const c of text) {
    const l = c.toLowerCase();
    out += l.length === c.length ? l : c;
  }
  return out;
}

/** The matches of `query` in the text of `root`, in document order. */
export function findRanges(
  root: Element,
  query: string,
  cap = MAX_MATCHES,
  skip = FIND_SKIP,
): Range[] {
  const needle = foldCase(query);
  const hits: Range[] = [];
  if (!needle) return hits;
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    // Rejecting an element skips its whole subtree.
    acceptNode: (n) =>
      n.nodeType === Node.TEXT_NODE
        ? NodeFilter.FILTER_ACCEPT
        : (n as Element).matches(skip)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP,
  });
  for (let n = walker.nextNode(); n && hits.length < cap; n = walker.nextNode()) {
    const text = n as Text;
    const t = foldCase(text.data);
    for (let i = t.indexOf(needle); i >= 0 && hits.length < cap;) {
      const r = doc.createRange();
      r.setStart(text, i);
      r.setEnd(text, i + needle.length);
      hits.push(r);
      i = t.indexOf(needle, i + needle.length);
    }
  }
  return hits;
}

/**
 * The first current match: the first one at or below the top of the view
 * (`top(i)` grows with `i`: binary search), else the first one.
 */
export function firstAtOrBelow(count: number, top: (i: number) => number): number {
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (top(mid) < 0) lo = mid + 1;
    else hi = mid;
  }
  return lo < count ? lo : 0;
}

/**
 * The current match after a recompute: the first new match starting at or
 * after the old current range (live, so it moved with the DOM), else the
 * last one; `-1` without matches.
 */
export function keptIndex(previous: Range | null, previousIndex: number, hits: Range[]): number {
  if (!hits.length) return -1;
  if (!previous?.startContainer.isConnected)
    return Math.min(Math.max(previousIndex, 0), hits.length - 1);
  let lo = 0;
  let hi = hits.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const cmp = (hits[mid] as Range).compareBoundaryPoints(Range.START_TO_START, previous);
    if (cmp < 0) lo = mid + 1;
    else hi = mid;
  }
  return Math.min(lo, hits.length - 1);
}

/** The view keeps this far from its edges for the current match (px). */
const EDGE_TOP = 60;
const EDGE_BOTTOM = 40;

interface HighlightLike {
  add(r: Range): void;
  clear(): void;
}

export interface FindOptions {
  /** The matches changed (minimap marks). */
  changed: () => void;
}

export class Find implements Feature {
  private page!: Page;
  private panel!: HTMLElement;
  private input!: HTMLInputElement;
  private count!: HTMLElement;
  private ranges: Range[] = [];
  private cur = -1;
  /** A typed query not searched yet. */
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private observer: MutationObserver | null = null;
  /**
   * All matches, and the current one; `null` without the Highlight API. Kept
   * and changed in place: WebKit repaints the ranges cleared from a highlight
   * (in part: `repaint`), not those of one replaced in, or deleted from, the
   * registry.
   */
  private marks: { hit: HighlightLike; cur: HighlightLike } | null = null;
  private paints = 0;
  /** `↑` / `↓` through the search history shared with the editor (EDITOR_SPEC §5.5). */
  private history: HistoryCursor | null = null;

  constructor(private readonly o: FindOptions) {}

  init(page: Page): void {
    this.page = page;
    const doc = page.doc;
    const win = doc.defaultView as (Window & typeof globalThis) | null;
    const registry = (win?.CSS as { highlights?: HighlightRegistry } | undefined)?.highlights;
    if (registry && typeof win?.Highlight === 'function') {
      const [hit, cur] = [new win.Highlight(), new win.Highlight()];
      // Same priority: the last one registered is drawn over the other.
      registry.set('mdv-hit', hit);
      registry.set('mdv-cur', cur);
      this.marks = { hit, cur };
    }
    this.input = el(doc, 'input', {
      type: 'text',
      placeholder: 'Find in page',
      spellcheck: false,
    });
    this.input.setAttribute('aria-label', 'Find in page');
    this.count = el(doc, 'span', { className: 'count' });
    this.count.setAttribute('aria-live', 'polite');
    const button = (label: string, title: string, run: () => void): HTMLButtonElement => {
      const b = el(doc, 'button', { type: 'button', innerHTML: label, title });
      b.setAttribute('aria-label', title);
      b.addEventListener('click', run);
      return b;
    };
    this.panel = el(
      doc,
      'div',
      { id: 'mdv-find', hidden: true },
      this.input,
      this.count,
      button('&uarr;', 'Previous (Shift+Enter)', () => this.step(-1)),
      button('&darr;', 'Next (Enter)', () => this.step(1)),
      button('&times;', 'Close (Esc)', () => this.close()),
    );
    this.panel.setAttribute('role', 'search');
    this.input.addEventListener('input', () => {
      this.history = null;
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => this.search(), FIND_DEBOUNCE_MS);
    });
    this.input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const plain = !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && plain) {
        e.preventDefault();
        this.browseHistory(e.key === 'ArrowUp' ? 'up' : 'down');
        return;
      }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      this.remember();
      if (this.searchTimer !== undefined || !this.ranges.length) this.search();
      else this.step(e.shiftKey ? -1 : 1);
    });
    doc.body.append(this.panel);
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  /** The matches, for the minimap. */
  get hits(): readonly Range[] {
    return this.ranges;
  }

  get current(): number {
    return this.cur;
  }

  open(): void {
    this.panel.hidden = false;
    this.input.focus();
    this.input.select();
    if (this.input.value && !this.ranges.length) this.search();
  }

  /** The query goes to the shared history (searched for: `Enter`, closing). */
  private remember(): void {
    if (this.input.value) this.page.app()?.addFindQuery(this.input.value);
  }

  private browseHistory(dir: 'up' | 'down'): void {
    const list = this.page.app()?.findHistory() ?? [];
    this.history ??= new HistoryCursor(list, this.input.value);
    const q = dir === 'up' ? this.history.up() : this.history.down();
    if (q === null) return;
    this.input.value = q;
    this.input.select();
    this.search();
  }

  close(): void {
    if (this.isOpen) this.remember();
    clearTimeout(this.searchTimer);
    this.searchTimer = undefined;
    clearTimeout(this.refreshTimer);
    const hadFocus = this.panel.contains(this.page.doc.activeElement);
    this.panel.hidden = true;
    this.setRanges([]);
    this.cur = -1;
    this.count.textContent = '';
    if (hadFocus) this.input.blur();
  }

  /** Searches the field's text now; the first current match is at / below the top. */
  search(): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = undefined;
    const start = performance.now();
    const ranges = findRanges(this.page.article, this.input.value);
    this.page.perfLog(
      `find · ${ranges.length} matches in ${(performance.now() - start).toFixed(1)} ms`,
    );
    this.setRanges(ranges);
    this.cur = ranges.length
      ? firstAtOrBelow(ranges.length, (i) => (ranges[i] as Range).getBoundingClientRect().top)
      : -1;
    if (this.cur >= 0) this.show(true);
    else this.count.textContent = this.input.value ? '0/0' : '';
  }

  step(d: 1 | -1): void {
    const n = this.ranges.length;
    if (!n) return;
    this.cur = (this.cur + d + n) % n;
    this.show(true);
  }

  rendered(): void {
    this.refresh();
    // The diff's own mutations are covered by this recompute.
    this.observer?.takeRecords();
  }

  /** Recomputes the matches of the open query, keeping the current one (no scroll). */
  refresh(): void {
    clearTimeout(this.refreshTimer);
    if (!this.isOpen || !this.input.value) return;
    const previous = this.ranges[this.cur] ?? null;
    const ranges = findRanges(this.page.article, this.input.value);
    this.cur = keptIndex(previous, this.cur, ranges);
    this.setRanges(ranges);
    if (this.cur >= 0) this.show(false);
    else this.count.textContent = '0/0';
  }

  private setRanges(ranges: Range[]): void {
    this.ranges = ranges;
    if (this.marks) {
      this.marks.cur.clear();
      this.marks.hit.clear();
      for (const r of ranges) this.marks.hit.add(r);
      this.repaint();
    }
    this.watch(ranges.length > 0 || (this.isOpen && this.input.value !== ''));
    this.o.changed();
  }

  /**
   * Repaints the document. WebKit draws a highlight as high as its line but
   * repaints only the text's own box when it goes: strips stayed above and
   * below the words. The position of a background image the article doesn't
   * have: a style change that draws nothing, without layout.
   */
  private repaint(): void {
    // A new value each time: two calls in one frame must not cancel out.
    this.paints = (this.paints + 1) % 1000;
    this.page.article.style.backgroundPosition = `${this.paints}px 0px`;
  }

  /**
   * While a query is open, changes made inside blocks after a render (code
   * highlighting, formulas, diagrams) recompute the matches too.
   */
  private watch(on: boolean): void {
    if (!on) {
      this.observer?.disconnect();
      this.observer = null;
      return;
    }
    if (this.observer || typeof MutationObserver === 'undefined') return;
    this.observer = new MutationObserver(() => {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = setTimeout(() => this.refresh(), FIND_DEBOUNCE_MS);
    });
    this.observer.observe(this.page.article, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  private show(reveal: boolean): void {
    const r = this.ranges[this.cur];
    if (!r) return;
    this.count.textContent = `${this.cur + 1}/${this.ranges.length}`;
    if (this.marks) {
      this.marks.cur.clear();
      this.marks.cur.add(r);
      this.repaint();
    } else if (reveal) {
      const sel = this.page.doc.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
    if (reveal) this.reveal(r);
  }

  /** Scrolls the match into view: at 1/3 of the height near the edges, and inside its scroll box. */
  private reveal(r: Range): void {
    const win = this.page.doc.defaultView;
    const vh = win?.innerHeight ?? 0;
    const b = r.getBoundingClientRect();
    if (b.top < EDGE_TOP || b.bottom > vh - EDGE_BOTTOM) {
      const s = this.page.scroller;
      scrollInstantly(s, s.scrollTop + b.top - vh / 3);
    }
    const box = r.startContainer.parentElement?.closest('.code > pre, .table-wrap');
    if (box) {
      const s = box.getBoundingClientRect();
      const m = r.getBoundingClientRect();
      if (m.left < s.left || m.right > s.right) box.scrollLeft += m.left - s.left - s.width / 3;
    }
  }
}
