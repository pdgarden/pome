/**
 * Minimap (RENDERING_SPEC §13): the page drawn small on a canvas, on the right
 * from 1000 px wide (`m` / `preview.minimap`), VS Code-like: a slider for the
 * visible part, proportional scrolling when the drawing is taller than the
 * view, click to jump (centered), drag to scroll, section name as tooltip.
 *
 * Redrawn 80 ms after the last trigger (render, layout or content size
 * change, theme, prefs, find); scrolling only moves the slider. The drawing
 * input is one function (`collectShapes`), which step 15 can switch to its
 * shared position table.
 */
import { scrollInstantly } from './anchor';
import { el, type Feature, type Page } from './page';

export const MAP_DEBOUNCE_MS = 80;
/** Canvas height limit (px, device pixels too): long documents get a smaller scale. */
export const MAX_CANVAS = 30000;
const PAD = 8;
const MIN_SLIDER = 8;
/** Text not drawn: UI inside blocks and blocks drawn as boxes. */
const TEXT_SKIP = '.bar, .lnums, .hlink, .mermaid, .front-matter, .front-matter-raw';
export interface Shape {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  /** Text line: drawn as a thin bar inside its line box. */
  text?: 'text' | 'heading';
  /** Fixed width on the map (px), e.g. a quote's left border. */
  mapWidth?: number;
}

export interface Scale {
  /** Horizontal / vertical scale (canvas px per page px). */
  sx: number;
  sy: number;
  /** Canvas CSS height. */
  height: number;
  /** Device pixel ratio used (lowered so the canvas stays under the cap). */
  dpr: number;
}

/** Scale of the drawing: the content width fits the map; very long pages shrink. */
export function mapScale(
  mapWidth: number,
  contentWidth: number,
  docHeight: number,
  devicePixelRatio: number,
): Scale {
  const sx = (mapWidth - 2 * PAD) / Math.max(1, contentWidth);
  const sy = Math.min(sx, MAX_CANVAS / Math.max(1, docHeight));
  const height = Math.max(1, Math.ceil(docHeight * sy));
  const dpr = Math.min(devicePixelRatio || 1, MAX_CANVAS / height);
  return { sx, sy, height, dpr };
}

/** How far the drawing is moved up so it scrolls with the page when taller than the view. */
export function mapOffset(
  scrollTop: number,
  maxScroll: number,
  drawingHeight: number,
  viewHeight: number,
): number {
  if (drawingHeight <= viewHeight || maxScroll <= 0) return 0;
  return (Math.min(Math.max(scrollTop, 0), maxScroll) / maxScroll) * (drawingHeight - viewHeight);
}

/** The slider (map px): the visible part of the page. */
export function sliderRect(
  scrollTop: number,
  viewHeight: number,
  sy: number,
  offset: number,
): { top: number; height: number } {
  return { top: scrollTop * sy - offset, height: Math.max(MIN_SLIDER, viewHeight * sy) };
}

/**
 * Page px per pointer px while dragging the slider: when the drawing scrolls
 * under the slider, the slider's travel (map height minus its own) covers the
 * whole scroll range.
 */
export function dragRatio(
  drawingHeight: number,
  mapHeight: number,
  viewHeight: number,
  maxScroll: number,
  sy: number,
): number {
  if (drawingHeight > mapHeight)
    return maxScroll / Math.max(1, mapHeight - Math.max(MIN_SLIDER, viewHeight * sy));
  return 1 / sy;
}

/** The section under a page position: the last heading at or above it. */
export function sectionAt(heads: readonly (readonly [top: number, title: string])[], y: number) {
  let title = '';
  for (const [top, t] of heads) {
    if (top > y) break;
    title = t;
  }
  return title;
}

interface Drawing {
  sy: number;
  height: number;
  heads: [number, string][];
}

export interface MinimapOptions {
  /** Find matches, marked on the right edge (R §15). */
  marks: () => readonly Range[];
}

export class Minimap implements Feature {
  private page!: Page;
  private map!: HTMLElement;
  private layer!: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private slider!: HTMLElement;
  private drawing: Drawing | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private drag: { y: number; scroll: number; ratio: number } | null = null;
  /** Draw time of the last redraw, ms (perf log). */
  lastDrawMs = 0;

  constructor(private readonly o: MinimapOptions) {}

  init(page: Page): void {
    this.page = page;
    const doc = page.doc;
    this.canvas = el(doc, 'canvas');
    this.layer = el(doc, 'div', { className: 'layer' }, this.canvas);
    this.slider = el(doc, 'div', { className: 'slider' });
    this.map = el(doc, 'div', { id: 'mdv-map' }, this.layer, this.slider);
    this.map.setAttribute('aria-hidden', 'true');
    doc.body.append(this.map);
    this.map.addEventListener('pointerdown', (e) => this.down(e));
    this.map.addEventListener('pointermove', (e) => this.move(e));
    const end = (): void => {
      this.drag = null;
      this.map.classList.remove('dragging');
    };
    this.map.addEventListener('pointerup', end);
    this.map.addEventListener('pointercancel', end);
  }

  /** Redraws after the debounce. */
  schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.draw(), MAP_DEBOUNCE_MS);
  }

  rendered(): void {
    this.schedule();
  }

  layoutChanged(): void {
    this.schedule();
  }

  themeChanged(): void {
    this.schedule();
  }

  prefsChanged(prefs: { minimap: boolean }): void {
    this.page.root.classList.toggle('no-map', !prefs.minimap);
    this.schedule();
  }

  scrolled(): void {
    this.place();
  }

  /** Draws now (shown only: a hidden map costs nothing). */
  draw(): void {
    clearTimeout(this.timer);
    const win = this.page.doc.defaultView;
    if (!win || win.getComputedStyle(this.map).display === 'none') {
      this.drawing = null;
      return;
    }
    const start = performance.now();
    const root = this.page.root;
    const cs = win.getComputedStyle(root);
    const color = (n: string): string => cs.getPropertyValue(n).trim();
    const scrollTop = this.page.scroller.scrollTop;
    const { shapes, x0, x1 } = collectShapes(this.page.article, scrollTop, {
      text: color('--mm-text'),
      code: color('--mm-code-text'),
      heading: color('--accent'),
      codeBg: color('--mm-code-bg'),
      block: color('--mm-block'),
      rule: color('--border'),
    });
    const W = this.map.clientWidth;
    const docH = this.page.scroller.scrollHeight;
    const s = mapScale(W, x1 - x0, docH, win.devicePixelRatio);
    this.canvas.width = Math.round(W * s.dpr);
    this.canvas.height = Math.round(s.height * s.dpr);
    this.canvas.style.width = `${W}px`;
    this.canvas.style.height = `${s.height}px`;
    const g = this.canvas.getContext('2d');
    if (g) {
      g.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      const X = (x: number): number => PAD + (x - x0) * s.sx;
      for (const sh of shapes) {
        g.fillStyle = sh.color;
        if (sh.text) {
          const lh = sh.h * s.sy;
          const heading = sh.text === 'heading';
          g.fillRect(
            X(sh.x),
            sh.y * s.sy + lh * 0.2,
            sh.w * s.sx,
            Math.max(heading ? 1.5 : 1, lh * (heading ? 0.7 : 0.55)),
          );
        } else
          g.fillRect(X(sh.x), sh.y * s.sy, sh.mapWidth ?? sh.w * s.sx, Math.max(1, sh.h * s.sy));
      }
      g.fillStyle = color('--mm-hit');
      for (const r of this.o.marks()) {
        const b = r.getBoundingClientRect();
        if (!b.height) continue;
        g.fillRect(W - 6, (b.top + scrollTop) * s.sy, 6, Math.max(2, b.height * s.sy));
      }
    }
    const heads: [number, string][] = [];
    for (const h of this.page.article.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      if (h.closest('.front-matter')) continue;
      heads.push([
        h.getBoundingClientRect().top + scrollTop,
        (h.textContent ?? '').replace(/^#/, '').trim(),
      ]);
    }
    this.drawing = { sy: s.sy, height: s.height, heads };
    this.place();
    this.lastDrawMs = performance.now() - start;
    this.page.perfLog(
      `minimap · drawn in ${this.lastDrawMs.toFixed(1)} ms · ${shapes.length} shapes`,
    );
  }

  private offset(): number {
    const d = this.drawing;
    if (!d) return 0;
    const s = this.page.scroller;
    return mapOffset(s.scrollTop, s.scrollHeight - s.clientHeight, d.height, this.map.clientHeight);
  }

  /** Moves the drawing and the slider to the scroll position. */
  private place(): void {
    const d = this.drawing;
    if (!d) return;
    const off = this.offset();
    const s = this.page.scroller;
    this.layer.style.transform = `translateY(${-off}px)`;
    const r = sliderRect(s.scrollTop, s.clientHeight, d.sy, off);
    this.slider.style.top = `${r.top}px`;
    this.slider.style.height = `${r.height}px`;
  }

  private down(e: PointerEvent): void {
    const d = this.drawing;
    if (!d || e.button !== 0) return;
    e.preventDefault();
    const s = this.page.scroller;
    const y = e.clientY - this.map.getBoundingClientRect().top;
    const top = parseFloat(this.slider.style.top);
    const height = parseFloat(this.slider.style.height);
    if (y < top || y > top + height)
      scrollInstantly(s, (y + this.offset()) / d.sy - s.clientHeight / 2);
    this.drag = {
      y: e.clientY,
      scroll: s.scrollTop,
      ratio: dragRatio(
        d.height,
        this.map.clientHeight,
        s.clientHeight,
        s.scrollHeight - s.clientHeight,
        d.sy,
      ),
    };
    this.map.setPointerCapture?.(e.pointerId);
    this.map.classList.add('dragging');
  }

  private move(e: PointerEvent): void {
    if (this.drag) {
      scrollInstantly(
        this.page.scroller,
        this.drag.scroll + (e.clientY - this.drag.y) * this.drag.ratio,
      );
      return;
    }
    const d = this.drawing;
    if (!d) return;
    const y = (e.clientY - this.map.getBoundingClientRect().top + this.offset()) / d.sy;
    this.map.title = sectionAt(d.heads, y);
  }
}

export interface MapColors {
  text: string;
  code: string;
  heading: string;
  codeBg: string;
  block: string;
  rule: string;
}

/**
 * What the minimap draws, in document coordinates, from the layout of the
 * article (`scrollTop` turns viewport rects into page positions), and the
 * horizontal extent of the content (text column, widened by expanded code
 * blocks and tables). UI elements are never drawn; front matter is a block.
 */
export function collectShapes(
  article: HTMLElement,
  scrollTop: number,
  c: MapColors,
): { shapes: Shape[]; x0: number; x1: number } {
  const doc = article.ownerDocument;
  const win = doc.defaultView;
  const ar = article.getBoundingClientRect();
  const acs = win?.getComputedStyle(article);
  let x0 = ar.left + parseFloat(acs?.paddingLeft ?? '0');
  let x1 = ar.right - parseFloat(acs?.paddingRight ?? '0');
  for (const b of article.querySelectorAll(':scope > :is(.code, .table)')) {
    const r = b.getBoundingClientRect();
    x0 = Math.min(x0, r.left);
    x1 = Math.max(x1, r.right);
  }
  const shapes: Shape[] = [];
  const box = (e: Element, color: string, mapWidth?: number): void => {
    const r = e.getBoundingClientRect();
    if (!r.height && !r.width) return;
    shapes.push({ x: r.left, y: r.top + scrollTop, w: r.width, h: r.height, color, mapWidth });
  };
  for (const p of article.querySelectorAll('.code > pre')) box(p, c.codeBg);
  for (const e of article.querySelectorAll(
    '.table-wrap, .mermaid, img, details.front-matter, pre.front-matter-raw',
  ))
    box(e, c.block);
  for (const e of article.querySelectorAll('blockquote, .markdown-alert'))
    box(e, win?.getComputedStyle(e).borderLeftColor ?? c.rule, 2);
  for (const e of article.querySelectorAll('hr')) box(e, c.rule);

  const range = doc.createRange();
  const walker = doc.createTreeWalker(article, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.nodeType === Node.TEXT_NODE
        ? NodeFilter.FILTER_ACCEPT
        : (n as Element).matches(TEXT_SKIP)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP,
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (!t.data.trim()) continue;
    const p = t.parentElement;
    const heading = p?.closest('h1, h2, h3, h4, h5, h6') != null;
    const color = heading ? c.heading : p?.closest('pre') ? c.code : c.text;
    range.selectNodeContents(t);
    for (const r of range.getClientRects()) {
      if (r.width < 0.5) continue;
      shapes.push({
        x: r.left,
        y: r.top + scrollTop,
        w: r.width,
        h: r.height,
        color,
        text: heading ? 'heading' : 'text',
      });
    }
  }
  return { shapes, x0, x1 };
}
