import type { JumpRequest } from './jump';
import type { View } from './layout';
import type { PreviewCaches } from './lru';
import type { BlockPosition } from '../preview/positions';
import type { Appearance, Palette, ThemeMode } from './theme';

/**
 * The calls between the app and its preview iframe. Same origin (§7): each
 * side reaches the other's `window` directly, no `postMessage` protocol.
 */

/** How the preview turns a relative `src` into a loadable URL (`pome-file://`, §7). */
export interface ResourceResolver {
  /** Folder of the document (absolute), `null` for an untitled one. */
  dir: string | null;
  /** The document's own path, `null` when untitled (links to it just scroll). */
  file: string | null;
  /** URL serving the file at this absolute path. */
  url: (path: string) => string;
}

/** A top-level block of a render (`pome-render`'s `Block`, §8). */
export interface Block {
  /** Content hash, position-independent: equal key = same block. */
  key: string;
  line: number;
  end: number;
  /** Outer HTML without the block's own `data-src-*`. */
  html: string;
}

/** A heading of a render (`pome-render`'s `Heading`). */
export interface Heading {
  level: number;
  text: string;
  /** The `id` of the heading element. */
  id: string;
  line: number;
}

/** What the preview features read from a render besides its blocks. */
export interface RenderInfo {
  headings: Heading[];
}

/** Code block mode (RENDERING_SPEC §7). */
export type CodeMode = 'scroll' | 'wrap' | 'wide';

/**
 * Preview preferences (RENDERING_SPEC §17): `preview.*` settings (EDITOR_SPEC
 * §7), pushed by the app on load and on every settings change.
 */
export interface PreviewPrefs {
  toc: boolean;
  justify: boolean;
  /** Document language (hyphenation), a BCP 47 tag. */
  language: string;
  /** Mode of every code block, `w` (RENDERING_SPEC §7). */
  codeMode: CodeMode;
  /** Line numbers in code blocks, `l`. */
  lineNumbers: boolean;
  /** Tables at full width, `e` (RENDERING_SPEC §8). */
  tablesWide: boolean;
  /** Minimap at ≥ 1000 px, `m` (RENDERING_SPEC §13). */
  minimap: boolean;
  /**
   * Remote images (EDITOR_SPEC §7): the setting, or `allow` once "Load
   * remote images" was clicked in this window.
   */
  remoteImages: 'allow' | 'block';
  /** Zen mode (EDITOR_SPEC §4.1): the toolbar hidden. */
  zen?: boolean;
}

/** A shortcut listed by the preview's help overlay. */
export interface Shortcut {
  /** Platform display (`T`, `?`, `⌘F`). */
  keys: string;
  title: string;
  /** Its command: a click on the row runs it (EDITOR_SPEC §7, single keys off). */
  command: string;
}

/** The preview's state when one of its keys is forwarded to the app. */
export interface PreviewKeyState {
  /** The key went to a field of the iframe (find input…). */
  typing: boolean;
  /** The zoom viewer is open. */
  zoom: boolean;
}

/** What `show` did, for the perf log. */
export interface ShowResult {
  /** Time taken (diff + DOM + scroll anchoring), ms. */
  ms: number;
  kept: number;
  inserted: number;
  removed: number;
  rebuilt: boolean;
}

/** Exposed by the preview page as `window.pomePreview`. */
export interface PreviewApi {
  /** Shows a whole render, patching only the blocks that changed (§8). */
  show: (blocks: Block[], resources: ResourceResolver, info: RenderInfo) => ShowResult;
  /** Shows (or hides, with `null`) the "render failed" badge. */
  setError: (message: string | null) => void;
  /**
   * App-wide theme (§10): the mode forced through the stylesheets' media
   * rules, the palette (`github` when omitted: print) on `<html data-palette>`.
   */
  setTheme: (mode: ThemeMode, appearance: Appearance, palette?: Palette) => void;
  /** Source line at the top of the view (fractional), `null` if empty. */
  topLine: () => number | null;
  /**
   * Scrolls so this source line is at height `at` of the view (0 = top:
   * per-file state §11; a view switch keeping the cursor's height §6).
   */
  scrollToLine: (line: number, at: number) => void;
  setPrefs: (prefs: PreviewPrefs) => void;
  /** The view of the pane (no top TOC in Split, EDITOR_SPEC §6). */
  setView: (view: View) => void;
  /** A toast inside the preview (RENDERING_SPEC §5). */
  toast: (message: string) => void;
  /** Opens / closes the help overlay. */
  toggleHelp: () => void;
  /** `j` / `k`: next (`1`) / previous (`-1`) h1–h3 (RENDERING_SPEC §16). */
  jumpHeading: (direction: 1 | -1) => void;
  /** `/`, `Mod+F`: opens find in page and focuses its field (RENDERING_SPEC §15). */
  openFind: () => void;
  /**
   * Print (RENDERING_SPEC §18): the article in the light theme, its diagrams
   * drawn, as a standalone copy with the print styles (the app prints it).
   */
  printCopy: () => Promise<PrintCopy>;
  /**
   * Top / height (page px) and source lines of each top-level block, as of
   * the last layout (EDITOR_SPEC §13.1; scroll sync reads it, step 16).
   */
  positions: () => readonly BlockPosition[];
  /** Scroll position, largest `scrollTop` and viewport height of the page (scroll sync, §9). */
  viewport: () => { top: number; max: number; height: number };
  /** Scrolls instantly as a follower: not reported back by `previewScrolled`. */
  scrollTo: (top: number) => void;
  /** The editor cursor's line for the cursor marker (§9), `null` = none. */
  setCursorLine: (line: number | null) => void;
  /** "Reveal in preview" (§9): the element holding `line` near the top third, flashed. */
  reveal: (line: number) => void;
  /**
   * Follow link on an image of the source (§5.6): the zoom viewer on the image
   * written at `line` with target `href`; `false` if no such image is shown.
   */
  zoomImage: (line: number, href: string) => boolean;
}

/** What the app needs to print the preview. */
export interface PrintCopy {
  /** Stylesheets of the page, light theme, as CSS text. */
  css: string;
  /** `@font-face` rules (they don't work inside a shadow root). */
  fonts: string;
  /** A deep copy of the article (diagram shadow roots inlined). */
  article: HTMLElement;
}

/** Exposed by the app as `window.pomeApp`, called by the preview. */
export interface AppBridge {
  /**
   * A key pressed with the preview focused, for the app's keybinding
   * dispatcher (§7); `true` = handled by the app. The state decides the
   * single-key shortcuts' `when` (RENDERING_SPEC §16).
   */
  previewKey: (e: KeyboardEvent, state: PreviewKeyState) => boolean;
  /** Runs an app command (preview toolbar buttons); `false` if disabled. */
  runCommand: (id: string) => boolean;
  /** The preview shortcuts of the keymap, for the help overlay. */
  previewShortcuts: () => Shortcut[];
  /** A line for the `debug.perf` log (highlight timings…). */
  perfLog: (line: string) => void;
  /** The window's preview caches: a reloaded iframe finds them warm (§13.1). */
  caches: () => PreviewCaches;
  /** Links (§7): `http(s)` / `mailto` in the system browser. */
  openExternal: (url: string) => Promise<void>;
  /** A local markdown file in a tab of this window, at its `#anchor` if any (§7). */
  openMarkdown: (path: string, anchor: string | null) => Promise<void>;
  /** Any other local file, shown in Finder (never opened). */
  reveal: (path: string) => Promise<void>;
  /** "Load remote images" in the preview's banner: allowed for this window. */
  loadRemoteImages: () => void;
  /** The user scrolled the preview (scroll events of our own scrolls excluded, §9). */
  previewScrolled: () => void;
  /**
   * A render or layout change of the preview, in its animation frame before
   * paint: scroll sync re-anchors (§9).
   */
  previewLayoutChanged: () => void;
  /** `Mod+Click` in the preview (§9): the editor cursor to that source. */
  jumpToSource: (req: JumpRequest) => void;
  /** Search history shared with the editor's find (§5.5), most recent first. */
  findHistory: () => readonly string[];
  /** A query searched in the preview's find, for the history. */
  addFindQuery: (query: string) => void;
}

declare global {
  interface Window {
    pomePreview?: PreviewApi;
    pomeApp?: AppBridge;
  }
}
