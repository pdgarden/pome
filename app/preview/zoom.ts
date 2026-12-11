/**
 * Zoom viewer (RENDERING_SPEC §14): a click on an image that isn't inside a
 * link, or on a drawn Mermaid diagram, opens it on a page-colored stage over
 * a dark backdrop. Wheel zooms around the pointer, drag pans, double-click
 * resets the fit; `×`, `Esc` or a backdrop click that isn't a drag closes it.
 * It is fixed inside the iframe, so it stays inside the preview pane.
 *
 * While open, single-key shortcuts are off (R §16: the `previewZoom` term of
 * their `when`); chords with a modifier still reach the app. `Esc` closes it
 * first (the page's `Esc` list). Closed after a render that replaced the
 * block it was opened from (EDITOR_SPEC §8 "During re-render").
 */
import { el, type Feature, type Page } from './page';

export const MIN_SCALE = 0.05;
export const MAX_SCALE = 40;
export const HINT = 'scroll to zoom · drag to pan · double-click to reset';

export type ZoomKind = 'image' | 'diagram';

export interface Fit {
  k: number;
  tx: number;
  ty: number;
}

/** Initial fit: within 90 % × 85 % of the view, upscaled at most ×2 (images) / ×6 (diagrams), centered. */
export function fit(w: number, h: number, vw: number, vh: number, kind: ZoomKind): Fit {
  const k = Math.min((vw * 0.9) / w, (vh * 0.85) / h, kind === 'image' ? 2 : 6);
  return { k, tx: (vw - w * k) / 2, ty: (vh - h * k) / 2 };
}

/** Zoom by a wheel delta around the point `(x, y)`, the scale kept in bounds. */
export function zoomAt(f: Fit, x: number, y: number, deltaY: number, lines: boolean): Fit {
  const k = Math.min(
    MAX_SCALE,
    Math.max(MIN_SCALE, f.k * Math.exp(-deltaY * (lines ? 0.03 : 0.002))),
  );
  return { k, tx: x - ((x - f.tx) * k) / f.k, ty: y - ((y - f.ty) * k) / f.k };
}

/** Last path segment of a URL or path, decoded, without query / hash. */
function tail(src: string): string {
  const path = src.replace(/[?#].*$/, '').replace(/\\/g, '/');
  const last = path.slice(path.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/**
 * Among the images of the element holding a source line, the one written
 * with target `href` (same file name, `src` rewritten or blocked), else the
 * first one; `null` without images.
 */
export function imageFor(
  images: readonly HTMLImageElement[],
  href: string,
): HTMLImageElement | null {
  const want = tail(href);
  const src = (img: HTMLImageElement): string =>
    img.getAttribute('data-remote-src') ?? img.getAttribute('src') ?? '';
  return images.find((img) => want !== '' && tail(src(img)) === want) ?? images[0] ?? null;
}

export interface ZoomOptions {
  /** The drawn SVG of a diagram box, `null` if not drawn (or forged). */
  diagramSvg: (box: Element) => SVGSVGElement | null;
}

export class Zoom implements Feature {
  private page!: Page;
  private overlay: HTMLElement | null = null;
  /** The top-level block the viewer was opened from. */
  private block: Element | null = null;

  constructor(private readonly o: ZoomOptions) {}

  init(page: Page): void {
    this.page = page;
    page.article.addEventListener('click', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const img = t.closest('img');
      if (img && !img.closest('a')) {
        this.openImage(img);
        return;
      }
      const box = t.closest('div.mermaid');
      const svg = box ? this.o.diagramSvg(box) : null;
      if (!svg) return;
      const vb = svg.viewBox.baseVal;
      const r = svg.getBoundingClientRect();
      const copy = svg.cloneNode(true) as SVGSVGElement;
      copy.removeAttribute('style'); // Mermaid's max-width
      this.open(copy, vb?.width || r.width, vb?.height || r.height, 'diagram', svg);
    });
  }

  /**
   * Used outside the preview page (the Rich view, in the main window): no
   * click listener, the caller opens it; `root` holds the blocks.
   */
  useIn(doc: Document, root: Element): void {
    this.page = { doc, article: root } as unknown as Page;
  }

  get isOpen(): boolean {
    return this.overlay !== null;
  }

  /** Opens the viewer on an image of the page (a click, or follow link from the source). */
  openImage(img: HTMLImageElement): boolean {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return false;
    this.open(img.cloneNode() as HTMLImageElement, w, h, 'image', img);
    return true;
  }

  open(node: Element, w: number, h: number, kind: ZoomKind, from: Element): void {
    if (!w || !h) return;
    this.close();
    const doc = this.page.doc;
    const win = doc.defaultView;
    const vw = (): number => win?.innerWidth ?? 0;
    const vh = (): number => win?.innerHeight ?? 0;
    const stage = el(doc, 'div', { className: 'stage' }, node);
    stage.style.width = `${w}px`;
    stage.style.height = `${h}px`;
    const close = el(doc, 'button', { type: 'button', textContent: '×', title: 'Close (Esc)' });
    close.setAttribute('aria-label', 'Close (Esc)');
    close.addEventListener('click', () => this.close());
    const overlay = el(
      doc,
      'div',
      { id: 'mdv-zoom' },
      stage,
      close,
      el(doc, 'div', { className: 'hint', textContent: HINT }),
    );
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', kind === 'image' ? 'Image viewer' : 'Diagram viewer');

    let f = fit(w, h, vw(), vh(), kind);
    const apply = (): void => {
      stage.style.transform = `translate(${f.tx}px, ${f.ty}px) scale(${f.k})`;
    };
    const reset = (): void => {
      f = fit(w, h, vw(), vh(), kind);
      apply();
    };
    let pan: {
      x: number;
      y: number;
      tx: number;
      ty: number;
      moved: boolean;
      onStage: boolean;
    } | null = null;
    overlay.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        f = zoomAt(f, e.clientX, e.clientY, e.deltaY, e.deltaMode !== 0);
        apply();
      },
      { passive: false },
    );
    overlay.addEventListener('pointerdown', (e) => {
      if ((e.target as Element).closest('button')) return;
      pan = {
        x: e.clientX,
        y: e.clientY,
        tx: f.tx,
        ty: f.ty,
        moved: false,
        onStage: stage.contains(e.target as Node),
      };
      overlay.setPointerCapture?.(e.pointerId);
    });
    overlay.addEventListener('pointermove', (e) => {
      if (!pan) return;
      const dx = e.clientX - pan.x;
      const dy = e.clientY - pan.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) pan.moved = true;
      f = { ...f, tx: pan.tx + dx, ty: pan.ty + dy };
      apply();
    });
    overlay.addEventListener('pointerup', () => {
      const p = pan;
      pan = null;
      if (p && !p.moved && !p.onStage) this.close();
    });
    overlay.addEventListener('dblclick', reset);

    apply();
    doc.body.append(overlay);
    this.overlay = overlay;
    this.block = topBlock(from, this.page.article);
  }

  close(): void {
    this.overlay?.remove();
    this.overlay = null;
    this.block = null;
  }

  rendered(): void {
    if (this.overlay && !this.block?.isConnected) this.close();
  }
}

/** The article's child that contains `node` (the diffed block). */
export function topBlock(node: Element, article: Element): Element | null {
  let e: Element | null = node;
  while (e && e.parentElement !== article) e = e.parentElement;
  return e;
}
