/**
 * Mermaid diagrams (RENDERING_SPEC §12, EDITOR_SPEC §7, §8, §13.1).
 *
 * `pome-render` writes `div.mermaid > pre.mermaid-src`; the source stays in
 * that `pre` (hidden once drawn) for redraws and as the fallback, and the SVG
 * goes into a `div.mermaid-svg` next to it, so the top-level node is never
 * replaced (keyed diff).
 *
 * - Mermaid (bundled, `securityLevel: 'strict'`) is a lazy chunk, imported
 *   the first time an inserted block holds a diagram.
 * - Diagrams are drawn one at a time (a queue), only for inserted blocks, and
 *   again when the theme changes. A diagram whose block was removed before
 *   its turn (typing inside the fence) is dropped.
 * - SVGs are cached by theme + source (bounded LRU): undo or a theme switch
 *   back is free.
 * - A render error marks that diagram `failed` (source shown muted, message
 *   as tooltip) and never affects the others; if the chunk can't load, every
 *   diagram keeps showing its source.
 */
import { Lru } from '../src/lru';
import type { Feature, Page } from './page';
import type { Appearance, Palette } from '../src/theme';
import type { CustomPalette } from '../src/themes/colors';

export const MERMAID_CACHE_SIZE = 100;

/** Mermaid's `default` / `dark` (GitHub), or its `base` theme with a theme's colors (`src/themes/mermaid.ts`). */
export type MermaidTheme = 'default' | 'dark' | `${CustomPalette}-${Appearance}`;

/** What the feature needs from Mermaid (a fake in tests). Rejects on a diagram error. */
export interface MermaidEngine {
  render(id: string, source: string, theme: MermaidTheme): Promise<string>;
}

/** The real engine, imported on first use. */
export function mermaidEngine(): () => Promise<MermaidEngine> {
  let mod: Promise<MermaidEngine> | null = null;
  return () => (mod ??= import('./mermaid-engine').then((m) => m.engine));
}

export const themeFor = (a: Appearance, p: Palette = 'github'): MermaidTheme =>
  p !== 'github' ? `${p}-${a}` : a === 'dark' ? 'dark' : 'default';

type Result = { svg: string } | { error: string };

/** Results are cached as strings (`s…` SVG, `e…` error): nothing tied to the iframe. */
const encode = (r: Result): string => ('svg' in r ? `s${r.svg}` : `e${r.error}`);
const decode = (s: string): Result =>
  s.startsWith('s') ? { svg: s.slice(1) } : { error: s.slice(1) };

/** Layout of the SVG inside its shadow root (page styles don't reach it). */
const SHADOW_STYLE = '<style>:host{display:block}svg{max-width:100%;height:auto}</style>';

export interface DiagramStats {
  drawn: number;
  cached: number;
  failed: number;
  ms: number;
}

export interface DiagramOptions {
  load: () => Promise<MermaidEngine>;
  /** Called when the queue drains, for the perf log. */
  done?: (stats: DiagramStats) => void;
  now?: () => number;
  /** The window's cache (encoded results, shared with a reloaded iframe). */
  cache?: Lru<string>;
  /** Diagrams near the viewport are drawn first (§13.1). */
  near?: (node: Element) => boolean;
}

/** The parts of a diagram box written by `pome-render`, or `null` if forged. */
function partsOf(box: Element): { src: HTMLElement } | null {
  const src = box.firstElementChild;
  return src instanceof HTMLElement && src.matches('pre.mermaid-src') ? { src } : null;
}

export class Diagrams implements Feature {
  readonly cache: Lru<string>;
  private page!: Page;
  private theme: MermaidTheme = 'default';
  /** Boxes set up here, with the theme they show (`null` = source only). */
  private readonly boxes = new WeakMap<Element, MermaidTheme | null>();
  private queue: HTMLElement[] = [];
  private running = false;
  private engine: Promise<MermaidEngine> | null = null;
  private unavailable = false;
  private ids = 0;
  private stats: DiagramStats = { drawn: 0, cached: 0, failed: 0, ms: 0 };
  private readonly now: () => number;
  /** Resolves when the queue is empty (tests). */
  idle: Promise<void> = Promise.resolve();
  private resolveIdle: (() => void) | null = null;

  constructor(private readonly o: DiagramOptions) {
    this.now = o.now ?? (() => performance.now());
    this.cache = o.cache ?? new Lru<string>(MERMAID_CACHE_SIZE);
  }

  init(page: Page): void {
    this.page = page;
    this.theme = themeFor(page.appearance, page.palette);
  }

  blocksInserted(elements: Element[]): void {
    for (const block of elements) {
      if (block.matches('div.mermaid')) this.add(block as HTMLElement);
      for (const box of block.querySelectorAll<HTMLElement>('div.mermaid')) this.add(box);
    }
    this.pump();
  }

  themeChanged(_mode: unknown, appearance: Appearance, palette: Palette = 'github'): void {
    const theme = themeFor(appearance, palette);
    if (theme === this.theme) return;
    this.theme = theme;
    // Every diagram on the page, in order (the blocks are the article's children).
    for (const box of this.page.article.querySelectorAll<HTMLElement>('div.mermaid'))
      if (this.boxes.get(box) !== undefined) this.add(box);
    this.pump();
  }

  /** `true` if the diagram in `box` is drawn (the zoom viewer opens on it). */
  svgOf(box: Element): SVGSVGElement | null {
    if (!this.boxes.get(box)) return null;
    const svg = box.querySelector(':scope > .mermaid-svg')?.shadowRoot?.querySelector('svg');
    return svg instanceof SVGSVGElement ? svg : null;
  }

  /** Diagrams waiting (tests). */
  get pending(): number {
    return this.queue.length;
  }

  private add(box: HTMLElement): void {
    if (!partsOf(box)) return;
    if (!this.boxes.has(box)) this.boxes.set(box, null);
    if (this.boxes.get(box) === this.theme) return;
    if (this.unavailable) {
      markFailed(box, 'Mermaid is not available');
      return;
    }
    const hit = this.cache.get(cacheKey(this.theme, source(box)));
    if (hit !== undefined) {
      this.stats.cached++;
      this.page.keepAnchor(() => this.apply(box, decode(hit), this.theme));
    } else if (!this.queue.includes(box)) this.queue.push(box);
  }

  /** Draws the queued diagrams, one at a time. */
  private pump(): void {
    if (this.running) return;
    if (!this.queue.length) {
      this.report();
      return;
    }
    this.running = true;
    this.idle = new Promise((r) => (this.resolveIdle = r));
    void this.drain().finally(() => {
      this.running = false;
      this.report();
      this.resolveIdle?.();
    });
  }

  private async drain(): Promise<void> {
    let engine: MermaidEngine;
    try {
      engine = await (this.engine ??= this.o.load());
    } catch (e) {
      console.error('Mermaid failed to load:', e);
      this.engine = null;
      this.unavailable = true;
      for (const box of this.queue) markFailed(box, 'Mermaid is not available');
      this.queue = [];
      return;
    }
    for (let box = this.next(); box; box = this.next()) {
      const theme = this.theme;
      if (!box.isConnected || this.boxes.get(box) === theme) continue;
      const src = source(box);
      const key = cacheKey(theme, src);
      const hit = this.cache.get(key);
      let r: Result;
      if (hit !== undefined) {
        r = decode(hit);
        this.stats.cached++;
      } else {
        const start = this.now();
        try {
          r = { svg: await engine.render(`pome-mermaid-${++this.ids}`, src, theme) };
          this.stats.drawn++;
        } catch (e) {
          r = { error: e instanceof Error ? e.message : String(e) };
          this.stats.failed++;
        }
        this.stats.ms += this.now() - start;
        this.cache.set(key, encode(r));
      }
      // The theme may have changed while drawing: the box was queued again.
      if (box.isConnected && theme === this.theme) {
        const result = r;
        const b = box;
        this.page.keepAnchor(() => this.apply(b, result, theme));
      }
    }
  }

  /** The next diagram: the first one near the viewport, else the first queued. */
  private next(): HTMLElement | undefined {
    const near = this.o.near;
    const i = near ? this.queue.findIndex((b) => near(b)) : 0;
    return this.queue.splice(Math.max(i, 0), 1)[0];
  }

  private apply(box: HTMLElement, r: Result, theme: MermaidTheme): void {
    const parts = partsOf(box);
    if (!parts) return;
    box.querySelector(':scope > .mermaid-svg')?.remove();
    if ('error' in r) {
      this.boxes.set(box, null);
      parts.src.hidden = false;
      markFailed(box, r.error);
      box.classList.add('error');
      return;
    }
    const holder = box.ownerDocument.createElement('div');
    holder.className = 'mermaid-svg';
    // Mermaid's SVG (strict mode: its own DOMPurify pass, no HTML labels,
    // no click callbacks), in a shadow root: each SVG carries a `<style>`,
    // which in the page itself would restyle the whole document whenever a
    // diagram comes or goes (≈ 30 ms on 2 000 lines, at every key typed in
    // a fence).
    holder.attachShadow({ mode: 'open' }).innerHTML = SHADOW_STYLE + r.svg;
    box.append(holder);
    parts.src.hidden = true;
    box.classList.remove('failed', 'error');
    box.removeAttribute('title');
    box.classList.add('drawn');
    this.boxes.set(box, theme);
  }

  private report(): void {
    const s = this.stats;
    if (s.drawn || s.cached || s.failed) this.o.done?.(s);
    this.stats = { drawn: 0, cached: 0, failed: 0, ms: 0 };
  }
}

function source(box: Element): string {
  return partsOf(box)?.src.textContent ?? '';
}

function cacheKey(theme: MermaidTheme, src: string): string {
  return `${theme}\u0000${src}`;
}

function markFailed(box: HTMLElement, message: string): void {
  box.classList.remove('drawn');
  box.classList.add('failed');
  box.title = message;
}
