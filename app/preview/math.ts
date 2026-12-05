/**
 * Math (RENDERING_SPEC §10, EDITOR_SPEC §8.1 step 7): the TeX that
 * `pome-render` leaves in `span.math` / `div.math` (`data-math` = `inline` /
 * `display`) becomes MathML with Temml, drawn natively by WebKit.
 *
 * Temml is a lazy chunk, imported the first time an inserted block holds
 * math (a document without math never loads it). Only inserted blocks are
 * processed; results are cached by mode + TeX (bounded LRU), so a block that
 * comes back (undo) is drawn at once. Misses run after the paint in slices of
 * a few ms; a formula whose block was removed before its turn is dropped.
 *
 * A TeX error leaves the source in place, muted (`.math-error`), with the
 * message as tooltip: it never breaks the block. The wrapper's classes and
 * `data-math` come from the document (raw HTML can forge them): the TeX is
 * always read as text and Temml runs with `trust: false`.
 */
import { Lru } from '../src/lru';
import { nearFirst } from './visibility';
import type { Feature, Page } from './page';

export const MATH_CACHE_SIZE = 1000;
const SLICE_MS = 6;

/** What the feature needs from Temml (a fake in tests). Throws on a TeX error. */
export interface MathEngine {
  toMathML(tex: string, display: boolean): string;
}

/** The real engine, imported on first use. */
export function temmlEngine(): () => Promise<MathEngine> {
  let mod: Promise<MathEngine> | null = null;
  return () =>
    (mod ??= import('./temml-engine')
      .then((m) => m.engine)
      .catch((e: unknown) => {
        mod = null; // try again on the next render
        throw e;
      }));
}

/** A result: MathML, or the error message. */
type Result = { html: string } | { error: string };

/** Results are cached as strings (`h…` MathML, `e…` error): nothing tied to the iframe. */
const encode = (r: Result): string => ('html' in r ? `h${r.html}` : `e${r.error}`);
const decode = (s: string): Result =>
  s.startsWith('h') ? { html: s.slice(1) } : { error: s.slice(1) };

export interface MathOptions {
  load: () => Promise<MathEngine>;
  /** The window's cache (encoded results, shared with a reloaded iframe). */
  cache?: Lru<string>;
  /** Formulas near the viewport go first (§13.1). */
  near?: (node: Element) => boolean;
  later?: (f: () => void) => void;
  now?: () => number;
}

const isDisplay = (e: Element): boolean =>
  e.tagName === 'DIV' || e.getAttribute('data-math') === 'display';

export class MathRenderer implements Feature {
  readonly cache: Lru<string>;
  private page: Page | null = null;
  private engine: MathEngine | null = null;
  private loading = false;
  private queue: HTMLElement[] = [];
  private scheduled = false;
  /** Formulas drawn by Temml (not from the cache) so far (tests). */
  drawn = 0;
  private readonly later: (f: () => void) => void;
  private readonly now: () => number;

  constructor(private readonly o: MathOptions) {
    this.later = o.later ?? ((f) => setTimeout(f, 0));
    this.now = o.now ?? (() => performance.now());
    this.cache = o.cache ?? new Lru<string>(MATH_CACHE_SIZE);
  }

  init(page: Page): void {
    this.page = page;
  }

  blocksInserted(elements: Element[]): void {
    for (const block of elements) {
      if (block.matches('.math[data-math]')) this.add(block as HTMLElement);
      for (const m of block.querySelectorAll<HTMLElement>('.math[data-math]')) this.add(m);
    }
    if (this.queue.length) this.start();
  }

  /** Formulas waiting (tests). */
  get pending(): number {
    return this.queue.length;
  }

  private add(m: HTMLElement): void {
    if (m.dataset.drawn !== undefined) return;
    const hit = this.cache.get(key(m));
    if (hit !== undefined) apply(m, decode(hit));
    else this.queue.push(m);
  }

  private start(): void {
    if (this.engine) {
      this.schedule();
      return;
    }
    if (this.loading) return;
    this.loading = true;
    this.o
      .load()
      .then((engine) => {
        this.engine = engine;
        this.schedule();
      })
      .catch((e: unknown) => {
        // Offline can't happen (bundled); a broken chunk leaves the TeX shown.
        console.error('Temml failed to load:', e);
        this.queue = [];
      })
      .finally(() => (this.loading = false));
  }

  private schedule(): void {
    if (this.scheduled || !this.queue.length) return;
    this.scheduled = true;
    this.later(() => this.slice());
  }

  /** Runs one slice now (the scheduled callback; tests). */
  slice(): void {
    this.scheduled = false;
    const engine = this.engine;
    if (!engine) return;
    const start = this.now();
    const near = this.o.near;
    if (near) this.queue = nearFirst(this.queue, near);
    const done: [HTMLElement, Result][] = [];
    while (this.queue.length && this.now() - start < SLICE_MS) {
      const m = this.queue.shift();
      if (!m?.isConnected || m.dataset.drawn !== undefined) continue;
      const k = key(m);
      const hit = this.cache.get(k);
      let r: Result;
      if (hit !== undefined) r = decode(hit);
      else {
        r = convert(engine, m.textContent, isDisplay(m));
        this.cache.set(k, encode(r));
        this.drawn++;
      }
      done.push([m, r]);
    }
    // Inline MathML is taller than its TeX line: keep the view still.
    if (done.length) {
      const write = (): void => done.forEach(([m, r]) => apply(m, r));
      if (this.page) this.page.keepAnchor(write);
      else write();
    }
    this.schedule();
  }
}

function key(m: Element): string {
  return `${isDisplay(m) ? 'd' : 'i'}\u0000${m.textContent}`;
}

function convert(engine: MathEngine, tex: string, display: boolean): Result {
  try {
    return { html: engine.toMathML(tex.trim(), display) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

function apply(m: HTMLElement, r: Result): void {
  m.dataset.drawn = '';
  if ('html' in r) {
    // Temml's output from text with `trust: false`: MathML only.
    m.innerHTML = r.html;
    m.classList.remove('math-error');
    m.removeAttribute('title');
  } else {
    m.classList.add('math-error');
    m.title = r.error;
  }
}
