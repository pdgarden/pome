/**
 * Footnote hover preview (RENDERING_SPEC §11): hovering a reference shows
 * the note in a popover below it, back links removed. Listeners are
 * delegated on the article (blocks come and go with each render); the note
 * is read from the page each time, so it is always the current one.
 *
 * Closed after a render that replaced its reference or its note (EDITOR_SPEC
 * §8 "During re-render"). The reference's `href` comes from the document: it
 * only ever resolves to a footnote `li` inside the article.
 */
import { el, type Feature, type Page } from './page';

export const HIDE_MS = 200;
const EDGE = 8;
const GAP = 6;

/** The note a reference points to, if it is a real footnote of the article. */
export function noteOf(ref: HTMLAnchorElement, article: Element): HTMLElement | null {
  const href = ref.getAttribute('href') ?? '';
  if (!href.startsWith('#')) return null;
  let id: string;
  try {
    id = decodeURIComponent(href.slice(1));
  } catch {
    return null;
  }
  const note = article.ownerDocument.getElementById(id);
  return note instanceof HTMLLIElement &&
    article.contains(note) &&
    note.closest('section.footnotes') !== null
    ? note
    : null;
}

/** The popover's content: a copy of the note without back links, ids or positions. */
export function popContent(note: Element): DocumentFragment {
  const frag = note.ownerDocument.createDocumentFragment();
  for (const n of note.childNodes) frag.append(n.cloneNode(true));
  for (const b of frag.querySelectorAll('.footnote-backref')) b.remove();
  for (const e of frag.querySelectorAll('[id], [data-src-line]')) {
    e.removeAttribute('id');
    e.removeAttribute('data-src-line');
    e.removeAttribute('data-src-end');
  }
  return frag;
}

/**
 * Left edge of the popover (viewport px): centered on the reference, kept
 * `8px` from the left edge and from the minimap.
 */
export function popLeft(
  refLeft: number,
  refWidth: number,
  popWidth: number,
  viewWidth: number,
  mapWidth: number,
): number {
  const max = viewWidth - mapWidth - popWidth - EDGE;
  return Math.max(EDGE, Math.min(refLeft + refWidth / 2 - popWidth / 2, max));
}

const REF = 'sup.footnote-ref > a[href^="#"]';

export class Footnotes implements Feature {
  private page!: Page;
  readonly pop: HTMLElement;
  private ref: HTMLAnchorElement | null = null;
  private note: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(doc: Document) {
    // `markdown-body` for the note's typography; `#mdv-pop` sets the box.
    this.pop = el(doc, 'div', { id: 'mdv-pop', className: 'markdown-body', hidden: true });
    this.pop.setAttribute('role', 'tooltip');
  }

  init(page: Page): void {
    this.page = page;
    page.doc.body.append(this.pop);
    const a = page.article;
    a.addEventListener('mouseover', (e) => {
      const ref = refAt(e.target);
      if (ref) this.show(ref);
    });
    a.addEventListener('mouseout', (e) => {
      const ref = refAt(e.target);
      if (ref && !(e.relatedTarget instanceof Node && ref.contains(e.relatedTarget)))
        this.hideLater();
    });
    this.pop.addEventListener('mouseenter', () => clearTimeout(this.timer));
    this.pop.addEventListener('mouseleave', () => this.hideLater());
  }

  get open(): boolean {
    return !this.pop.hidden;
  }

  show(ref: HTMLAnchorElement): void {
    clearTimeout(this.timer);
    if (this.open && ref === this.ref) return;
    const note = noteOf(ref, this.page.article);
    if (!note) return;
    this.ref = ref;
    this.note = note;
    this.pop.replaceChildren(popContent(note));
    this.pop.hidden = false;
    this.place(ref);
  }

  hide(): void {
    clearTimeout(this.timer);
    this.pop.hidden = true;
    this.pop.replaceChildren();
    this.ref = this.note = null;
  }

  hideLater(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.hide(), HIDE_MS);
  }

  rendered(): void {
    if (this.open && !(this.ref?.isConnected && this.note?.isConnected)) this.hide();
  }

  private place(ref: HTMLAnchorElement): void {
    const win = this.page.doc.defaultView;
    const r = ref.getBoundingClientRect();
    const mapW = parseFloat(getComputedStyle(this.page.root).getPropertyValue('--map-w')) || 0;
    const left = popLeft(r.left, r.width, this.pop.offsetWidth, this.page.root.clientWidth, mapW);
    this.pop.style.left = `${(win?.scrollX ?? 0) + left}px`;
    this.pop.style.top = `${(win?.scrollY ?? 0) + r.bottom + GAP}px`;
  }
}

function refAt(target: EventTarget | null): HTMLAnchorElement | null {
  const ref = target instanceof Element ? target.closest(REF) : null;
  return ref instanceof HTMLAnchorElement ? ref : null;
}
