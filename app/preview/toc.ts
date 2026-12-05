/**
 * Table of contents (RENDERING_SPEC §6): built from the h1–h3 of each render,
 * rebuilt only when that list changed. A fixed sidebar from 1300 px wide,
 * else at the top of the document, and only in Preview view: never in Split
 * (EDITOR_SPEC §6). `t` toggles it (the `preview.toc` setting).
 */
import type { Heading, PreviewPrefs, RenderInfo } from '../src/bridge';
import { el, type Feature, type Page } from './page';

/** The active link: last heading at most this far from the top (px). */
export const ACTIVE_TOP = 80;
/** Sidebar: recenter the active link when it gets this close to an edge (px). */
const EDGE = 48;
/** Sidebar breakpoint (RENDERING_SPEC §2). */
export const SIDEBAR_QUERY = '(min-width: 1300px)';

export interface TocNode {
  heading: Heading;
  children: TocNode[];
}

/** The headings the TOC lists. */
export function tocHeadings(headings: Heading[]): Heading[] {
  return headings.filter((h) => h.level >= 1 && h.level <= 3);
}

/**
 * Nests h1–h3 by level (a skipped level nests one step, as pandoc does);
 * h4–h6 are ignored.
 */
export function tocTree(headings: Heading[]): TocNode[] {
  const roots: TocNode[] = [];
  const stack: TocNode[] = [];
  for (const heading of tocHeadings(headings)) {
    const node: TocNode = { heading, children: [] };
    while (stack.length && (stack.at(-1)?.heading.level ?? 0) >= heading.level) stack.pop();
    (stack.at(-1)?.children ?? roots).push(node);
    stack.push(node);
  }
  return roots;
}

/** Equal signatures = same TOC (lines don't matter). */
export function tocSignature(headings: Heading[]): string {
  return tocHeadings(headings)
    .map((h) => `${h.level}\u0001${h.id}\u0001${h.text}`)
    .join('\u0002');
}

/**
 * Index of the last heading whose top is ≤ `threshold` (binary search: tops
 * grow with the index); `0` when none is, `-1` when there are no headings.
 */
export function activeIndex(
  count: number,
  top: (i: number) => number,
  threshold = ACTIVE_TOP,
): number {
  if (count === 0) return -1;
  let lo = 0;
  let hi = count; // first index with top > threshold
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (top(mid) <= threshold) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(lo - 1, 0);
}

export class Toc implements Feature {
  readonly nav: HTMLElement;
  private page!: Page;
  private list: HTMLUListElement | null = null;
  private signature: string | null = null;
  /** Links and their heading ids, in document order. */
  private links: HTMLAnchorElement[] = [];
  private ids: string[] = [];
  /** Heading elements of the current render and their links. */
  private tracked: (readonly [HTMLElement, HTMLAnchorElement])[] = [];
  private stale = false;
  private active: HTMLAnchorElement | null = null;
  private sidebar: MediaQueryList | null = null;
  /** Times the list was rebuilt (tests). */
  builds = 0;

  constructor(private readonly doc: Document) {
    this.nav = el(doc, 'nav', { id: 'TOC', hidden: true });
    this.nav.setAttribute('aria-label', 'Contents');
    this.nav.append(el(doc, 'h2', { textContent: 'Contents' }));
  }

  init(page: Page): void {
    this.page = page;
    page.article.before(this.nav);
    this.sidebar = this.doc.defaultView?.matchMedia(SIDEBAR_QUERY) ?? null;
    this.nav.addEventListener('click', (e) => {
      const a = (e.target as Element).closest('a');
      const id = a && this.ids[this.links.indexOf(a as HTMLAnchorElement)];
      if (!id) return;
      e.preventDefault();
      this.doc.getElementById(id)?.scrollIntoView();
      this.doc.defaultView?.history.replaceState(null, '', `#${id}`);
    });
  }

  rendered(info: RenderInfo): void {
    const sig = tocSignature(info.headings);
    if (sig !== this.signature) {
      this.signature = sig;
      this.build(tocTree(info.headings));
    }
    // Blocks are replaced on edits: the heading elements are found again
    // (by id, no walk over the document), lazily, only if the TOC shows.
    this.stale = true;
  }

  prefsChanged(prefs: PreviewPrefs): void {
    this.page.root.classList.toggle('no-toc', !prefs.toc);
  }

  /** Shown at all (sidebar, or at the top in Preview view). */
  get visible(): boolean {
    if (this.nav.hidden || !this.page.prefs.toc) return false;
    return this.page.view === 'preview' || Boolean(this.sidebar?.matches);
  }

  scrolled(): void {
    if (!this.visible) return;
    if (this.stale) {
      this.stale = false;
      this.tracked = this.ids.flatMap((id, i) => {
        const h = this.doc.getElementById(id);
        const a = this.links[i];
        return h && a ? [[h, a] as const] : [];
      });
    }
    const t = this.tracked;
    // Headings are top-level blocks: their tops come from the position table
    // (rebuilt only after layout changes), not from measuring on each scroll.
    const table = this.page.positions.get();
    const st = this.page.scroller.scrollTop;
    const top = (k: number): number => {
      const h = t[k]?.[0];
      if (!h) return 0;
      const e = table[this.page.positions.indexOf(h)];
      return e ? e.top - st : h.getBoundingClientRect().top;
    };
    const i = activeIndex(t.length, top);
    const a = t[i]?.[1] ?? null;
    if (a === this.active) return;
    this.active?.classList.remove('active');
    a?.classList.add('active');
    this.active = a;
    if (a && this.sidebar?.matches) this.reveal(a);
  }

  /** Keeps the active link visible in the sidebar (RENDERING_SPEC §6). */
  private reveal(a: HTMLElement): void {
    const r = a.getBoundingClientRect();
    const t = this.nav.getBoundingClientRect();
    if (r.top < t.top + EDGE || r.bottom > t.bottom - EDGE)
      this.nav.scrollTo({
        top: this.nav.scrollTop + r.top - t.top - t.height / 2,
        behavior: 'smooth',
      });
  }

  private build(tree: TocNode[]): void {
    this.builds++;
    this.links = [];
    this.ids = [];
    this.active = null;
    this.list?.remove();
    this.list = tree.length ? this.ul(tree) : null;
    if (this.list) this.nav.append(this.list);
    this.nav.hidden = !this.list;
  }

  private ul(nodes: TocNode[]): HTMLUListElement {
    const ul = this.doc.createElement('ul');
    for (const n of nodes) {
      const a = el(this.doc, 'a', { href: `#${n.heading.id}`, textContent: n.heading.text });
      this.links.push(a);
      this.ids.push(n.heading.id);
      const li = el(this.doc, 'li', {}, a);
      if (n.children.length) li.append(this.ul(n.children));
      ul.append(li);
    }
    return ul;
  }
}
