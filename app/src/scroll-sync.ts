/**
 * Editor ↔ preview scroll and cursor sync (EDITOR_SPEC §9), Split view only.
 *
 * - The pane the user scrolls drives; the other follows with an instant
 *   scroll in the next animation frame. Our own scrolls are told apart from
 *   the user's by their echo (editor: `ScrollEcho`; preview: the page's
 *   `adjustScroll`), and the driver lock ignores the follower for 100 ms
 *   after the driver's last user scroll.
 * - After a render or a layout change of the preview, the follower of the
 *   last driver (the editor after an edit) is re-anchored, in the preview's
 *   frame before paint. A preview scrolled by the user last keeps its place
 *   (its own layout anchor holds it) and the editor isn't moved.
 * - A cursor move by the user brings its line into view in the preview if it
 *   isn't already, and the cursor marker follows the cursor line.
 *
 * Per frame: the position table (rebuilt only after layout changes) and
 * CodeMirror's height map; no DOM measuring in scroll handlers.
 */
import type { EditorView } from '@codemirror/view';
import type { PreviewApi } from './bridge';
import { perfLog } from './perf';
import {
  buildAnchors,
  DriverLock,
  follow,
  lineToY,
  revealTop,
  ScrollEcho,
  yToLine,
  type MapAnchor,
  type ScrollState,
  type Side,
} from './sync-map';

export interface ScrollSyncOptions {
  view: EditorView;
  /** The preview page once it has shown a render, else `null`. */
  page: () => PreviewApi | null;
  /** Split view (both panes shown). */
  split: () => boolean;
}

/** Fractional source line at document height `h` of the editor (line blocks: wraps and folds count). */
export function editorLineAt(view: EditorView, h: number): number {
  const doc = view.state.doc;
  const b = view.lineBlockAtHeight(Math.max(h, 0));
  const first = doc.lineAt(b.from).number;
  const last = doc.lineAt(b.to).number;
  const f = b.height > 0 ? Math.min(Math.max((h - b.top) / b.height, 0), 1) : 0;
  return first + f * (last - first + 1);
}

/** Editor document height of fractional source line `line`. */
export function editorHeightOf(view: EditorView, line: number): number {
  const doc = view.state.doc;
  if (line >= doc.lines + 1) {
    const end = view.lineBlockAt(doc.length);
    return end.top + end.height;
  }
  const n = Math.min(Math.max(Math.floor(line), 1), doc.lines);
  const b = view.lineBlockAt(doc.line(n).from);
  const first = doc.lineAt(b.from).number;
  const last = doc.lineAt(b.to).number;
  const f = Math.min(Math.max((line - first) / (last - first + 1), 0), 1);
  return b.top + f * b.height;
}

/** A sync gesture ends after this long without follower scrolls (ms), for the perf line. */
const GESTURE_END_MS = 400;

export class ScrollSync {
  private enabled = true;
  private marker = true;
  private readonly lock = new DriverLock();
  private readonly echo = new ScrollEcho();
  /** A user scroll to follow at the next frame. */
  private pending: Side | null = null;
  /** The last driver: its follower is re-anchored after layout changes. */
  private reference: Side = 'editor';
  private cursorPending = false;
  private markerPending = false;
  /** Line last sent to the cursor marker. */
  private markerLine: number | null | undefined;
  private frameQueued = false;
  private anchorsOf: { table: unknown; lines: number; height: number; pts: MapAnchor[] } | null =
    null;
  private readonly perf = new SyncPerf(() => {
    const v = this.o.view;
    const e = editorLineAt(v, v.scrollDOM.scrollTop - v.documentPadding.top);
    const page = this.o.page();
    const vp = page?.viewport();
    // Through the mapping (`topLine` reads the footnotes section's line at the end).
    const p = page && vp ? yToLine(this.anchors(page, vp.max + vp.height), vp.top) : null;
    return `editor line ${e.toFixed(1)} · preview line ${p?.toFixed(1) ?? '—'}`;
  });

  constructor(private readonly o: ScrollSyncOptions) {
    o.view.scrollDOM.addEventListener('scroll', () => this.editorScrolled(), { passive: true });
  }

  /** `sync.scroll` (§9, live). */
  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    this.pending = null;
    this.cursorPending = false;
    if (on) this.followReference();
  }

  /** `preview.cursorMarker` (§9, live). */
  setMarker(on: boolean): void {
    if (on === this.marker) return;
    this.marker = on;
    this.markerPending = true;
    this.request();
  }

  /** The view changed: the marker shows in Split only; entering Split re-anchors. */
  viewChanged(): void {
    this.markerPending = true;
    this.request();
  }

  /**
   * A view switch into Split (§6): the other pane is placed from `driver`
   * now (if the preview is shown), and re-anchored from it later.
   */
  align(driver: Side): void {
    this.reference = driver;
    this.pending = null;
    this.followReference();
  }

  /**
   * The preview was placed on purpose ("Reveal in preview"): it keeps its
   * place after layout changes until the next edit or editor scroll.
   */
  previewPlaced(): void {
    this.reference = 'preview';
    this.pending = null;
  }

  /**
   * Scrolls the editor for the app (a jump to source, §9): its scroll event
   * is not a user scroll, so the preview doesn't follow it.
   */
  scrollEditor(top: number): void {
    const s = this.o.view.scrollDOM;
    s.scrollTop = top;
    this.echo.set(s.scrollTop);
  }

  /** The document changed: the editor is the reference again. */
  docChanged(): void {
    this.reference = 'editor';
  }

  /** Selection changed; `user` = by a keyboard / pointer move (cursor sync). */
  selectionChanged(user: boolean): void {
    if (user && this.enabled) this.cursorPending = true;
    this.markerPending = true;
    this.request();
  }

  /** The user scrolled the preview (its own adjustments excluded). */
  previewScrolled(): void {
    if (!this.active() || !this.lock.user('preview')) return;
    this.pending = 'preview';
    this.reference = 'preview';
    this.request();
  }

  /**
   * A render or layout change of the preview, in its frame before paint: the
   * preview follows the editor again, unless the user is driving the preview
   * or scrolled it last (its layout anchor keeps it in place).
   */
  previewLayoutChanged(): void {
    this.markerPending = true;
    if (this.active() && this.lock.holder() !== 'preview' && this.reference === 'editor')
      this.previewFromEditor();
    this.frame();
  }

  private editorScrolled(): void {
    if (this.echo.isEcho(this.o.view.scrollDOM.scrollTop)) return;
    if (!this.active() || !this.lock.user('editor')) return;
    this.pending = 'editor';
    this.reference = 'editor';
    this.request();
  }

  private active(): boolean {
    return this.enabled && this.o.split() && this.o.page() !== null;
  }

  private followReference(): void {
    if (!this.active()) return;
    if (this.reference === 'editor') this.previewFromEditor();
    else this.editorFromPreview();
  }

  private request(): void {
    if (this.frameQueued) return;
    this.frameQueued = true;
    requestAnimationFrame(() => {
      this.frameQueued = false;
      this.frame();
    });
  }

  /** Follows the pending driver, then cursor sync and the marker. */
  private frame(): void {
    const page = this.o.page();
    const active = this.active();
    if (active && page) {
      if (this.pending === 'editor') this.previewFromEditor();
      else if (this.pending === 'preview') this.editorFromPreview();
      if (this.cursorPending) this.revealCursor(page);
    }
    this.pending = null;
    this.cursorPending = false;
    if (this.markerPending && page) {
      this.markerPending = false;
      const line =
        this.marker && this.o.split()
          ? this.o.view.state.doc.lineAt(this.o.view.state.selection.main.head).number
          : null;
      if (line !== this.markerLine) {
        this.markerLine = line;
        page.setCursorLine(line);
      }
    }
  }

  /** Preview anchors, rebuilt when the position table, line count or page height changed. */
  private anchors(page: PreviewApi, height: number): MapAnchor[] {
    const table = page.positions();
    const lines = this.o.view.state.doc.lines;
    const c = this.anchorsOf;
    if (c && c.table === table && c.lines === lines && c.height === height) return c.pts;
    const pts = buildAnchors(table, lines, height);
    this.anchorsOf = { table, lines, height, pts };
    return pts;
  }

  private editorState(): ScrollState {
    const s = this.o.view.scrollDOM;
    return {
      top: s.scrollTop,
      max: Math.max(s.scrollHeight - s.clientHeight, 0),
      height: s.clientHeight,
    };
  }

  private previewFromEditor(): void {
    const page = this.o.page();
    if (!page) return;
    const t = performance.now();
    const view = this.o.view;
    const pad = view.documentPadding.top;
    const p = page.viewport();
    const pts = this.anchors(page, p.max + p.height);
    if (pts.length < 2) return;
    const target = follow(this.editorState(), p.max, (top) =>
      lineToY(pts, editorLineAt(view, top - pad)),
    );
    if (Math.abs(target - p.top) >= 1) page.scrollTo(target);
    this.perf.followed(performance.now() - t);
  }

  private editorFromPreview(): void {
    const page = this.o.page();
    if (!page) return;
    const t = performance.now();
    const view = this.o.view;
    const pad = view.documentPadding.top;
    const p = page.viewport();
    const pts = this.anchors(page, p.max + p.height);
    if (pts.length < 2) return;
    const e = this.editorState();
    const target = follow(p, e.max, (top) => editorHeightOf(view, yToLine(pts, top)) + pad);
    if (Math.abs(target - e.top) >= 1) {
      const s = view.scrollDOM;
      s.scrollTop = target;
      this.echo.set(s.scrollTop);
    }
    this.perf.followed(performance.now() - t);
  }

  /** Cursor sync (§9): the cursor's line into view in the preview, only if it isn't. */
  private revealCursor(page: PreviewApi): void {
    const state = this.o.view.state;
    const line = state.doc.lineAt(state.selection.main.head).number;
    const p = page.viewport();
    const pts = this.anchors(page, p.max + p.height);
    if (pts.length < 2) return;
    const top = revealTop(lineToY(pts, line), lineToY(pts, line + 1), p);
    if (top === null) return;
    // A follower scroll: the preview's echo of it is ignored, and so is the
    // preview for the lock's duration.
    this.lock.user('editor');
    page.scrollTo(top);
  }
}

/**
 * `sync · N follows · p95 · max` per gesture (`debug.perf`): time to compute
 * and set the follower's position.
 */
class SyncPerf {
  private times: number[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** `where`: the top lines of both panes when the gesture ends. */
  constructor(private readonly where: () => string) {}

  followed(ms: number): void {
    this.times.push(ms);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.end(), GESTURE_END_MS);
  }

  private end(): void {
    const xs = this.times.sort((a, b) => a - b);
    this.times = [];
    if (xs.length < 2) return;
    const p95 = xs[Math.min(xs.length - 1, Math.floor(xs.length * 0.95))] ?? 0;
    perfLog(
      `sync · ${xs.length} follows · p95 ${p95.toFixed(1)} ms · max ${(xs.at(-1) ?? 0).toFixed(1)} ms · ` +
        this.where(),
    );
  }
}
