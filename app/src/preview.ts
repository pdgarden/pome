import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type { Block, Heading, PreviewApi, PreviewPrefs } from './bridge';
import type { View } from './layout';
import { afterNextPaint, perfLog } from './perf';
import { RenderScheduler } from './render-scheduler';
import type { Appearance, Palette, ThemeMode } from './theme';

/** Debounce of §8 (setting later, step 08). */
const DEBOUNCE_MS = 150;
const MAX_WAIT_MS = 500;
/**
 * Above this size (UTF-16 code units, ≈ bytes for markdown) the preview is
 * paused until "Render anyway" (§13 targets, decided in step 05).
 */
export const LARGE_FILE = 5 * 1024 * 1024;

/** `render_preview` response (see `preview.rs`). */
interface RenderPayload {
  blocks: Block[];
  headings: Heading[];
  renderMs: number;
}

interface Rendered {
  payload: RenderPayload;
  /** Request → response, IPC and JSON decoding included. */
  roundTripMs: number;
}

export interface PreviewOptions {
  /** Document id: `pome-file://` serves only this document's folder (step 22). */
  doc: string;
  /** Current editor text. */
  text: () => string;
  /** Its length, checked on every change (cheap, unlike `text`). */
  size: () => number;
  /** Folder of the document, for relative images; `null` when untitled. */
  dir: () => string | null;
  /** The document's path, `null` when untitled. */
  file: () => string | null;
  /** Theme applied in the iframe before it is shown. */
  theme: () => [ThemeMode, Appearance, Palette];
  /** Preview preferences and view, pushed on load (then on change). */
  prefs: () => PreviewPrefs;
  view: () => View;
  /** The preview got keyboard focus (click, `F6`). */
  onFocus: () => void;
  /** The preview should have keyboard focus once it can take it (first render shown). */
  wantsFocus: () => boolean;
}

export interface Preview {
  /** The document changed: re-render after the debounce (only while active). */
  changed: () => void;
  /**
   * Visible or not (§6): an inactive preview does not render at all; the
   * iframe is created on first activation and catches up on each one.
   */
  setActive: (active: boolean) => void;
  setTheme: (mode: ThemeMode, appearance: Appearance, palette: Palette) => void;
  setPrefs: (prefs: PreviewPrefs) => void;
  setView: (view: View) => void;
  /** Calls the page once it is loaded (no-op before: commands of a preview not shown yet). */
  page: () => PreviewApi | null;
  /** The page once it shows a render (scroll sync reads its layout), else `null`. */
  shownPage: () => PreviewApi | null;
  focus: () => void;
  /** Source line at the top of the preview, `null` before the first render. */
  topLine: () => number | null;
  /** Scrolls to a source line once the first render is shown (§11). */
  restoreLine: (line: number) => void;
  /**
   * Shows source line `line` at height `at` (0–1) of the view: now if the
   * preview shows an up-to-date render, else after the next one (§6).
   */
  scrollToLine: (line: number, at: number) => void;
  /** Runs `f` with the page now if it shows an up-to-date render, else after the next one. */
  whenShown: (f: (page: PreviewApi) => void) => void;
  /** Destroys the iframe and loads a new one (debug; the caches stay warm). */
  reload: () => void;
  /** Removes the iframe for good (closed tab, released background preview). */
  dispose: () => void;
}

/**
 * Generation sent to the render thread: window-wide and only increasing. The
 * thread remembers each document's last one, which outlives a preview: a
 * released then recreated preview (or `reload`) has a new scheduler counting
 * from 1 again, whose renders would all be answered "superseded" — a blank
 * preview. Seeded from the clock so a reloaded window page keeps increasing too.
 */
let wireGeneration = Date.now() * 1000;

/**
 * A whole-document render on the stream `doc` (one per document and
 * consumer: a newer request supersedes only its own stream's).
 */
export async function renderDocument(doc: string, text: string): Promise<RenderPayload | null> {
  return (await render(doc, text))?.payload ?? null;
}

async function render(doc: string, text: string): Promise<Rendered | null> {
  const start = performance.now();
  // One render stream per document: tabs don't supersede each other's renders.
  const generation = ++wireGeneration;
  const bytes = await invoke<ArrayBuffer>('render_preview', { doc, text, generation });
  if (bytes.byteLength === 0) return null; // superseded
  const payload = JSON.parse(new TextDecoder().decode(bytes)) as RenderPayload;
  return { payload, roundTripMs: performance.now() - start };
}

/**
 * The live preview (§7, §8): a same-origin iframe loading `preview.html`,
 * fed with whole-document renders from the Rust render thread.
 */
export function createPreview(parent: HTMLElement, o: PreviewOptions): Preview {
  let active = false;
  let stale = true;
  let scheduler: RenderScheduler<Rendered> | null = null;
  let iframe: HTMLIFrameElement | null = null;
  /** "Render anyway" was clicked: live again whatever the size. */
  let forced = false;
  let notice: HTMLElement | null = null;
  let frame: Frame | null = null;
  const waiting: Waiting = { line: null, afterRender: [] };

  const mount = (): void => {
    frame = mountFrame(parent, o, waiting);
    ({ iframe, scheduler } = frame);
  };

  const unmount = (): void => {
    frame?.scheduler.dispose();
    frame?.iframe.remove();
    frame = null;
    iframe = null;
    scheduler = null;
    stale = true;
  };

  /** Shows the "Preview paused" notice instead of rendering, if too large. */
  const paused = (): boolean => {
    const p = !forced && o.size() > LARGE_FILE;
    if (p && !notice) notice = pausedNotice(parent, renderAnyway);
    else if (!p && notice) {
      notice.remove();
      notice = null;
    }
    return p;
  };

  const catchUp = (): void => {
    if (!scheduler) mount();
    else if (stale) {
      scheduler.flush();
      if (frame) frame.awaiting = true;
    }
    stale = false;
  };

  /** The page if it shows a render of the current text, else `null`. */
  const current = (): PreviewApi | null =>
    frame?.shown && !frame.awaiting && !stale ? (iframe?.contentWindow?.pomePreview ?? null) : null;

  function renderAnyway(): void {
    forced = true;
    paused();
    if (active) catchUp();
  }

  return {
    changed() {
      if (active && !paused()) scheduler?.changed();
      else stale = true;
    },
    setActive(a) {
      active = a;
      if (a && !paused()) catchUp();
    },
    setTheme(mode, appearance, palette) {
      iframe?.contentWindow?.pomePreview?.setTheme(mode, appearance, palette);
    },
    setPrefs(prefs) {
      iframe?.contentWindow?.pomePreview?.setPrefs(prefs);
    },
    setView(v) {
      iframe?.contentWindow?.pomePreview?.setView(v);
    },
    page: () => iframe?.contentWindow?.pomePreview ?? null,
    shownPage: () => (frame?.shown ? (iframe?.contentWindow?.pomePreview ?? null) : null),
    focus() {
      if (!iframe) return;
      iframe.focus();
      iframe.contentWindow?.focus();
    },
    topLine() {
      return frame?.shown ? (iframe?.contentWindow?.pomePreview?.topLine() ?? null) : null;
    },
    restoreLine(line) {
      if (frame?.shown) iframe?.contentWindow?.pomePreview?.scrollToLine(line, 0);
      else waiting.line = { line, at: 0 };
    },
    scrollToLine(line, at) {
      const page = current();
      if (page) page.scrollToLine(line, at);
      else waiting.line = { line, at };
    },
    whenShown(f) {
      const page = current();
      if (page) f(page);
      else waiting.afterRender.push(f);
    },
    reload() {
      const line = this.topLine();
      unmount();
      if (line !== null) waiting.line = { line, at: 0 };
      perfLog('preview reloaded');
      if (active && !paused()) catchUp();
    },
    dispose() {
      active = false;
      unmount();
      notice?.remove();
      notice = null;
      waiting.afterRender = [];
    },
  };
}

/** What waits for the next render of one preview. */
interface Waiting {
  /**
   * Line to show after the next render (remembered preview scroll, a view
   * switch to a preview not rendered yet), at height `at` (0–1) of the view.
   */
  line: { line: number; at: number } | null;
  /** Run with the page after the next render ("Reveal in preview" from Editor view). */
  afterRender: ((page: PreviewApi) => void)[];
}

interface Frame {
  iframe: HTMLIFrameElement;
  scheduler: RenderScheduler<Rendered>;
  /** A render has been shown. */
  shown: boolean;
  /** A catch-up render is on its way: the one shown is stale. */
  awaiting: boolean;
}

function pausedNotice(parent: HTMLElement, renderAnyway: () => void): HTMLElement {
  const el = document.createElement('div');
  el.className = 'preview-paused';
  const text = document.createElement('p');
  text.textContent = 'Preview paused (large file)';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Render anyway';
  button.addEventListener('click', renderAnyway);
  el.append(text, button);
  parent.append(el);
  perfLog('preview paused (large file)');
  return el;
}

function mountFrame(parent: HTMLElement, o: PreviewOptions, waiting: Waiting): Frame {
  const iframe = document.createElement('iframe');
  iframe.src = 'preview.html';
  iframe.title = 'Preview';
  iframe.className = 'loading';
  let api: PreviewApi | null = null;
  /** A result that arrived before the iframe finished loading. */
  let pending: (() => void) | null = null;

  const whenReady = (f: (api: PreviewApi) => void): void => {
    if (api) f(api);
    else pending = () => api && f(api);
  };

  let painted = false;
  iframe.addEventListener('load', () => {
    perfLog('preview page loaded');
    const win = iframe.contentWindow;
    api = win?.pomePreview ?? null;
    if (!win || !api) {
      console.error('preview page did not load');
      return;
    }
    // Stylesheets are loaded now: the theme can rewrite their media rules.
    api.setTheme(...o.theme());
    api.setPrefs(o.prefs());
    api.setView(o.view());
    win.addEventListener('focus', o.onFocus);
    pending?.();
    pending = null;
  });

  const resources = {
    get dir() {
      return o.dir();
    },
    get file() {
      return o.file();
    },
    // The document id first: `resources.rs` serves only its folder.
    url: (path: string) => convertFileSrc(`${o.doc}/${path}`, 'pome-file'),
  };

  const scheduler = new RenderScheduler<Rendered>({
    debounceMs: DEBOUNCE_MS,
    maxWaitMs: MAX_WAIT_MS,
    text: o.text,
    render: (text) => render(o.doc, text),
    apply: ({ payload, roundTripMs }, generation) =>
      whenReady((p) => {
        const shown = p.show(payload.blocks, resources, { headings: payload.headings });
        p.setError(null);
        frame.shown = true;
        frame.awaiting = false;
        if (waiting.line !== null) {
          p.scrollToLine(waiting.line.line, waiting.line.at);
          waiting.line = null;
        }
        const queued = waiting.afterRender;
        waiting.afterRender = [];
        for (const f of queued) f(p);
        iframe.classList.remove('loading');
        const win = iframe.contentWindow;
        if (!painted && win) {
          painted = true;
          // A hidden (`loading`) iframe can't take the focus asked for before.
          if (o.wantsFocus()) {
            iframe.focus();
            win.focus();
          }
          // Same clock: the iframe is same-origin, but its `performance.now()`
          // has its own origin time.
          afterNextPaint(() => perfLog('preview first paint'), win);
        }
        perfLog(
          `render #${generation} · rust ${payload.renderMs.toFixed(1)} ms · ` +
            `ipc ${(roundTripMs - payload.renderMs).toFixed(1)} ms · ` +
            `round trip ${roundTripMs.toFixed(1)} ms · apply ${shown.ms.toFixed(1)} ms · ` +
            `${shown.rebuilt ? 'rebuilt' : 'diff'} kept ${shown.kept} / inserted ${shown.inserted} / ` +
            `removed ${shown.removed} · ${payload.blocks.length} blocks`,
        );
      }),
    fail: (error, generation) => {
      console.error(`preview render #${generation} failed:`, error);
      whenReady((p) => {
        p.setError(String(error));
        iframe.classList.remove('loading');
        // The last good render stays (§8): what waited for a render uses it.
        frame.awaiting = false;
        if (!frame.shown) return;
        const queued = waiting.afterRender;
        waiting.afterRender = [];
        for (const f of queued) f(p);
      });
    },
  });

  const frame: Frame = { iframe, scheduler, shown: false, awaiting: false };
  parent.append(iframe);
  scheduler.flush();
  return frame;
}
