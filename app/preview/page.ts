/**
 * The preview page and its features (port of mdv.js, RENDERING_SPEC §2–§6).
 *
 * mdv.js is one closure over a static page; here the content changes on every
 * edit (keyed diff, step 09), so each feature is a small module that plugs
 * into a few hooks instead of walking the whole article:
 *
 * - `init(page)` once, when the page starts (global listeners, delegated on
 *   the article where possible: blocks come and go);
 * - `blocksInserted(elements)` after each diff, with exactly the top-level
 *   blocks that were inserted (kept blocks are never re-processed);
 * - `rendered(info)` after each render (headings…);
 * - `themeChanged`, `prefsChanged`, `viewChanged` when the app pushes them;
 * - `layoutChanged()` when the viewport or the content size changed;
 * - `scrolled()` once per animation frame after a scroll, a render or a
 *   layout change (TOC active section, progress bar, minimap slider), reading
 *   positions from `page.positions` (rebuilt only after layout changes), never
 *   measuring the DOM per scroll event;
 * - `key(e)` for a keydown in the page, before it is forwarded to the app.
 *
 * All the per-render hooks run before the scroll anchor is restored, so
 * anything they add above the view doesn't make it jump.
 */
import type {
  AppBridge,
  Block,
  PreviewPrefs,
  RenderInfo,
  ResourceResolver,
  Shortcut,
  ShowResult,
} from '../src/bridge';
import type { View } from '../src/layout';
import type { Appearance, Palette, ThemeMode } from '../src/theme';
import { adjustScroll, captureAnchor, isProgrammaticScroll, restoreAnchor } from './anchor';
import { BlockList } from './diff';
import { Positions } from './positions';
import { rewriteResources } from './resources';

export interface Feature {
  init?(page: Page): void;
  blocksInserted?(elements: Element[]): void;
  rendered?(info: RenderInfo): void;
  themeChanged?(mode: ThemeMode, appearance: Appearance, palette: Palette): void;
  prefsChanged?(prefs: PreviewPrefs): void;
  viewChanged?(view: View): void;
  layoutChanged?(): void;
  scrolled?(): void;
  /** `true` = consumed (not forwarded to the app). */
  key?(e: KeyboardEvent): boolean;
}

export interface PageOptions {
  /** Shows a toast (RENDERING_SPEC §5). */
  toast: (message: string) => void;
  /** The app's side of the bridge (`window.parent.pomeApp`). */
  app: () => AppBridge | undefined;
}

export const DEFAULT_PREFS: PreviewPrefs = {
  toc: true,
  justify: true,
  language: 'en',
  codeMode: 'scroll',
  lineNumbers: false,
  tablesWide: false,
  minimap: true,
  remoteImages: 'allow',
};

/**
 * The block at the top of the view and its page position, taken each frame:
 * when the layout above it changes later (an image loads, a skipped long-
 * document block gets its real size), the view is moved back by the shift
 * (R §19; WebKit has no `overflow-anchor`).
 */
interface LayoutAnchor {
  el: Element;
  /** Its top in page px when taken. */
  top: number;
}

export class Page {
  readonly doc: Document;
  readonly root: HTMLElement;
  prefs: PreviewPrefs = DEFAULT_PREFS;
  view: View = 'preview';
  mode: ThemeMode = 'auto';
  appearance: Appearance = 'light';
  palette: Palette = 'github';
  private readonly features: Feature[] = [];
  private readonly list: BlockList;
  /** Folder the current content's relative resources were resolved against. */
  private resolvedDir: string | null | undefined;
  private frameQueued = false;
  private layoutDirty = false;
  /** A render or layout change the app hasn't been told about (scroll sync re-anchors). */
  private layoutNotice = false;
  /** Top-level block positions, rebuilt on first read after a layout change. */
  readonly positions: Positions;
  /** The resources of the last render (links resolve against them too). */
  resources: ResourceResolver | null = null;
  private anchor: LayoutAnchor | null = null;
  /** Frame times while scrolling, for the perf log. */
  private readonly scrollFrames = new ScrollFrames(this);

  constructor(
    readonly article: HTMLElement,
    private readonly o: PageOptions,
  ) {
    this.doc = article.ownerDocument;
    this.root = this.doc.documentElement;
    this.list = new BlockList(article);
    this.positions = new Positions(
      () => this.list.elements(),
      () => this.scroller.scrollTop,
    );
    this.root.dataset.view = this.view;
    const win = this.doc.defaultView;
    win?.addEventListener(
      'scroll',
      () => {
        this.requestFrame();
        this.scrollFrames.scrolled();
        // Scroll sync (EDITOR_SPEC §9): only the user's scrolls drive the editor.
        if (!isProgrammaticScroll(this.scroller)) this.o.app()?.previewScrolled();
      },
      { passive: true },
    );
    win?.addEventListener('resize', () => this.layoutMoved());
    // Images, wrapped code, the TOC… change the content size; anything above
    // the view moving is corrected here (runs after layout, before paint).
    if (typeof ResizeObserver !== 'undefined')
      new ResizeObserver(() => {
        this.holdAnchor();
        this.layoutMoved();
      }).observe(article);
  }

  /** Adds features (their `init` runs now, in order). */
  use(...features: Feature[]): this {
    for (const f of features) {
      this.features.push(f);
      f.init?.(this);
    }
    return this;
  }

  get scroller(): Element {
    return this.doc.scrollingElement ?? this.root;
  }

  /** Top-level blocks in order, as of the last render. */
  elements(): Element[] {
    return this.list.elements();
  }

  show(blocks: Block[], resources: ResourceResolver, info: RenderInfo): ShowResult {
    const start = performance.now();
    // Relative images of kept blocks point at the old folder: start over.
    if (resources.dir !== this.resolvedDir) this.list.reset();
    this.resolvedDir = resources.dir;
    this.resources = resources;
    const scroller = this.scroller;
    const anchor = scroller.scrollTop > 0 ? captureAnchor(this.list.elements()) : null;
    // This render anchors itself; the frame takes a new layout anchor.
    this.anchor = null;
    // New blocks are parsed in an inert template: images don't load before
    // their `src` is rewritten to `pome-file://` (or held back if remote).
    const blockRemote = this.prefs.remoteImages === 'block';
    const stats = this.list.apply(blocks, (root) =>
      rewriteResources(root, resources, { blockRemote }),
    );
    this.positions.invalidate();
    const inserted = this.list.inserted;
    if (inserted.length) for (const f of this.features) f.blocksInserted?.(inserted);
    for (const f of this.features) f.rendered?.(info);
    if (anchor) restoreAnchor(anchor, scroller);
    this.layoutNotice = true;
    this.requestFrame();
    return { ms: performance.now() - start, ...stats };
  }

  /**
   * Runs a DOM change made outside a render (a diagram or formula drawn
   * later) keeping the block at the top of the view in place (R §19).
   */
  keepAnchor(change: () => void): void {
    const scroller = this.scroller;
    const anchor = scroller.scrollTop > 0 ? captureAnchor(this.list.elements()) : null;
    change();
    if (anchor) restoreAnchor(anchor, scroller);
    this.anchor = null;
    this.layoutMoved();
  }

  /** The app's side of the bridge. */
  app(): AppBridge | undefined {
    return this.o.app();
  }

  /** Logs a line in the app's perf log (`debug.perf`). */
  perfLog(line: string): void {
    this.o.app()?.perfLog(line);
  }

  setPrefs(prefs: PreviewPrefs): void {
    this.prefs = prefs;
    for (const f of this.features) f.prefsChanged?.(prefs);
    this.layoutMoved();
  }

  setView(view: View): void {
    this.root.dataset.view = view;
    if (view === this.view) return;
    this.view = view;
    for (const f of this.features) f.viewChanged?.(view);
    this.layoutMoved();
  }

  themeChanged(mode: ThemeMode, appearance: Appearance, palette: Palette = 'github'): void {
    this.mode = mode;
    this.appearance = appearance;
    this.palette = palette;
    for (const f of this.features) f.themeChanged?.(mode, appearance, palette);
  }

  /** A keydown in the page: `true` if a feature consumed it. */
  key(e: KeyboardEvent): boolean {
    return this.features.some((f) => f.key?.(e) === true);
  }

  toast(message: string): void {
    this.o.toast(message);
  }

  /** Runs an app command (toolbar buttons go through the registry too). */
  run(command: string): void {
    this.o.app()?.runCommand(command);
  }

  /** The preview shortcuts bound in the app's keymap. */
  shortcuts(): Shortcut[] {
    return this.o.app()?.previewShortcuts() ?? [];
  }

  /** Runs the `scrolled` hooks at the next animation frame (coalesced). */
  requestFrame(): void {
    if (this.frameQueued) return;
    const win = this.doc.defaultView;
    if (!win) return;
    this.frameQueued = true;
    win.requestAnimationFrame(() => this.frame());
  }

  /** The `layoutChanged` / `scrolled` hooks, now (rAF callback, tests). */
  frame(): void {
    const t = performance.now();
    this.frameQueued = false;
    if (this.layoutDirty) {
      this.layoutDirty = false;
      this.layoutNotice = true;
      for (const f of this.features) f.layoutChanged?.();
    }
    for (const f of this.features) f.scrolled?.();
    this.takeAnchor();
    // Before paint: the app's scroll sync re-anchors in this same frame.
    if (this.layoutNotice) {
      this.layoutNotice = false;
      this.o.app()?.previewLayoutChanged();
    }
    this.frameMs += performance.now() - t;
  }

  /** Time spent in `frame` since last read (perf log while scrolling). */
  frameMs = 0;

  /** Remembers the block at the top of the view (binary search, a few rects). */
  private takeAnchor(): void {
    const st = this.scroller.scrollTop;
    const blocks = this.list.elements();
    const a = st > 0 ? captureAnchor(blocks) : null;
    const el = a && blocks[a.index];
    this.anchor = a && el ? { el, top: a.top + st } : null;
  }

  /**
   * After a layout change seen by the observer: puts the anchor block back
   * where it was relative to the view (content above it changed size).
   */
  private holdAnchor(): void {
    const a = this.anchor;
    if (!a?.el.isConnected) return;
    const s = this.scroller;
    const shift = a.el.getBoundingClientRect().top + s.scrollTop - a.top;
    if (Math.abs(shift) >= 1) adjustScroll(s, s.scrollTop + shift);
  }

  /** Scroll position and size of the page (scroll sync, §9). */
  viewport(): { top: number; max: number; height: number } {
    const s = this.scroller;
    return {
      top: s.scrollTop,
      max: Math.max(s.scrollHeight - s.clientHeight, 0),
      height: s.clientHeight,
    };
  }

  /** A scroll the user didn't make (sync follower): instant, not reported back. */
  scrollTo(top: number): void {
    adjustScroll(this.scroller, top);
  }

  /** The layout changed without a size change the observer sees (a block expanded…). */
  relayout(): void {
    this.layoutMoved();
  }

  private layoutMoved(): void {
    this.layoutDirty = true;
    this.positions.invalidate();
    this.requestFrame();
  }
}

/** Something `Esc` closes. */
export interface Closable {
  readonly isOpen: boolean;
  close(): void;
}

/**
 * `Esc` (RENDERING_SPEC §16, EDITOR_SPEC §7): closes the first open layer of
 * the list (zoom, help, find), `false` when none is open (the app then moves
 * the focus back to the editor in Split).
 */
export function closeTopmost(layers: readonly Closable[]): boolean {
  const open = layers.find((l) => l.isOpen);
  open?.close();
  return open !== undefined;
}

/** Builds an element (mdv's `el`). */
export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...kids: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = Object.assign(doc.createElement(tag), props);
  e.append(...kids);
  return e;
}

/** Copies text to the clipboard (with mdv's `execCommand` fallback). */
export async function copyText(doc: Document, text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = el(doc, 'textarea', { value: text });
    doc.body.append(ta);
    ta.select();
    doc.execCommand('copy');
    ta.remove();
  }
}

/** A frame longer than this while scrolling is a dropped one (ms). */
const LONG_FRAME_MS = 33;
/** A scroll gesture ends after this long without scroll events (ms). */
const SCROLL_END_MS = 400;

/**
 * Measures frame times during a scroll gesture (rAF deltas) and logs
 * `scroll · N frames · p95 · max · K long` when it ends (`debug.perf`).
 * Costs one rAF per frame, only while scrolling.
 */
class ScrollFrames {
  private times: number[] = [];
  private last = 0;
  private lastScroll = 0;
  private running = false;

  constructor(private readonly page: Page) {}

  scrolled(): void {
    const win = this.page.doc.defaultView;
    if (!win) return;
    this.lastScroll = performance.now();
    if (this.running) return;
    this.running = true;
    this.times = [];
    this.last = 0;
    const tick = (t: number): void => {
      if (this.last) this.times.push(t - this.last);
      this.last = t;
      if (performance.now() - this.lastScroll < SCROLL_END_MS) win.requestAnimationFrame(tick);
      else this.end();
    };
    win.requestAnimationFrame(tick);
  }

  private end(): void {
    this.running = false;
    const xs = this.times.sort((a, b) => a - b);
    if (xs.length < 2) return;
    const p95 = xs[Math.min(xs.length - 1, Math.floor(xs.length * 0.95))] ?? 0;
    const long = xs.filter((x) => x > LONG_FRAME_MS).length;
    this.page.perfLog(
      `scroll · ${xs.length} frames · p95 ${p95.toFixed(1)} ms · max ${(xs.at(-1) ?? 0).toFixed(1)} ms · ` +
        `${long} long · page work ${this.page.frameMs.toFixed(0)} ms`,
    );
    this.page.frameMs = 0;
  }
}
