// Preview iframe entry (EDITOR_SPEC §7): same-origin page driven by the app
// through `window.pomePreview`. The mdv port is a set of features plugged
// into `Page` (see page.ts); later steps add features, not structure.
import type { PreviewApi } from '../src/bridge';
import type { Appearance, Palette, ThemeMode } from '../src/theme';
import { Toasts } from '../src/toast';
import { installWebviewGuard } from '../src/webview-guard';
import { scrollToSourceLine, topSourceLine } from './anchor';
import { Anchors } from './anchors';
import { Chrome } from './chrome';
import { CursorMarker } from './cursor-marker';
import { CodeBlocks } from './code';
import { Footnotes } from './footnotes';
import { HeadingNav } from './headings-nav';
import { Help } from './help';
import { Highlighter, hljsEngine } from './highlight';
import { Jump } from './jump';
import { MathRenderer, temmlEngine } from './math';
import { Find } from './find';
import { Links } from './links';
import { RemoteImages } from './remote';
import { Reveal } from './reveal';
import { Visibility } from './visibility';
import { createPreviewCaches } from '../src/lru';
import { Diagrams, mermaidEngine } from './mermaid';
import { Minimap } from './minimap';
import { Overflow } from './overflow';
import { closeTopmost, Page } from './page';
import { printCopy } from './print';
import { Tables } from './tables';
import { setTheme } from './theme';
import { Toc } from './toc';
import { blockHolding, markerTarget } from './cursor-marker';
import { imageFor, Zoom } from './zoom';

const content = document.getElementById('content');
const badge = document.getElementById('pome-error');
const toastRoot = document.getElementById('toasts');
if (!content || !badge || !toastRoot) throw new Error('preview page markup missing');

const toasts = new Toasts(toastRoot);
const page = new Page(content, {
  toast: (message) => toasts.show(message),
  app: () => window.parent.pomeApp,
});
const help = new Help();
const nav = new HeadingNav();
// Owned by the app window: a reloaded or recreated iframe finds them warm
// (EDITOR_SPEC §13.1). Same origin: the objects themselves, no copies.
const caches = window.parent.pomeApp?.caches() ?? createPreviewCaches();
const visibility = new Visibility();
const near = (node: Element): boolean => visibility.near(node);
const highlighter = new Highlighter({
  engine: hljsEngine(),
  cache: caches.highlight,
  near,
  done: ({ blocks, cached, ms }) =>
    window.parent.pomeApp?.perfLog(
      `highlight · ${blocks} blocks in ${ms.toFixed(1)} ms · ${cached} from cache`,
    ),
});
const overflow = new Overflow();
/** Logs when a lazy library chunk arrives (a document without math / diagrams loads neither). */
const timed =
  <T>(name: string, load: () => Promise<T>) =>
  (): Promise<T> => {
    const start = performance.now();
    return load().then((m) => {
      page.perfLog(`chunk · ${name} loaded in ${(performance.now() - start).toFixed(0)} ms`);
      return m;
    });
  };
const diagrams = new Diagrams({
  load: timed('mermaid', mermaidEngine()),
  cache: caches.mermaid,
  near,
  done: ({ drawn, cached, failed, ms }) =>
    page.perfLog(
      `mermaid · ${drawn} drawn in ${ms.toFixed(1)} ms · ${cached} from cache · ${failed} failed`,
    ),
});
const zoom = new Zoom({ diagramSvg: (box) => diagrams.svgOf(box) });
// Find matches are marked on the minimap (R §15), redrawn when they change.
const find = new Find({ changed: () => minimap.schedule() });
const minimap = new Minimap({ marks: () => find.hits });
const cursorMarker = new CursorMarker();
const reveal = new Reveal();
page.use(
  visibility,
  new Chrome(),
  new RemoteImages(),
  new Links(),
  new Toc(document),
  new Anchors(),
  nav,
  zoom,
  help,
  find,
  minimap,
  new Footnotes(document),
  new MathRenderer({ load: timed('temml', temmlEngine()), cache: caches.math, near }),
  diagrams,
  overflow,
  new CodeBlocks(overflow, highlighter),
  new Tables(overflow),
  cursorMarker,
  reveal,
  new Jump(),
);

function applyTheme(mode: ThemeMode, appearance: Appearance, palette: Palette = 'github'): void {
  setTheme(mode, appearance, palette);
  page.themeChanged(mode, appearance, palette);
}

const api: PreviewApi = {
  show: (blocks, resources, info) => page.show(blocks, resources, info),
  setError(message) {
    badge.hidden = message === null;
    badge.title = message ?? '';
  },
  setTheme: applyTheme,
  topLine: () => topSourceLine(page.elements()),
  scrollToLine: (line, at) => scrollToSourceLine(page.elements(), line, page.scroller, at),
  setPrefs: (prefs) => page.setPrefs(prefs),
  setView: (view) => page.setView(view),
  toast: (message) => page.toast(message),
  toggleHelp: () => help.toggle(),
  jumpHeading: (direction) => nav.jump(direction),
  openFind: () => find.open(),
  printCopy: () =>
    printCopy({
      article: content,
      theme: () => [page.mode, page.appearance, page.palette],
      setTheme: applyTheme,
      diagramsIdle: () => diagrams.idle,
    }),
  positions: () => page.positions.get(),
  viewport: () => page.viewport(),
  scrollTo: (top) => page.scrollTo(top),
  setCursorLine: (line) => cursorMarker.set(line),
  reveal: (line) => reveal.reveal(line),
  zoomImage(line, href) {
    const holding = blockHolding(page.positions.get(), line);
    if (!holding) return false;
    // The deepest element holding the line, else its block (a multi-line paragraph).
    const inner = markerTarget(holding.el, line);
    const images = [...inner.querySelectorAll('img')];
    const img = imageFor(images.length ? images : [...holding.el.querySelectorAll('img')], href);
    return img !== null && zoom.openImage(img);
  },
};
window.pomePreview = api;

/** Typing in a field of the page: no single-key shortcut (RENDERING_SPEC §16). */
const typing = (t: EventTarget | null): boolean =>
  t instanceof Element && t.closest('input, textarea, select, [contenteditable]') !== null;

/**
 * `Esc` closes, in this order (RENDERING_SPEC §16, EDITOR_SPEC §7): the zoom
 * viewer, the help, find; with none open it goes to the app, whose last entry
 * moves the focus back to the editor in Split.
 */
const layers = [zoom, help, find];

// Events inside the iframe never reach the app's window: a key the page
// doesn't handle goes to the app's dispatcher, which holds the preview
// shortcuts too (`when: previewFocus…`, the one place for their rules).
window.addEventListener(
  'keydown',
  (e) => {
    if (e.defaultPrevented) return;
    const esc = e.key === 'Escape' && !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);
    const handled =
      (esc && !e.isComposing && closeTopmost(layers)) ||
      page.key(e) ||
      window.parent.pomeApp?.previewKey(e, { typing: typing(e.target), zoom: zoom.isOpen });
    if (!handled) return;
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);
installWebviewGuard();

// Clicking anywhere in the preview gives it keyboard focus (§6), even on
// non-focusable content.
document.addEventListener('pointerdown', () => window.focus(), true);
