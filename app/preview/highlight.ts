/**
 * Syntax highlighting of code blocks (RENDERING_SPEC §7, EDITOR_SPEC §8,
 * §13.1): highlight.js core bundled, each language a lazy chunk loaded the
 * first time a fence uses it; fences without a language are auto-detected
 * among highlight.js's `common` set, loaded only when such a block exists.
 * The engine itself (`hljs-engine.ts`) is a lazy chunk too.
 *
 * Work happens off the typing path: blocks are queued by the diff (only the
 * inserted ones) and highlighted after the paint, in slices of a few ms.
 * Results are cached by fence name + source (bounded LRU), so a block that
 * comes back (undo) is highlighted at once. The output doesn't depend on the
 * theme (classes, colored by CSS), so the cache isn't keyed by it.
 *
 * `data-lang` comes from the document (raw HTML can forge it): it is only
 * looked up in the engine's tables, and the code is always highlighted from
 * its text.
 */

import { Lru } from '../src/lru';
import { nearFirst } from './visibility';

/** Highlighted blocks kept (by fence name + source) when no shared cache is given. */
export const CACHE_SIZE = 500;
/** Work per slice before yielding (ms). */
export const SLICE_MS = 6;

/** What the highlighter needs from highlight.js (a fake in tests). `''` = no fence language. */
export interface Engine {
  /**
   * Loads what a fence needs (its language and the ones it embeds, or the
   * auto-detection set for `''`); `false` = unknown language (plain text).
   */
  prepare(fence: string): Promise<boolean>;
  /** Highlighted HTML (escaped by the engine), or `null` to leave the block plain. */
  highlight(code: string, fence: string): string | null;
}

/** The real engine, imported on first use. */
export function hljsEngine(): Engine {
  let mod: Promise<Engine> | null = null;
  let ready: Engine | null = null;
  const get = (): Promise<Engine> =>
    (mod ??= import('./hljs-engine').then((m) => (ready = m.engine)));
  return {
    prepare: async (fence) => (await get()).prepare(fence),
    highlight: (code, fence) => ready?.highlight(code, fence) ?? null,
  };
}

export { Lru } from '../src/lru';

interface Job {
  code: HTMLElement;
  /** Normalized fence name, `''` = auto-detect. */
  fence: string;
}

export interface HighlightStats {
  /** Blocks highlighted by the engine. */
  blocks: number;
  /** Blocks taken from the cache. */
  cached: number;
  /** Time spent in slices (ms). */
  ms: number;
}

export interface HighlighterOptions {
  engine: Engine;
  /** Runs `f` later, after the paint (idle callback / timeout). */
  later?: (f: () => void) => void;
  /** Called once a batch is done (nothing left to do), for the perf log. */
  done?: (stats: HighlightStats) => void;
  now?: () => number;
  /** The window's cache (shared with a reloaded iframe); a local one by default. */
  cache?: Lru<string>;
  /** Whether a node is near the viewport: those blocks go first (§13.1). */
  near?: (node: Element) => boolean;
}

const defaultLater = (f: () => void): void => {
  const w = globalThis as { requestIdleCallback?: (f: () => void, o: object) => void };
  // WebKit has no `requestIdleCallback` (Safari 16): a timeout after the frame.
  if (w.requestIdleCallback) w.requestIdleCallback(f, { timeout: 200 });
  else setTimeout(f, 0);
};

export function normalizeFence(fence: string | undefined): string {
  return fence?.trim().toLowerCase() ?? '';
}

export class Highlighter {
  readonly cache: Lru<string>;
  /** Blocks near the viewport first, then the others, each in page order. */
  private queue: Job[] = [];
  private scheduled = false;
  /** Fences prepared by the engine: `true` ready, `false` unknown (plain). */
  private readonly prepared = new Map<string, boolean>();
  /** Jobs waiting for their fence to be prepared. */
  private readonly parked = new Map<string, Job[]>();
  private stats: HighlightStats = { blocks: 0, cached: 0, ms: 0 };
  private readonly later: (f: () => void) => void;
  private readonly now: () => number;

  constructor(private readonly o: HighlighterOptions) {
    this.later = o.later ?? defaultLater;
    this.now = o.now ?? (() => performance.now());
    this.cache = o.cache ?? new Lru<string>(CACHE_SIZE);
  }

  /** Highlights a code element: at once from the cache, else queued. */
  add(code: HTMLElement): void {
    if (code.classList.contains('hljs')) return;
    const fence = normalizeFence(code.dataset.lang);
    if (this.prepared.get(fence) === false) return; // unknown language: plain text
    const cached = this.cache.get(cacheKey(fence, code.textContent));
    if (cached !== undefined) {
      this.apply(code, cached);
      this.stats.cached++;
      return;
    }
    this.queue.push({ code, fence });
    this.schedule();
  }

  /** Blocks queued (tests, perf). */
  get pending(): number {
    return this.queue.length;
  }

  /** Runs one slice now (the scheduled callback; tests). */
  slice(): void {
    this.scheduled = false;
    const start = this.now();
    const near = this.o.near;
    if (near) this.queue = nearFirst(this.queue, (j) => near(j.code));
    while (this.queue.length && this.now() - start < SLICE_MS) {
      const job = this.queue.shift();
      if (job) this.run(job);
    }
    this.stats.ms += this.now() - start;
    if (this.queue.length) this.schedule();
    else this.settle();
  }

  /**
   * Reports the batch once nothing is left to do (called after a series of
   * `add`, and when the queue drains).
   */
  settle(): void {
    if (this.queue.length || this.parked.size || this.scheduled) return;
    const s = this.stats;
    if (s.blocks || s.cached) this.o.done?.(s);
    this.stats = { blocks: 0, cached: 0, ms: 0 };
  }

  private run(job: Job): void {
    const { code, fence } = job;
    if (!code.isConnected || code.classList.contains('hljs')) return;
    const ready = this.prepared.get(fence);
    if (ready === undefined) {
      this.prepare(job);
      return;
    }
    if (!ready) return;
    const text = code.textContent;
    const key = cacheKey(fence, text);
    let html = this.cache.get(key);
    if (html === undefined) {
      try {
        html = this.o.engine.highlight(text, fence) ?? undefined;
      } catch (e) {
        // A highlighter failure never breaks the preview (E §13.6): plain text.
        console.error('highlight failed:', e);
      }
      if (html === undefined) return;
      this.cache.set(key, html);
      this.stats.blocks++;
    } else this.stats.cached++;
    this.apply(code, html);
  }

  /** Loads what a fence needs, then queues its jobs again. */
  private prepare(job: Job): void {
    const parked = this.parked.get(job.fence);
    if (parked) {
      parked.push(job);
      return;
    }
    this.parked.set(job.fence, [job]);
    this.o.engine
      .prepare(job.fence)
      .catch((e: unknown) => {
        console.error('highlight.js language failed to load:', e);
        return false;
      })
      .then((ok) => {
        this.prepared.set(job.fence, ok);
        const jobs = this.parked.get(job.fence) ?? [];
        this.parked.delete(job.fence);
        if (ok) {
          this.queue.push(...jobs);
          this.schedule();
        } else this.settle();
      });
  }

  private apply(code: HTMLElement, html: string): void {
    // highlight.js escaped the text: safe as HTML. Only the `<code>` content
    // is replaced; the block's `data-src-*` are on the `.code` wrapper.
    code.innerHTML = html;
    code.classList.add('hljs');
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    this.later(() => this.slice());
  }
}

function cacheKey(fence: string, text: string): string {
  return `${fence}\u0000${text}`;
}
