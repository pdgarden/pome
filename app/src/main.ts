import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { message, open as openDialog } from '@tauri-apps/plugin-dialog';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import type { EditorSelection, EditorState, Extension } from '@codemirror/state';
import type { PreviewKeyState } from './bridge';
import { jumpPosition, type JumpRequest } from './jump';
import { CommandRegistry, evaluateWhen, OVERLAY_ATTR, type Context } from './commands';
import { Debouncer } from './debounce';
import {
  encodingLabel,
  windowTitle,
  type Notice,
  type OpenedDocument,
  type OpenRequest,
  type OpenRequestEvent,
} from './document';
import { menuAccelerators } from './menu-keys';
import {
  createEditorState,
  initialScroll,
  richOf,
  setEditorCompletion,
  setEditorDark,
  setEditorKeys,
  setEditorLanguage,
  setEditorMode,
  windowConfigEffects,
  type WindowConfig,
} from './editor';
import {
  convertIndentation,
  detectIndentation,
  indentationLabel,
  resolveIndentation,
  setIndentation,
  type EditorConfig,
} from './indentation';
import { DoubleEscape } from './zen';
import { clampZoom, zoomLabel, zoomStep } from './zoom';
import { markdownCompletion, type CompletionHost } from './completion';
import { setClipboardReader } from './md-commands';
import { insertFiles, setPasteHost, type Inserted } from './md-paste';
import { FileSession } from './file-session';
import {
  captureEditor,
  restoreSpec,
  sanitize,
  scrollToLineEffect,
  topLine,
  type FileState as TabFileState,
} from './file-state';
import {
  formatKeybinding,
  KeybindingDispatcher,
  previewBindings,
  type Keybinding,
} from './keybindings';
import type { MergeOptions, UserEntry } from './user-keys';
import { defaultKeymapFor } from './keymap';
import { EDIT_COMMANDS } from './edit-commands';
import { editInField } from './field-edit';
import { jumpTo, sourceHeadings } from './headings';
import type { Place } from './finder/api';
import type { Finder } from './finder/popup';
import { pushQuery, type FindHistoryStore } from './find-history';
import type { FindHost } from './find-panel';
import type * as FindPanel from './find-panel';
import type * as TabSwitcher from './tab-switcher';
import { linkAt, type SourceLink } from './link-at';
import { goBack, goForward, recordStop } from './nav-history';
import type { Heading } from './bridge';
import { editorKeymap } from './editor-keys';
import {
  nextInCycle,
  clampOutline,
  outlineBlocked,
  paneOf,
  previewShown,
  VIEWS,
  type PaneId,
  type View,
  type ViewState,
} from './layout';
import {
  afterNextPaint,
  installKeyLatency,
  perfLog,
  setPerfEnabled,
  webviewFeatures,
} from './perf';
import { createPreviewCaches } from './lru';
import { createPreview, LARGE_FILE, renderDocument, type Preview } from './preview';
import type { RecentFolder } from './recent-pick';
import type { SettingsPickOptions } from './change-setting';
import type { SettingsSchema } from './settings-editor';
import type { Outline } from './outline';
import type { RichRenderHandle } from './tab';
import { Tab } from './tab';
import { ClosedTabs, previewsToRelease, TabList } from './tab-list';
import { nextUntitled, relativeTo, tabLabels } from './tab-labels';
import type { TabBar, TabItem } from './tab-bar';
import { CrossNav, type NavSpot } from './cross-nav';
import {
  codeModeLabel,
  displayHint,
  displayOn,
  editorDisplay,
  indentSettings,
  nextCodeMode,
  onSaveOptions,
  previewPrefs,
  initialView,
  problemsMessage,
  resolveDefaultView,
  toggledDisplay,
  usableView,
  type DisplayToggle,
  type Settings,
  type SettingsPayload,
} from './settings';
import { ScrollSync } from './scroll-sync';
import { StatusBar, VIEW_LABELS } from './statusbar';
import { selectionInfo, selectionText } from './selection-info';
import { stepWindow, type WindowItem } from './window-bar';
import { THEMES, Theme, themeCommand, themeLabel, type ThemeName } from './theme';
import { ProblemToast, Toasts } from './toast';
import { ViewSwitcher } from './view-switch';
import { Views } from './views';
import { installWebviewGuard, isMac } from './webview-guard';

perfLog('navigation start', 0);
perfLog('frontend loaded');
installWebviewGuard();

/** Errors and warnings go to the log (§13.6), never document content. */
function logToFile(level: 'error' | 'warn', message: string): void {
  void invoke('log_message', { level, message }).catch(() => undefined);
}
window.addEventListener('error', (e) =>
  logToFile('error', `${e.message} (${e.filename}:${e.lineno})`),
);
window.addEventListener('unhandledrejection', (e) =>
  logToFile('error', `unhandled rejection: ${String(e.reason)}`),
);

const mac = isMac();
const appWindow = getCurrentWebviewWindow();
// Applies `<html data-theme>` now, while the window is still hidden (§3: no
// flash of the wrong theme).
const theme = new Theme();
const toastRoot = document.getElementById('toasts');
if (!toastRoot) throw new Error('shell markup missing');
const toasts = new Toasts(toastRoot);

/** The tabs of this window (§4.1); the active one is in `view`. */
const tabs = new TabList<Tab>();
/** The window's one editor view (§13.1), showing the active tab's state. */
let view: EditorView | undefined;
let views: Views | undefined;
let statusBar: StatusBar | undefined;
let sync: ScrollSync | undefined;
let switcher: ViewSwitcher | undefined;
/** Title + path last sent to the window (the path also sets the image folder). */
let shownState = '';
let hint: string | null = null;
/** The preview is created only once the window is shown (§13.1). */
let started = false;
let req: OpenRequest | undefined;
let settings: Settings | undefined;
/**
 * Window configuration generation (settings, theme, Zen): the active tab's
 * state is reconfigured at once, the others when they are activated.
 */
let configGen = 0;
/** The problems of `settings.json` / `keybindings.json` (§10, §11). */
const settingsProblems = new ProblemToast(toasts, [
  { label: 'Open settings', run: () => commands.execute('settings.open') },
]);
const keyProblems = new ProblemToast(toasts, [
  {
    label: 'Open keyboard shortcuts',
    run: () => commands.execute('settings.openKeybindings'),
  },
]);
/** Told when settings are applied while a settings pick is open (Change Setting…). */
let settingsPick: (() => void) | undefined;
/** `debug.perf` forced by the environment / command line, whatever the setting. */
let perfForced = false;
/** State of the preview when one of its keys is being dispatched (§7). */
let previewKeyState: PreviewKeyState = { typing: false, zoom: false };
/** Palette commands, most recently used first (§10, `state.json`). */
let recentCommands: string[] = [];
/** Zen mode (§4.1) of the active tab: a toggle over Editor or Rich, per tab. */
let zen = false;
/** The views Zen applies to (§4.1): Editor and Rich (a `when` clause). */
const ZEN_VIEWS = "view == 'editor' || view == 'rich'";
const zenEscape = new DoubleEscape();
/** UI zoom factor (§13.5), app-wide in `state.json`. */
let zoom = 1;
/** Closed tabs, for "Reopen closed tab" (§4.1). */
const closedTabs = new ClosedTabs();
/** Back / forward across tabs (§5.6). */
const crossNav = new CrossNav();
/** `Ctrl` is held (last key event): `Ctrl+Tab` keeps its list open (§4.1). */
let ctrlHeld = false;
/** The tab bar, once loaded (shown with a second tab, `tabBar` setting). */
let tabBar: TabBar | null = null;
let tabBarLoading = false;
/** The outline panel (§5.6), once shown a first time. */
let outline: Outline | null = null;
let outlineLoading = false;
/** Its width in the current layout, `0` when hidden. */
let outlineWidth = 0;
/** Lazy modules used synchronously once loaded. */
/** Root folder of this window (§4.1): relative paths, untitled documents' images. */
let windowRoot = '';
/** Windows of the process (status bar item when > 1). */
/** The window bar: every window, in opening order (§4.1). */
let windowItems: WindowItem[] = [];
/** Selection info cache: computed once per selection (§10). */
let selectionShown: { sel: EditorSelection; text: string | null } | undefined;
/** Default bindings `keybindings.json` removed (shown in the `F1` reference). */
let removedBindings: Keybinding[] = [];
/** Bumped by each `keybindings.json` load: a slower older one is dropped. */
let keybindingsGen = 0;
/** Dirty documents last told to Rust (the quit question, §4.2). */
let shownDirty = '';
/** `open-request`s that arrived before the window was ready. */
const earlyRequests: OpenRequestEvent[] = [];
let findModule: typeof FindPanel | null = null;
/** The Rich view's extension (RICH_SPEC §2), loaded on first use (§13.1). */
let richExt: Extension | null = null;
let richModule: typeof import('./rich') | null = null;
let richLoading: Promise<void> | null = null;

/** Loads the Rich chunk (extension + stylesheet) once. */
function loadRich(): Promise<void> {
  richLoading ??= import('./rich').then((m) => {
    richExt = m.richExtension({
      emoji: (names) => invoke<(string | null)[]>('emoji_shortcodes', { names }),
      caches: previewCaches,
      blockRemote: () => !remoteImagesAllowed && settings?.['preview.remoteImages'] === 'block',
      appearance: () => [theme.appearance, theme.palette],
      loadRemoteImages: () => window.pomeApp?.loadRemoteImages(),
      followHref: (ed, href, at) => void followLink(ed, { href, image: false, from: at, to: at }),
      largeFile: LARGE_FILE,
      perfLog: (line) => perfLog(line),
    });
    richModule = m;
    perfLog('rich · loaded');
  });
  return richLoading;
}

/**
 * The active tab's Rich render (RICH_SPEC §2): running while it is shown in
 * Rich, stopped otherwise (its preview, if any, renders on its own).
 */
function syncRichRender(): void {
  const tab = cur();
  if (!tab || !view) return;
  if (richActive() && !tab.json && richModule) ensureRichRender(tab, richModule).setActive(true);
  else tab.richRender?.setActive(false);
}

function ensureRichRender(tab: Tab, m: typeof import('./rich')): RichRenderHandle {
  return (tab.richRender ??= m.createTabRender({
    doc: tab.id,
    text: () => tab.state.doc.toString(),
    size: () => tab.state.doc.length,
    dir: () => dirOf(tab.session.doc.path ?? tab.diskOf) ?? (windowRoot || null),
    file: () => tab.session.doc.path ?? tab.diskOf,
    view: () => (tab.active ? (view ?? null) : null),
    banners: tab.banners,
    render: renderDocument,
    largeFile: LARGE_FILE,
    perfLog,
  }));
}

/** Rich widgets drawn again (theme, remote images). */
function redrawRich(): void {
  if (view && richActive()) richModule?.redraw(view);
}

/** `rich.enabled` (RICH_SPEC §3 "Rollout"). */
function richEnabled(): boolean {
  return settings?.['rich.enabled'] ?? true;
}

/** The active tab is shown in Rich, with its extension loaded. */
function richActive(): boolean {
  return views?.state.view === 'rich' && richExt !== null;
}
let switcherModule: typeof TabSwitcher | null = null;
/** The finder, once loaded, and what gets the window's keys while it is open. */
let finder: Finder | null = null;
let finderKeys: ((e: KeyboardEvent) => boolean) | null = null;

/** The finder's own keys win over every shortcut (FINDER_SPEC §9). */
function finderTook(e: KeyboardEvent): boolean {
  if (!finderKeys?.(e)) return false;
  dispatcher.cancelChord();
  return true;
}

/** The active tab (`undefined` only before the first one). */
function cur(): Tab | undefined {
  return tabs.active ?? undefined;
}

/** The active tab's preview, if it has one. */
function curPreview(): Preview | null {
  return cur()?.preview ?? null;
}

/** Every preview of the window (settings, theme and prefs reach them all). */
function previews(): Preview[] {
  return tabs.tabs.flatMap((t) => (t.preview ? [t.preview] : []));
}
/** Search history shared by the editor and preview finds (§5.5, `state.json`). */
let findHistory: string[] = [];
const findHistoryStore: FindHistoryStore = {
  list: () => findHistory,
  add(query) {
    if (findHistory[0] === query) return;
    findHistory = pushQuery(findHistory, query);
    // The query is document content: stored, never logged (§13.6).
    void invoke('add_find_query', { query }).catch((e: unknown) =>
      logToFile('warn', `add_find_query: ${String(e)}`),
    );
  },
};
/** A status hint shown for a moment ("Search wrapped"), unless a chord hint replaces it. */
let hintTimer: ReturnType<typeof setTimeout> | undefined;
function flashHint(text: string, ms = 2000): void {
  clearTimeout(hintTimer);
  hint = text;
  refreshStatus();
  hintTimer = setTimeout(() => {
    if (hint === text) hint = null;
    refreshStatus();
  }, ms);
}

/** A shell overlay (palette, quick pick, shortcut reference) has the focus. */
function overlayFocused(): boolean {
  const a = document.activeElement;
  return a instanceof HTMLElement && a.closest(`[${OVERLAY_ATTR}]`) !== null;
}

function context(): Context {
  // While an overlay has the focus, no pane has it: the preview's single
  // keys and focus-dependent bindings don't fire while typing a query.
  const overlay = overlayFocused();
  return {
    editorFocus: !overlay && views?.focused === 'editor',
    previewFocus: !overlay && views?.focused === 'preview',
    overlayFocus: overlay,
    previewInputFocus: previewKeyState.typing,
    previewZoom: previewKeyState.zoom,
    previewSingleKeys: settings?.['preview.singleKeyShortcuts'] ?? true,
    view: views?.state.view,
    readOnly: cur()?.session.doc.readOnly,
    hasFile: Boolean(cur()?.session.doc.path),
    canEditAnyway: cur()?.session.canEditAnyway,
    multipleTabs: tabs.size > 1,
    canInstallCli: req?.canInstallCli,
    // Rich is for markdown: not settings.json / other JSON (RICH_SPEC §3).
    richEnabled: richEnabled() && !cur()?.json,
  };
}

const commands = new CommandRegistry(context, (id, e) =>
  logToFile('error', `command ${id} failed: ${String(e)}`),
);
const dispatcher = new KeybindingDispatcher({
  registry: commands,
  context,
  keymap: defaultKeymapFor(mac),
  mac,
  onHint: (h) => {
    hint = h;
    refreshStatus();
  },
});

// App shortcuts first (capture phase), for every key typed in the shell;
// keys typed in the preview iframe arrive through `previewKey` (§7).
window.addEventListener(
  'keydown',
  (e) => {
    ctrlHeld = e.ctrlKey;
    if (!finderTook(e)) {
      zenKey(e);
      if (!dispatcher.dispatch(e)) return;
    }
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);
window.addEventListener(
  'keyup',
  (e) => {
    if (e.key === 'Control') ctrlHeld = false;
  },
  true,
);
window.addEventListener('focus', () => {
  // Another window may have set the menu's checkmarks.
  shownChecks = '';
  refreshMenuChecks();
});
window.addEventListener('blur', () => {
  ctrlHeld = false;
  // Focus moving into the preview iframe keeps the document focused.
  if (document.hasFocus()) return;
  dispatcher.cancelChord();
  for (const t of tabs.tabs) t.session.autoSave.focusLost();
  stateSaver.flush();
});
/** The preview caches of this window (EDITOR_SPEC §13.1), kept across iframe reloads. */
const previewCaches = createPreviewCaches();
/** "Load remote images" was clicked: allowed in this window until it closes (§7). */
let remoteImagesAllowed = false;

/** The preview preferences pushed to the iframe: the settings, plus this window's choices. */
function prefsFor(s: Settings): ReturnType<typeof previewPrefs> {
  const prefs = { ...previewPrefs(s), zen };
  return remoteImagesAllowed ? { ...prefs, remoteImages: 'allow' } : prefs;
}

window.pomeApp = {
  previewKey(e, state) {
    if (finderTook(e)) return true; // pressed while the finder loads
    // A key from the iframe: the preview has focus, whatever was marked.
    views?.markFocused('preview');
    ctrlHeld = e.ctrlKey;
    zenKey(e);
    previewKeyState = state;
    try {
      return dispatcher.dispatch(e);
    } finally {
      previewKeyState = { typing: false, zoom: false };
    }
  },
  runCommand: (id) => commands.execute(id),
  previewShortcuts: () =>
    previewBindings(dispatcher.bindings()).map((b) => ({
      // Same key formatting as the shortcut reference (`F1`): letters uppercase.
      keys: formatKeybinding(b.key, mac),
      title: (commands.get(b.command)?.title ?? b.command).replace(/^Preview: /, ''),
      command: b.command,
    })),
  perfLog: (line) => perfLog(line),
  caches: () => previewCaches,
  openExternal: (url) => invoke('open_url', { url }),
  // A tab of this window, at its `#anchor` (§7).
  openMarkdown: (path, anchor) => openLinked(path, anchor),
  reveal: (path) => invoke('reveal_path', { path }),
  loadRemoteImages() {
    remoteImagesAllowed = true;
    if (settings) for (const p of previews()) p.setPrefs(prefsFor(settings));
    redrawRich();
  },
  previewScrolled: () => sync?.previewScrolled(),
  previewLayoutChanged: () => sync?.previewLayoutChanged(),
  jumpToSource: (req) => void jumpToSource(req),
  findHistory: () => findHistoryStore.list(),
  addFindQuery: (q) => findHistoryStore.add(q),
};

/**
 * Jump to source (§9): the cursor at the clicked word (or the element's first
 * line), scrolled into view (centered if it was off screen), the editor
 * focused; from Preview view, Split first.
 */
async function jumpToSource(req: JumpRequest): Promise<void> {
  if (!view || !views) return;
  if (views.state.view === 'preview') await views.setView('split');
  const ed = view;
  const doc = ed.state.doc;
  const p = jumpPosition((n) => doc.line(n).text, doc.lines, req);
  const line = doc.line(p.line);
  const pos = Math.min(line.from + p.col, line.to);
  ed.dispatch({
    selection: { anchor: pos },
    // Back / forward return here (§5.6).
    effects: recordStop.of(ed.state.selection.main.head),
    userEvent: 'select.pointer',
  });
  // Lines only, never the word (document content, §13.6).
  const how = p.found ? 'word' : req.word ? 'word not found' : 'block';
  perfLog(`jump · ${how} · lines ${req.line}–${req.end} → ${p.line}:${p.col + 1}`);
  const s = ed.scrollDOM;
  const pad = ed.documentPadding.top;
  const b = ed.lineBlockAt(pos);
  const y = b.top + pad - s.scrollTop;
  if (y < 0 || y + b.height > s.clientHeight) {
    // Not through `scrollIntoView`: the preview the user clicked in stays put.
    sync?.scrollEditor(b.top + pad + b.height / 2 - s.clientHeight / 2);
  }
  sync?.previewPlaced();
  views.focus('editor');
}

/**
 * "Reveal in preview" (§9): the cursor's element near the top third of the
 * preview, flashed; from Editor view, Split first (after its first render).
 * The focus stays where it is.
 */
async function revealInPreview(): Promise<void> {
  if (!view || !views) return;
  if (!previewShown(views.state.view)) await views.setView('split');
  const line = view.state.doc.lineAt(view.state.selection.main.head).number;
  curPreview()?.whenShown((page) => {
    page.reveal(line);
    perfLog(`reveal · line ${line}`);
    sync?.previewPlaced();
  });
}

/** `n chars, m lines` of the selection; `null` without one (§10). */
function selectionLabel(state: EditorState): string | null {
  if (selectionShown?.sel !== state.selection) {
    const info = selectionInfo(state);
    selectionShown = { sel: state.selection, text: info ? selectionText(info) : null };
  }
  return selectionShown.text;
}

function refreshStatus(): void {
  const session = cur()?.session;
  const indentation = cur()?.indentation;
  if (!statusBar || !view || !views || !session || !indentation) return;
  const sel = view.state.selection;
  const head = sel.main.head;
  const line = view.state.doc.lineAt(head);
  statusBar.update({
    hint,
    line: line.number,
    col: head - line.from + 1,
    selections: sel.ranges.length,
    dirty: session.dirty,
    readOnly: session.doc.readOnly,
    encoding: encodingLabel(session.doc),
    eol: session.doc.eol === '\r\n' ? 'CRLF' : 'LF',
    view: views.state.view,
    syncScroll: settings?.['sync.scroll'] ?? true,
    indentation: indentationLabel(indentation),
    selection: views.state.view === 'preview' ? null : selectionLabel(view.state),
    root: windowRoot,
    windows: windowItems,
    window: appWindow.label,
  });
  refreshMenuChecks();
}

/** View menu checkmarks last sent (§6); reset when the window gains focus. */
let shownChecks = '';

/** The View menu's checkmarks show this window's view, Zen and the toggles' settings (macOS menus are app-wide). */
function refreshMenuChecks(): void {
  if (!views || !mac || !document.hasFocus()) return;
  const v = views.state.view;
  // View → Rich and Reveal All Markers are in the menu only while their keys are (`menu.rs`).
  const checks: Record<string, boolean> = {
    'view.toggleZen': zen,
    'view.editor': v === 'editor',
    ...(richEnabled()
      ? {
          'view.rich': v === 'rich',
          'rich.toggleRevealAll': settings?.['rich.revealAll'] ?? false,
        }
      : {}),
    'view.split': v === 'split',
    'view.preview': v === 'preview',
    ...(settings
      ? {
          'view.toggleOutline': settings['editor.outline'],
          'view.toggleScrollSync': settings['sync.scroll'],
          'view.toggleWordWrap': displayOn(settings, 'editor.softWrap'),
          'view.toggleLineNumbers': displayOn(settings, 'editor.lineNumbers'),
          'view.toggleHeadingSizes': displayOn(settings, 'editor.headingSizes'),
          'view.toggleWhitespace': displayOn(settings, 'editor.renderWhitespace'),
        }
      : {}),
  };
  const key = JSON.stringify(checks);
  if (key === shownChecks) return;
  shownChecks = key;
  invoke('set_menu_checks', { checks }).catch((e: unknown) =>
    logToFile('warn', `set_menu_checks: ${String(e)}`),
  );
}

/** Title, edited dot and proxy icon follow the active tab (§4.1). */
async function syncWindow(): Promise<void> {
  const tab = cur();
  const session = tab?.session;
  if (!tab || !session) return;
  const { path } = session.doc;
  const title = path
    ? windowTitle(path, session.dirty)
    : `${session.dirty ? '● ' : ''}${labels().get(tab.id) ?? 'Untitled'}`;
  const state = `${title}\0${path ?? ''}`;
  if (state === shownState) return;
  shownState = state;
  await invoke('set_document_state', { title, edited: session.dirty, path });
}

/** Folder of a document, for the preview's relative images. */
function dirOf(path: string | null | undefined): string | null {
  if (!path) return null;
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return i > 0 ? path.slice(0, i) : i === 0 ? '/' : null;
}

function editorCommand(id: string, f: (v: EditorView) => boolean): () => void {
  return () => {
    // A field outside the editor has the focus: the command is the field's.
    if (!view || editInField(id)) return;
    views?.focus('editor');
    f(view);
  };
}

function registerCommands(): void {
  const r = (id: string, title: string, run: () => void | Promise<void>, when?: string): void =>
    commands.register({ id, title, run, when });
  const v = (): Views | undefined => views;
  const f = (): FileSession | undefined => cur()?.session;
  r('file.save', 'File: Save', () => void f()?.save(false), '!readOnly');
  r('file.saveAs', 'File: Save As…', () => void f()?.save(true), '!readOnly');
  r(
    'file.reopenWithEncoding',
    'File: Reopen with Encoding…',
    () => f()?.reopenWithEncoding(),
    'hasFile',
  );
  r('file.toggleEol', 'File: Toggle Line Endings LF / CRLF', () => f()?.toggleEol(), '!readOnly');
  r('file.eolLf', 'File: Use LF Line Endings', () => f()?.setEol('\n'), '!readOnly');
  r('file.eolCrlf', 'File: Use CRLF Line Endings', () => f()?.setEol('\r\n'), '!readOnly');
  // Zen is a toggle over Editor or Rich (§4.1); Split and Preview leave it.
  r('view.toggleZen', 'View: Toggle Zen', toggleZen, ZEN_VIEWS);
  r('view.editor', 'View: Editor Only', () => v()?.setView('editor'));
  r('view.rich', 'View: Rich', showRich, 'richEnabled');
  r('view.split', 'View: Split', () => v()?.setView('split'));
  r('view.preview', 'View: Preview Only', () => v()?.setView('preview'));
  r('view.cycle', 'View: Cycle Views', cycleViews);
  r('view.swapSides', 'View: Swap Editor and Preview Sides', () => v()?.swapSides());
  r('view.toggleOrientation', 'View: Toggle Split Orientation', () => v()?.toggleOrientation());
  r('view.resetSplit', 'View: Reset Split to 50 %', () => v()?.resetRatio(), 'view == split');
  r('view.toggleStatusBar', 'View: Toggle Status Bar', () => {
    const bar = document.getElementById('status-bar');
    if (bar) bar.hidden = !bar.hidden;
  });
  r('view.toggleOutline', 'View: Toggle Outline', toggleOutline);
  r('view.toggleScrollSync', 'View: Toggle Scroll Sync', toggleScrollSync);
  r('view.toggleWordWrap', 'View: Toggle Word Wrap', () => toggleDisplay('editor.softWrap'));
  r('view.toggleLineNumbers', 'View: Toggle Line Numbers', () =>
    toggleDisplay('editor.lineNumbers'),
  );
  r('view.toggleHeadingSizes', 'View: Toggle Heading Sizes', () =>
    toggleDisplay('editor.headingSizes'),
  );
  r('view.toggleWhitespace', 'View: Toggle Whitespace', () =>
    toggleDisplay('editor.renderWhitespace'),
  );
  r(
    'rich.toggleRevealAll',
    'Rich: Toggle Reveal All Markers',
    () => toggleDisplay('rich.revealAll'),
    'richEnabled',
  );
  r('view.zoomIn', 'View: Zoom In', () => setZoom(zoomStep(zoom, 1)));
  r('view.zoomOut', 'View: Zoom Out', () => setZoom(zoomStep(zoom, -1)));
  r('view.zoomReset', 'View: Reset Zoom', () => setZoom(1));
  r('editor.changeIndentation', 'Change Indentation…', changeIndentation, "view != 'preview'");
  r(
    'editor.indentUsingSpaces',
    'Indent Using Spaces…',
    () => pickIndentSize(true),
    "view != 'preview'",
  );
  r(
    'editor.indentUsingTabs',
    'Indent Using Tabs…',
    () => pickIndentSize(false),
    "view != 'preview'",
  );
  r(
    'editor.convertIndentationToSpaces',
    'Convert Indentation to Spaces',
    () => convertIndent(true),
    "view != 'preview' && !readOnly",
  );
  r(
    'editor.convertIndentationToTabs',
    'Convert Indentation to Tabs',
    () => convertIndent(false),
    "view != 'preview' && !readOnly",
  );
  r(
    'editor.detectIndentation',
    'Detect Indentation from Content',
    () => {
      const t = cur();
      if (!t) return;
      t.chosenIndent = null;
      t.detectedIndent = detectIndentation(t.state.doc.toString());
      applyIndentation(t);
    },
    "view != 'preview'",
  );
  r('focus.nextPane', 'Focus Next Pane', () => v()?.focusNext(1));
  r('focus.previousPane', 'Focus Previous Pane', () => v()?.focusNext(-1));
  r('focus.editor', 'Focus Editor', () => v()?.focus('editor'), "view != 'preview'");
  // Editor find / replace (§5.5) and navigation (§5.6).
  const editor = "view != 'preview'";
  r('edit.find', 'Find', () => openEditorFind(false), editor);
  r('edit.replace', 'Replace', () => openEditorFind(true), editor);
  r('edit.findNext', 'Find Next', () => editorFindStep(1), editor);
  r('edit.findPrevious', 'Find Previous', () => editorFindStep(-1), editor);
  r('edit.goToLine', 'Go to Line…', () => goTo('line'), editor);
  r('edit.goToHeading', 'Go to Heading…', () => goTo('heading'), editor);
  r('edit.followLink', 'Follow Link', followLinkAtCursor, editor);
  r('go.back', 'Go Back', () => travel(-1), editor);
  r('go.forward', 'Go Forward', () => travel(1), editor);
  r('theme.cycle', 'Theme: Toggle Light / Dark', () => {
    setTheme(theme.otherSide);
    // From the preview (`d`, toolbar): confirmed there like its other toggles.
    if (views?.focused === 'preview')
      curPreview()
        ?.page()
        ?.toast(`Theme: ${themeLabel(theme.name)}`);
  });
  r('theme.choose', 'Theme: Change Color Theme…', () => void chooseTheme());
  // For keybindings: the palette has the list above.
  for (const t of THEMES)
    commands.register({
      id: themeCommand(t),
      title: `Theme: ${themeLabel(t)}`,
      run: () => setTheme(t),
      unlisted: true,
    });
  r(
    'file.editAnyway',
    'File: Edit Anyway (Leave Read-Only)',
    () => f()?.editAnyway(),
    'canEditAnyway',
  );
  r('settings.open', 'Preferences: Open Settings (JSON)', openSettings);
  r('settings.change', 'Preferences: Change Setting…', changeSetting);
  r('settings.showModified', 'Preferences: Show Modified Settings', () => modifiedSettings('show'));
  r('settings.reset', 'Preferences: Reset Setting to Default…', () => modifiedSettings('reset'));
  r('settings.openDefaults', 'Preferences: Open Default Settings', openDefaultSettings);
  r('settings.openKeybindings', 'Preferences: Open Keyboard Shortcuts (JSON)', openKeybindingsFile);
  r('app.copyDiagnostics', 'Developer: Copy Diagnostics', copyDiagnostics);
  r('app.installCli', 'Shell Command: Install ‘pome’ Command in PATH', installCli, 'canInstallCli');
  r('app.uninstallCli', 'Shell Command: Uninstall ‘pome’ Command', uninstallCli, 'canInstallCli');
  r('app.openLogFolder', 'Developer: Open Log Folder', openLogFolder);
  // Preview (RENDERING_SPEC §16): single keys with the preview focused, and
  // the palette (18) whenever a preview is shown.
  const shown = "view != 'editor' && view != 'rich'";
  const p = (): ReturnType<Preview['page']> => curPreview()?.page() ?? null;
  r('preview.toggleToc', 'Preview: Toggle Table of Contents', togglePreviewToc, shown);
  r('preview.nextHeading', 'Preview: Next Heading', () => p()?.jumpHeading(1), shown);
  r('preview.previousHeading', 'Preview: Previous Heading', () => p()?.jumpHeading(-1), shown);
  r('preview.help', 'Preview: Keyboard Shortcuts', () => p()?.toggleHelp(), shown);
  r('preview.find', 'Preview: Find in Page', () => p()?.openFind(), shown);
  r('preview.toggleMinimap', 'Preview: Toggle Minimap', toggleMinimap, shown);
  r('preview.print', 'Preview: Print…', printPreview);
  r('preview.reveal', 'Reveal in Preview', revealInPreview);
  // Debug: a new iframe re-renders from the window's caches (perf log: cache hits).
  r('preview.reload', 'Developer: Reload Preview', () => curPreview()?.reload(), shown);
  r(
    'preview.cycleCodeMode',
    'Preview: Code Blocks Scroll / Wrap / Full Width',
    cycleCodeMode,
    shown,
  );
  r('preview.toggleLineNumbers', 'Preview: Toggle Line Numbers in Code', toggleLineNumbers, shown);
  r('preview.toggleTablesWide', 'Preview: Toggle Full-Width Tables', toggleTablesWide, shown);
  r('palette.open', 'Show All Commands', openCommandPalette);
  // Tabs (§4.1, §4.2).
  r('file.new', 'File: New Untitled File', async () => {
    await openTargets([{ dir: activeDir() }]);
  });
  r('file.open', 'File: Open…', openFiles);
  r('file.quickOpen', 'Go to File…', () => openFinder());
  r('file.newInFolder', 'File: New File in Folder…', newInFolder);
  r('file.goToCurrentFolder', 'Go to Current File’s Folder', goToCurrentFolder);
  r('file.openRecent', 'File: Open Recent Folder…', openRecent);
  r('file.clearRecent', 'File: Clear Recently Opened', clearRecent);
  r('window.openFolder', 'File: Open Other Folder… (Window Root)', openOtherFolder);
  r('file.close', 'File: Close Tab', () => void closeTab(cur()));
  r('window.close', 'Close Window', () => appWindow.close());
  r('window.new', 'New Window', newWindow);
  r('window.switch', 'Window: Switch Window…', switchWindow);
  r('window.next', 'Window: Next Window', () => void stepWindowCmd(1));
  r('window.previous', 'Window: Previous Window', () => void stepWindowCmd(-1));
  r('window.reopenClosed', 'Window: Reopen Closed Window', reopenClosedWindow);
  r(
    'window.revealRoot',
    `Reveal Window Root Folder in ${mac ? 'Finder' : 'File Manager'}`,
    revealRoot,
  );
  r('tab.next', 'View: Open Next Tab', () => stepTab(1), 'multipleTabs');
  r('tab.previous', 'View: Open Previous Tab', () => stepTab(-1), 'multipleTabs');
  r('tab.mruNext', 'View: Open Recently Used Tab', () => cycleRecent(1), 'multipleTabs');
  r('tab.mruPrevious', 'View: Open Least Recently Used Tab', () => cycleRecent(-1), 'multipleTabs');
  for (let n = 1; n <= 9; n++)
    r(`tab.goto${n}`, n === 9 ? 'View: Open Last Tab' : `View: Open Tab ${n}`, () => gotoTab(n));
  r('tab.moveLeft', 'View: Move Tab Left', () => moveTab(-1), 'multipleTabs');
  r('tab.moveRight', 'View: Move Tab Right', () => moveTab(1), 'multipleTabs');
  r('tab.reopenClosed', 'View: Reopen Closed Tab', reopenClosedTab);
  r('tab.showAll', 'View: Show All Tabs…', listTabs);
  r('tab.closeOthers', 'View: Close Other Tabs', () => closeOthers(cur()), 'multipleTabs');
  r('tab.closeToRight', 'View: Close Tabs to the Right', () => closeToRight(cur()), 'multipleTabs');
  r('tab.closeSaved', 'View: Close Saved Tabs', () => closeSaved());
  r('file.copyPath', 'File: Copy Path of Active File', () => copyPath(cur(), false), 'hasFile');
  r(
    'file.copyRelativePath',
    'File: Copy Relative Path of Active File',
    () => copyPath(cur(), true),
    'hasFile',
  );
  r('file.reveal', `File: ${REVEAL}`, () => revealTab(cur()), 'hasFile');
  r('help.shortcuts', 'Help: Keyboard Shortcuts Reference', toggleShortcutReference);
  r('help.guide', 'Help: pome Guide', () => openHelpDocument('guide'));
  r('help.shortcutsSheet', 'Help: Keyboard Shortcuts Sheet', () => openHelpDocument('shortcuts'));
  r('help.checkForUpdates', 'Help: Check for Updates… (Releases Page)', checkForUpdates);
  // Editing (§5.1, §5.2): from the keys (CodeMirror's keymap) or the palette.
  for (const c of EDIT_COMMANDS)
    r(c.id, c.title, editorCommand(c.id, c.run as (v: EditorView) => boolean), editor);
  for (const [id, title] of TRANSFORM_TITLES)
    r(id, title, () => runTransform(id), `${editor} && !readOnly`);
}

/** Text commands (§5.2), in a lazy chunk: the palette, case chords `Mod+Alt+K U / L`. */
const TRANSFORM_TITLES: [string, string][] = [
  ['edit.upperCase', 'Transform to Uppercase'],
  ['edit.lowerCase', 'Transform to Lowercase'],
  ['edit.titleCase', 'Transform to Title Case'],
  ['edit.sortAscending', 'Sort Lines Ascending'],
  ['edit.sortDescending', 'Sort Lines Descending'],
  ['edit.sortCaseInsensitive', 'Sort Lines Ascending, Case Insensitive'],
  ['edit.reverseLines', 'Reverse Lines'],
  ['edit.uniqueLines', 'Delete Duplicate Lines'],
];

async function runTransform(id: string): Promise<void> {
  if (!view || editInField(id)) return;
  views?.focus('editor');
  const { TRANSFORMS } = await import('./text-transforms');
  TRANSFORMS[id]?.(view);
}

/** The pane to give the focus back to after an overlay. */
function focusRestorer(): () => void {
  const pane = views?.focused ?? 'editor';
  return () => views?.focus(pane);
}

/**
 * `Mod+Shift+P` (§10): commands enabled in the context of the moment (read
 * before the palette takes the focus); the chosen one runs once the focus is
 * back in its pane.
 */
async function openCommandPalette(): Promise<void> {
  const ctx = context();
  if (ctx.overlayFocus) return;
  const restoreFocus = focusRestorer();
  const { openPalette } = await import('./palette');
  const id = await openPalette({
    commands: commands.all(),
    context: ctx,
    recent: recentCommands,
    keyFor: (c) => dispatcher.keyFor(c),
    restoreFocus,
  });
  if (!id) return;
  recentCommands = [id, ...recentCommands.filter((c) => c !== id)].slice(0, 20);
  void invoke('add_recent_command', { id }).catch((e: unknown) =>
    logToFile('warn', `add_recent_command: ${String(e)}`),
  );
  commands.execute(id);
}

/** `F1` (§10): opens or closes the shortcut reference. */
async function toggleShortcutReference(): Promise<void> {
  // Read now: the focus moves to the reference's field.
  const restoreFocus = overlayFocused() ? () => undefined : focusRestorer();
  const m = await import('./shortcuts');
  m.toggleShortcuts({
    rows: m.referenceRows(
      dispatcher.bindings(),
      (id) => commands.get(id)?.title ?? id,
      mac,
      removedBindings,
    ),
    restoreFocus,
    run: (id) => commands.execute(id),
  });
}

/**
 * Toggles change the setting itself (§10, §11): applied now, written to
 * `settings.json` keeping its comments (the file watcher then updates every
 * window).
 */
function writeSetting<K extends keyof Settings>(key: K, value: Settings[K], what: string): void {
  invoke('update_setting', { key, value }).catch((e: unknown) =>
    toasts.show(`Couldn’t save the ${what} in settings.json: ${String(e)}`, { kind: 'error' }),
  );
}

function setTheme(name: ThemeName): void {
  if (settings) settings = { ...settings, theme: name };
  theme.set(name);
  writeSetting('theme', name, 'theme');
}

/** The theme list is open: this window shows the highlighted theme, not the setting. */
let choosingTheme = false;

/** "Theme: Change Color Theme…" (§10): the list, each theme shown as it is highlighted. */
async function chooseTheme(): Promise<void> {
  if (overlayFocused()) return;
  const restoreFocus = focusRestorer();
  const { pickTheme } = await import('./theme-pick');
  // The theme shown before; the setting itself once it is known.
  const before = theme.name;
  choosingTheme = true;
  const choice = await pickTheme({
    saved: () => settings?.theme ?? before,
    show: (t) => theme.set(t),
    restoreFocus,
    mac,
  }).finally(() => {
    choosingTheme = false;
  });
  if (choice) setTheme(choice);
}

/**
 * A preview toggle (RENDERING_SPEC §16, §17): the `preview.*` setting applied
 * now, confirmed by a toast in the preview, written to `settings.json`.
 */
function setPreviewSetting<K extends PreviewSettingKey>(
  key: K,
  value: Settings[K],
  toast: string,
  what: string,
): void {
  if (!settings) return;
  settings = { ...settings, [key]: value };
  for (const p of previews()) p.setPrefs(prefsFor(settings));
  curPreview()?.page()?.toast(toast);
  writeSetting(key, value, what);
}

type PreviewSettingKey = Extract<keyof Settings, `preview.${string}`>;

/** Status bar, View menu, palette (§9, §10): the `sync.scroll` setting. */
function toggleScrollSync(): void {
  if (!settings) return;
  const on = !settings['sync.scroll'];
  settings = { ...settings, 'sync.scroll': on };
  sync?.setEnabled(on);
  toasts.show(`Scroll sync ${on ? 'on' : 'off'}`, { durationMs: 2000 });
  refreshStatus();
  writeSetting('sync.scroll', on, 'scroll sync setting');
}

/** `Mod+Shift+E` (§5.6): the `editor.outline` setting; says so where the panel can't show. */
function toggleOutline(): void {
  if (!settings || !views || !shell) return;
  const on = !settings['editor.outline'];
  settings = { ...settings, 'editor.outline': on };
  layoutOutline();
  const why = on ? outlineBlocked(views.state.view, zen, shell.workspace.clientWidth) : null;
  const text = `Outline: ${on ? 'on' : 'off'}${why ? ` (${why})` : ''}`;
  if (zen)
    toasts.show(text, { durationMs: 2500 }); // no status bar there
  else flashHint(text);
  writeSetting('editor.outline', on, 'outline setting');
}

/** The panes laid out again after the outline's settings changed, the text kept in place. */
function layoutOutline(): void {
  if (!views || !view || !shell) return;
  const was = shell.editorPane.style.left;
  const scroll = view.scrollSnapshot();
  views.layout();
  if (shell.editorPane.style.left !== was) view.dispatch({ effects: scroll });
}

/** Shows or hides the outline panel for this layout; the width it takes (`Views`). */
function placeOutline(v: View, width: number): number {
  if (!shell) return 0;
  const root = shell.outlineRoot;
  const shown = settings?.['editor.outline'] === true && outlineBlocked(v, zen, width) === null;
  if (root.hidden === shown) {
    root.hidden = !shown;
    perfLog(`outline · ${shown ? 'shown' : 'hidden'}`);
  }
  outlineWidth = shown ? clampOutline(settings?.['editor.outlineWidth'] ?? 0, width) : 0;
  if (shown) root.style.width = `${outlineWidth}px`;
  if (outline) outline.setWidth(outlineWidth);
  else if (shown) void loadOutline(root);
  return outlineWidth;
}

async function loadOutline(root: HTMLElement): Promise<void> {
  if (outlineLoading || !view) return;
  outlineLoading = true;
  const m = await import('./outline');
  outline = new m.Outline(root, view, {
    focusEditor: () => views?.focus('editor'),
    perfLog,
    resize: (width) => {
      if (settings) settings = { ...settings, 'editor.outlineWidth': width };
      layoutOutline();
    },
    save: (width) => writeSetting('editor.outlineWidth', width, 'outline width'),
  });
  outline.setWidth(outlineWidth);
}

/** The display toggles (§5.4, §11; word wrap: `Alt+Z`): the setting applied now, then written. */
function toggleDisplay(key: DisplayToggle): void {
  if (!settings || !views) return;
  const value = toggledDisplay(settings, key);
  settings = { ...settings, [key]: value };
  applyDisplay();
  flashHint(displayHint(settings, key, views.state.view));
  writeSetting(key, value, `“${key}” setting`);
}

function applyDisplay(): void {
  if (!view || !settings) return;
  const rich = richActive();
  setEditorMode(view, editorDisplay(settings, zen, rich), rich ? (richExt ?? []) : []);
  view.requestMeasure();
  configChanged();
}

/**
 * The editor's mode follows the active tab's view (RICH_SPEC §2): Rich's
 * decorations and display, or the source's; reconfigured only when it
 * differs (a view switch, a tab with another view). Loads Rich if needed.
 */
function syncMode(): void {
  if (!view) return;
  if (views?.state.view === 'rich' && !richExt) {
    void loadRich().then(syncMode);
    return;
  }
  const want = richActive() ? richExt : null;
  const has = richOf(view.state);
  const isRich = has !== undefined && has === richExt && richExt !== null;
  if ((want !== null) !== isRich) applyDisplay();
  syncRichRender();
}

/** `Mod+1` (RICH_SPEC §3): the Rich view, its chunk loaded first. */
async function showRich(): Promise<void> {
  if (!richEnabled() || cur()?.json) return;
  await loadRich();
  await views?.setView('rich');
}

/** "View: Cycle Views" (§6): the next view of the `cycleViews` setting. */
function cycleViews(): void {
  if (!views || !settings) return;
  const rich = richEnabled() && !cur()?.json;
  const next = nextInCycle(views.state.view, settings.cycleViews, rich);
  if (next === 'rich') void showRich();
  else void views.setView(next);
}

/** The window configuration changed: background tabs catch up on activation. */
function configChanged(): void {
  configGen++;
  const t = cur();
  if (t) t.configGen = configGen;
}

/** Window-level editor configuration for `tab` (`windowConfigEffects`). */
function windowConfig(tab: Tab, s: Settings): WindowConfig {
  return {
    dark: theme.appearance === 'dark',
    display: editorDisplay(s, zen, tab.view === 'rich' && richExt !== null),
    completion: completionFor(tab.json, s),
    keys: editorKeys(),
  };
}

/** Zen can be on in this view (§4.1). */
function zenAllowed(v: View): boolean {
  return v === 'editor' || v === 'rich';
}

/**
 * Zen mode (§4.1, Rich gate G1), a toggle over the Editor or Rich view: no
 * status bar, no hairlines, the text column centered (Editor: wrapping at
 * `editor.wrapColumn` even with soft wrap off; Rich: its own column).
 * `Mod+Alt+K Z` toggles it, `Esc Esc` leaves it; Editor ↔ Rich keep it,
 * Split and Preview leave it.
 */
function toggleZen(): void {
  if (zen) setZen(false);
  else if (views && zenAllowed(views.state.view)) setZen(true);
}

/** Enters or leaves Zen for the active tab; `quiet`: no toast (a tab switch puts its Zen back). */
function setZen(on: boolean, quiet = false): void {
  if (on === zen) return;
  zen = on;
  perfLog(`zen · ${on ? 'on' : 'off'}`);
  zenEscape.reset();
  document.documentElement.classList.toggle('zen', zen);
  views?.layout(); // the outline leaves, or comes back
  applyDisplay();
  if (settings) for (const p of previews()) p.setPrefs(prefsFor(settings));
  // The status bar is hidden: a toast.
  if (zen && !quiet) toasts.show('Zen mode: press Esc twice to leave', { durationMs: 2500 });
  sync?.previewLayoutChanged();
  refreshMenuChecks();
  stateSaver.trigger();
}

/** `Esc Esc` (two within 500 ms) leaves Zen mode; the first `Esc` keeps its action. */
function zenKey(e: KeyboardEvent): void {
  if (!zen) return;
  if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) {
    if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) zenEscape.reset();
    return;
  }
  if (zenEscape.press()) setZen(false);
}

/**
 * UI zoom (§13.5): the whole webview (shell, editor, preview iframe), saved
 * for every window; CodeMirror re-measures and the preview re-anchors.
 */
function setZoom(z: number, save = true): void {
  const next = clampZoom(z);
  const changed = next !== zoom;
  zoom = next;
  void getCurrentWebview()
    .setZoom(next)
    .then(() => {
      view?.requestMeasure();
      sync?.previewLayoutChanged();
    })
    .catch((e: unknown) => logToFile('warn', `setZoom: ${String(e)}`));
  if (!save) return;
  toasts.show(`Zoom: ${zoomLabel(next)}`, { durationMs: 1500 });
  if (changed) void invoke('save_zoom', { zoom: next }).catch(() => undefined);
}

/** Chosen from the status bar (this tab) > `.editorconfig` > detected > settings (§5.4). */
function applyIndentation(tab: Tab | undefined = cur()): void {
  if (!settings || !tab) return;
  const next =
    tab.chosenIndent ??
    resolveIndentation(tab.editorconfig, tab.detectedIndent, indentSettings(settings));
  const was = tab.indentation;
  tab.indentation = next;
  if (next.insertSpaces !== was.insertSpaces || next.size !== was.size)
    setIndentation(tab.host, next);
  if (tab.active) refreshStatus();
}

/** Status bar indentation item (§10): the VS Code choices. */
async function changeIndentation(): Promise<void> {
  if (overlayFocused()) return;
  const restoreFocus = focusRestorer();
  const { quickPick } = await import('./quick-pick');
  const id = await quickPick(
    [
      { label: 'Indent Using Spaces', value: 'editor.indentUsingSpaces' },
      { label: 'Indent Using Tabs', value: 'editor.indentUsingTabs' },
      { label: 'Detect Indentation from Content', value: 'editor.detectIndentation' },
      { label: 'Convert Indentation to Spaces', value: 'editor.convertIndentationToSpaces' },
      { label: 'Convert Indentation to Tabs', value: 'editor.convertIndentationToTabs' },
    ].map((i) => ({ ...i, keys: dispatcher.keyFor(i.value) })),
    { placeholder: 'Select action', title: 'Change indentation', restoreFocus },
  );
  if (id) commands.execute(id);
}

async function pickIndentSize(insertSpaces: boolean): Promise<void> {
  const tab = cur();
  if (overlayFocused() || !tab) return;
  const restoreFocus = focusRestorer();
  const { quickPick } = await import('./quick-pick');
  const size = await quickPick(
    [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
      label: String(n),
      description: n === tab.indentation.size ? 'current' : undefined,
      value: n,
    })),
    {
      placeholder: insertSpaces ? 'Select tab size (spaces)' : 'Select tab size (tabs)',
      active: tab.indentation.size,
      restoreFocus,
    },
  );
  if (!size) return;
  tab.chosenIndent = { insertSpaces, size };
  applyIndentation(tab);
}

/** Rewrites every line's indentation, then indents that way (one undo step). */
async function convertIndent(insertSpaces: boolean): Promise<void> {
  const tab = cur();
  if (!view || !tab) return;
  const to = { insertSpaces, size: tab.indentation.size };
  const changes = convertIndentation(view.state, to);
  if (!changes.empty) view.dispatch({ changes, userEvent: 'input.indent' });
  tab.chosenIndent = to;
  applyIndentation(tab);
}

/** `t` (RENDERING_SPEC §6): the `preview.toc` setting. */
function togglePreviewToc(): void {
  const on = !settings?.['preview.toc'];
  setPreviewSetting(
    'preview.toc',
    on,
    `Table of contents ${on ? 'shown' : 'hidden'}`,
    'table of contents setting',
  );
}

/** `m` (RENDERING_SPEC §13). */
function toggleMinimap(): void {
  const on = !settings?.['preview.minimap'];
  setPreviewSetting('preview.minimap', on, `Minimap ${on ? 'shown' : 'hidden'}`, 'minimap setting');
}

/** What the find panel needs from the shell (`find-panel.ts`, lazy). */
function findHost(pane: HTMLElement): FindHost {
  return {
    parent: pane,
    history: findHistoryStore,
    hint: (text) => flashHint(text),
    focusEditor: () => views?.focus('editor'),
    onFocus: () => views?.markFocused('editor'),
    perfLog: (line) => perfLog(line),
  };
}

/** `Mod+F` / replace (§5.5): the panel takes the focus, the editor pane is the focused one. */
async function openEditorFind(replace: boolean): Promise<void> {
  const pane = document.getElementById('editor-pane');
  if (!view || !pane) return;
  views?.markFocused('editor');
  const m = await import('./find-panel');
  findModule = m;
  m.openFind(view, findHost(pane), replace);
}

/** `F3` / `Shift+F3`, `Cmd+G` / `Cmd+Shift+G` (§5.5). */
async function editorFindStep(dir: 1 | -1): Promise<void> {
  const pane = document.getElementById('editor-pane');
  if (!view || !pane) return;
  const m = await import('./find-panel');
  findModule = m;
  m.findStep(view, findHost(pane), dir);
}

/** `Ctrl+G`, `Mod+Shift+O` (§5.6): the editor gets the focus back, at the target. */
async function goTo(what: 'line' | 'heading'): Promise<void> {
  if (!view || overlayFocused()) return;
  const ed = view;
  views?.focus('editor');
  const m = await import('./goto');
  const o = {
    restoreFocus: () => views?.focus('editor'),
    perfLog: (line: string) => perfLog(line),
    toast: (message: string) => toasts.show(message, { durationMs: 3000 }),
  };
  await (what === 'line' ? m.goToLine(ed, o) : m.goToHeading(ed, o));
}

/**
 * Back / forward in cursor history (§5.6): the editor focused, at the stop;
 * when the document has no stop left, the tab a link came from (reopened if
 * it was closed).
 */
function travel(dir: -1 | 1): void {
  const tab = cur();
  if (!view || !tab) return;
  views?.focus('editor');
  if ((dir < 0 ? goBack : goForward)(view)) return;
  const here = spotOf(tab);
  const spot = dir < 0 ? crossNav.goBack(here) : crossNav.goForward(here);
  if (spot) void goToSpot(spot);
}

/** Where the cursor of `tab` (active) is. */
function spotOf(tab: Tab): NavSpot {
  return { tab: tab.id, path: tab.session.doc.path, pos: tab.state.selection.main.head };
}

async function goToSpot(s: NavSpot): Promise<void> {
  const byPath = (): Tab | undefined =>
    s.path === null ? undefined : tabs.find((t) => t.session.doc.path === s.path);
  let tab = tabs.get(s.tab) ?? byPath();
  if (!tab && s.path) {
    await openTargets([{ path: s.path }]);
    tab = byPath();
  }
  if (!tab || !view) return;
  activate(tab);
  const pos = Math.min(s.pos, view.state.doc.length);
  view.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: 'center' }),
  });
  views?.focus('editor');
}

/**
 * A `.md` link (§7, §5.6): its file in a tab, at the `#anchor`; back returns
 * to where the link was.
 */
async function openLinked(path: string, anchor: string | null): Promise<void> {
  const from = cur();
  const spot = from ? spotOf(from) : null;
  // The new tab keeps the reading view of the tab the link was in (§6).
  const view = from ? (views?.state.view ?? from.view) : undefined;
  // The window rules of `pome file.md` (§3): maybe another window, or a new one.
  const here = await invoke<boolean>('open_paths', {
    targets: [{ path, anchor, view: view ?? null }],
  }).catch((e: unknown) => {
    logToFile('warn', `open_paths: ${String(e)}`);
    return true;
  });
  if (!here) return;
  await openTargets([{ path, anchor: anchor ?? undefined, view }]);
  if (spot && cur() !== from) crossNav.record(spot);
}

/** The heading `#id` of `tab` (active): editor cursor, preview scrolled (§7). */
async function goToAnchor(tab: Tab, id: string, fresh: boolean): Promise<void> {
  const headings = await invoke<Heading[]>('document_headings', {
    text: tab.state.doc.toString(),
  });
  const m = await import('./follow-link');
  if (!view || !tab.active) return;
  const line = m.jumpToHeading(view, headings, id, !fresh);
  if (line === null) {
    toasts.show(`No “#${id}” in ${labels().get(tab.id) ?? 'this document'}`, {
      durationMs: 3000,
    });
    return;
  }
  perfLog('link · anchor in another tab');
  if (views?.state.view === 'preview') tab.preview?.scrollToLine(line, 0);
}

/** `F12` (§5.6): the link under the cursor. */
async function followLinkAtCursor(): Promise<void> {
  if (!view) return;
  const link = linkAt(view.state, view.state.selection.main.head);
  if (link) await followLink(view, link);
  else toasts.show('No link at the cursor', { durationMs: 2000 });
}

/** `Mod+Click` / `F12` on a link of the source (§5.6), the preview's rules (§7). */
async function followLink(ed: EditorView, link: SourceLink): Promise<void> {
  const m = await import('./follow-link');
  const path = cur()?.session.doc.path ?? null;
  await m.followLink(ed, link, {
    dir: dirOf(path),
    file: path,
    headings: () => invoke<Heading[]>('document_headings', { text: ed.state.doc.toString() }),
    openUrl: (url) => invoke('open_url', { url }),
    openMarkdown: (path, anchor) => openLinked(path, anchor),
    reveal: (path) => invoke('reveal_path', { path }),
    zoomImage: (line, href) => void zoomImage(line, href),
    toast: (message, error) =>
      toasts.show(message, error ? { kind: 'error' } : { durationMs: 3000 }),
    perfLog: (line) => perfLog(line),
  });
}

/** An image of the source in the preview's zoom viewer; from Editor view, Split first (Rich: its own). */
async function zoomImage(line: number, href: string): Promise<void> {
  if (!views) return;
  if (view && richActive() && richModule?.zoomImageAt(view, line, href)) return;
  if (!previewShown(views.state.view)) await views.setView('split');
  curPreview()?.whenShown((page) => {
    if (page.zoomImage(line, href)) views?.focus('preview');
    else toasts.show('This image isn’t shown in the preview', { durationMs: 3000 });
  });
}

/** RENDERING_SPEC §18: from Split or Preview view (the preview must be shown). */
async function printPreview(): Promise<void> {
  const page = views && previewShown(views.state.view) ? curPreview()?.page() : null;
  if (!page) {
    toasts.show('Switch to Split or Preview view to print the preview.', { durationMs: 4000 });
    return;
  }
  const m = await import('./print');
  await m.printPreview(page);
}

/** `w` (RENDERING_SPEC §7): scroll → wrap → wide, every code block. */
function cycleCodeMode(): void {
  const mode = nextCodeMode(settings?.['preview.codeMode'] ?? 'scroll');
  setPreviewSetting('preview.codeMode', mode, `Code: ${codeModeLabel(mode)}`, 'code block setting');
}

/** `l` (RENDERING_SPEC §7). */
function toggleLineNumbers(): void {
  const on = !settings?.['preview.lineNumbers'];
  setPreviewSetting(
    'preview.lineNumbers',
    on,
    `Line numbers ${on ? 'on' : 'off'}`,
    'line numbers setting',
  );
}

/** `e` (RENDERING_SPEC §8). */
function toggleTablesWide(): void {
  const on = !settings?.['preview.tablesWide'];
  setPreviewSetting(
    'preview.tablesWide',
    on,
    `Tables: ${on ? 'full width' : 'text width'}`,
    'tables setting',
  );
}

async function openLogFolder(): Promise<void> {
  try {
    await invoke('open_log_folder');
  } catch (e) {
    toasts.show(`Couldn’t open the log folder: ${String(e)}`, { kind: 'error' });
  }
}

/** Help menu (step 31): a bundled doc, read-only, in Preview. */
async function openHelpDocument(name: 'guide' | 'shortcuts'): Promise<void> {
  try {
    const path = await invoke<string>('help_document', { name });
    await openTargets([{ path, readonly: true, cliView: 'preview' }]);
  } catch (e) {
    toasts.show(`Couldn’t open the help: ${String(e)}`, { kind: 'error' });
  }
}

/** No updater in the first release (§15): the Releases page in the browser. */
async function checkForUpdates(): Promise<void> {
  try {
    await invoke('open_releases_page');
  } catch (e) {
    toasts.show(`Couldn’t open the releases page: ${String(e)}`, { kind: 'error' });
  }
}

async function installCli(): Promise<void> {
  try {
    const r = await invoke<{ path: string; note: string | null }>('install_cli');
    toasts.show(r.note ?? `Installed: type “pome file.md” in a terminal (${r.path}).`, {
      durationMs: r.note ? Infinity : 5000,
    });
  } catch (e) {
    toasts.show(`Couldn’t install the ‘pome’ command: ${String(e)}`, { kind: 'error' });
  }
}

async function uninstallCli(): Promise<void> {
  try {
    const removed = await invoke<string[]>('uninstall_cli');
    toasts.show(
      removed.length ? `Removed ${removed.join(', ')}` : 'The ‘pome’ command isn’t installed.',
      { durationMs: 4000 },
    );
  } catch (e) {
    toasts.show(`Couldn’t remove the ‘pome’ command: ${String(e)}`, { kind: 'error' });
  }
}

function showNotice(n: Notice): void {
  toasts.show(n.message, {
    kind: n.kind,
    actions: n.logAction ? [{ label: 'Open log folder', run: () => void openLogFolder() }] : [],
  });
}

const isJson = (path: string | null): boolean => /\.json$/i.test(path ?? '');

/** Applies the settings (first page, then every `settings-changed`, §11). */
function applySettings(p: SettingsPayload): void {
  const before = settings;
  settings = p.values;
  if (!choosingTheme) theme.set(settings.theme);
  const tab = cur();
  if (before && before['rich.enabled'] && !settings['rich.enabled']) leaveRich();
  applyDisplay();
  if (
    before &&
    (before['editor.outline'] !== settings['editor.outline'] ||
      before['editor.outlineWidth'] !== settings['editor.outlineWidth'])
  )
    layoutOutline();
  for (const t of tabs.tabs) applyIndentation(t);
  refreshTabs();
  if (
    view &&
    tab &&
    !tab.json &&
    (before?.['editor.suggest'] !== settings['editor.suggest'] ||
      before?.['editor.insertTrigger'] !== settings['editor.insertTrigger'] ||
      before?.['editor.emojiSuggest'] !== settings['editor.emojiSuggest'])
  )
    setEditorCompletion(view, completionFor(tab.json, settings));
  configChanged();
  for (const p of previews()) p.setPrefs(prefsFor(settings));
  if (before && before['preview.remoteImages'] !== settings['preview.remoteImages']) redrawRich();
  sync?.setEnabled(settings['sync.scroll']);
  sync?.setMarker(settings['preview.cursorMarker']);
  refreshStatus();
  for (const t of tabs.tabs) {
    t.session.autoSave.setMode(settings['files.autoSave']);
    t.session.autoSave.setDelay(settings['files.autoSaveDelay']);
  }
  setPerfEnabled(perfForced || settings['debug.perf']);
  if (before && before.defaultView !== settings.defaultView && views && tab && !tab.json)
    void views.setView(resolveDefaultView(settings.defaultView, window.innerWidth, richEnabled()));
  const problems = problemsMessage(p);
  settingsProblems.set(problems, p.fromPome);
  settingsPick?.();
  if (before) perfLog(`settings applied · ${problemsLog(problems, settingsProblems)}`);
}

/** For the log (and the E2E tests): `ok`, `problems` or `problems · toast`. */
const problemsLog = (problems: string | null, toast: ProblemToast): string =>
  problems ? `problems${toast.shown ? ' · toast' : ''}` : 'ok';

/** `rich.enabled` turned off: every tab in Rich (Zen kept) shows the Editor (RICH_SPEC §3). */
function leaveRich(): void {
  for (const t of tabs.tabs) {
    if (t.active) continue;
    t.view = usableView(t.view, false);
  }
  if (views?.state.view === 'rich') void views.setView('editor');
}

/** After Save As: the new path's `.editorconfig` (§5.4). */
async function refreshEditorConfig(tab: Tab): Promise<void> {
  const path = tab.session.doc.path;
  if (!path) return;
  tab.editorconfig = await invoke<EditorConfig>('editorconfig_for', { path }).catch(() => ({}));
  applyIndentation(tab);
}

/** Split ratio / orientation / sides from the state, if well-formed. */
function savedLayout(raw: unknown): Pick<ViewState, 'ratio' | 'orientation' | 'swapped'> {
  const l = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const ratio = typeof l.ratio === 'number' && l.ratio > 0 && l.ratio < 1 ? l.ratio : 0.5;
  return {
    ratio,
    orientation: l.orientation === 'column' ? 'column' : 'row',
    swapped: l.swapped === true,
  };
}

/**
 * Per-file state (§11): the active tab's 1 s after the last change and on
 * blur, every tab's on switch / close.
 */
const stateSaver = new Debouncer(() => void saveFileState(cur()), 1000);

/** Zen of `tab` for the per-file state (only stored when on). */
function zenOf(tab: Tab): true | undefined {
  return (tab.active ? zen : tab.zen) || undefined;
}

async function saveFileState(tab: Tab | undefined): Promise<void> {
  const path = tab?.session.doc.path;
  if (!tab || !path || !view || !views) return;
  const was = tab.fileState;
  tab.fileState = {
    view: tab.active ? views.state.view : tab.view,
    zen: zenOf(tab),
    ...captureEditor(tab.state),
    scrollLine: tab.active ? topLine(view) : was.scrollLine,
    previewLine: tab.preview?.topLine() ?? tab.previewLine ?? was.previewLine,
  };
  await invoke('save_file_state', { path, state: tab.fileState }).catch((e: unknown) =>
    logToFile('warn', `save_file_state: ${String(e)}`),
  );
}

const layoutSaver = new Debouncer(() => {
  if (!views) return;
  const { ratio, orientation, swapped } = views.state;
  void invoke('save_layout', { layout: { ratio, orientation, swapped } }).catch(() => undefined);
}, 500);

function focusPane(pane: PaneId): void {
  if (settingsPick) return; // a view changed by the pick: it keeps the focus
  if (pane === 'editor') view?.focus();
  else curPreview()?.focus();
}

/** Shell elements, found once at startup. */
interface Shell {
  workspace: HTMLElement;
  outlineRoot: HTMLElement;
  editorPane: HTMLElement;
  previewPane: HTMLElement;
  statusRoot: HTMLElement;
  bannerRoot: HTMLElement;
  tabBarRoot: HTMLElement;
}
let shell: Shell | undefined;

/** Editor update (the active tab's state, in the view). */
function editorUpdated(u: ViewUpdate): void {
  const tab = cur();
  if (!tab || u.view !== view) return;
  outline?.update(u);
  if (u.docChanged) {
    tab.preview?.changed();
    tab.richRender?.changed();
    tab.session.edited();
    sync?.docChanged();
  }
  // Cursor sync on the user's moves only: not typing (the preview isn't
  // rendered yet), a reload or a restored selection (§9).
  if (u.selectionSet)
    sync?.selectionChanged(!u.docChanged && u.transactions.some((tr) => tr.isUserEvent('select')));
  stateSaver.trigger();
  refreshStatus();
}

/**
 * A tab for an opened document (§4.2): its editor state with the remembered
 * selections and folds (§11), its file session, a restored crash backup.
 */
function createTab(o: OpenedDocument, s: Settings, t: Target = {}): Tab {
  if (!shell) throw new Error('shell not ready');
  const doc = o.document;
  const fileState = sanitize(o.fileState);
  const detected = detectIndentation(doc.text);
  const indentation = resolveIndentation(o.editorconfig, detected, indentSettings(s));
  const json = isJson(doc.path) || !!o.title; // made by pome: the default settings
  let state = createEditorState({
    text: doc.text,
    readOnly: doc.readOnly,
    line: o.line,
    col: o.col,
    dark: theme.appearance === 'dark',
    display: editorDisplay(s, zen),
    indentation,
    keys: editorKeys(),
    completion: completionFor(json, s),
    onFollowLink: (ed, link) => void followLink(ed, link),
    onUpdate: editorUpdated,
  });
  // Remembered selections, folds and scroll; `pome f.md:5` keeps its cursor (§11).
  // A moved tab gets them once its text is back (below).
  if (!o.moved) {
    const restore = restoreSpec(state, fileState, o.line !== null);
    state = state.update({ selection: restore.selection, effects: restore.effects }).state;
  }
  const tab = new Tab({
    id: o.id,
    state,
    view: initialView({
      cli: o.view,
      link: t.view,
      remembered: fileState.view,
      json,
      setting: s.defaultView,
      windowWidth: window.innerWidth,
      richEnabled: s['rich.enabled'],
    }),
    fileState,
    editorconfig: o.editorconfig,
    detectedIndent: detected,
    indentation,
    bannerRoot: shell.bannerRoot,
    previewRoot: shell.previewPane,
    editor: () => {
      if (!view) throw new Error('no editor view');
      return view;
    },
    onBackgroundChange: (t) => {
      t.session.edited();
      t.preview?.changed();
    },
  });
  tab.json = json;
  tab.diskOf = o.diskOf ?? null;
  tab.title = o.title ?? null;
  if (doc.path === null && !tab.diskOf && !tab.title)
    tab.untitled = nextUntitled(tabs.tabs.filter((x) => x.untitled).map((x) => x.untitled));
  if (doc.path === null && !tab.diskOf) tab.untitledDir = t.dir ?? (windowRoot || null);
  tab.configGen = configGen;
  // Zen remembered (§11) over Editor or Rich, unless a view was asked for (`--view`, a link).
  if (fileState.zen && !o.view && !t.view && zenAllowed(tab.view)) tab.zen = true;
  tab.previewLine = fileState.previewLine;
  tab.scroll =
    o.line === null && fileState.scrollLine !== undefined
      ? scrollToLineEffect(state, fileState.scrollLine)
      : initialScroll(state);
  tab.session = new FileSession({
    id: o.id,
    host: tab.host,
    doc,
    backupKey: o.backupKey,
    banners: tab.banners,
    openDiskVersion: (path, encoding) => void openDiskVersion(path, encoding),
    onSave: () => {
      // `.editorconfig` wins over the settings (§5.4).
      const so = onSaveOptions(settings ?? s);
      return {
        ensureFinalNewline: tab.editorconfig.insertFinalNewline ?? so.ensureFinalNewline,
        trimTrailingWhitespace:
          tab.editorconfig.trimTrailingWhitespace ?? so.trimTrailingWhitespace,
      };
    },
    autoSave: s['files.autoSave'],
    autoSaveDelay: s['files.autoSaveDelay'],
    configFile: o.configFile ?? null,
    readonlyRequested: o.readonly,
    defaultDir: tab.untitledDir,
    onChange: (moved) => {
      if (tab.active) void syncWindow();
      // Relative images now resolve against the new folder.
      if (moved) tab.preview?.changed();
      if (moved) void refreshEditorConfig(tab);
      if (tab.active) refreshStatus();
      refreshTabs();
    },
  });
  if (o.moved) {
    // Dragged out of another window (§4.1): its unsaved text, then its
    // cursor, folds and scroll; no "restored" banner.
    if (o.restored !== null) tab.session.adopt(o.restored);
    const restore = restoreSpec(tab.state, fileState, false);
    tab.host.dispatch({ selection: restore.selection, effects: restore.effects });
    if (fileState.scrollLine !== undefined)
      tab.scroll = scrollToLineEffect(tab.state, fileState.scrollLine);
  } else if (o.restored !== null) tab.session.restore(o.restored);
  if (o.notice) toasts.show(o.notice, { durationMs: 5000 });
  if (json) void setJsonLanguage(tab);
  return tab;
}

/** `settings.json` (schema completion), the default settings or another JSON file (§11). */
async function setJsonLanguage(tab: Tab): Promise<void> {
  const m = await import('./settings-editor');
  const config = tab.session.configFile;
  const current = (key: string): unknown =>
    (settings as Record<string, unknown> | undefined)?.[key];
  const lang = tab.title
    ? m.defaultSettingsLanguage(await invoke('settings_schema'), current)
    : config === 'settings'
      ? m.settingsLanguage(await invoke('settings_schema'), current)
      : config === 'keybindings'
        ? m.keybindingsLanguage(
            {
              commands: commands
                .all()
                .map((c) => ({ id: c.id, title: c.title }))
                .sort((a, b) => a.id.localeCompare(b.id)),
              whenKeys: Object.keys(context()).sort(),
            },
            {
              ...mergeOptions(),
              defaults: defaultKeymapFor(mac),
              os: mac ? 'mac' : navigator.platform.startsWith('Win') ? 'windows' : 'linux',
            },
          )
        : m.jsonLanguage();
  setEditorLanguage(tab.host, lang);
}

/** The tab's preview, created on first use (no iframe until it is shown). */
function ensurePreview(tab: Tab): Preview {
  if (tab.preview) return tab.preview;
  const s = settings;
  const p = createPreview(tab.createPreviewBox(), {
    doc: tab.id,
    text: () => tab.state.doc.toString(),
    size: () => tab.state.doc.length,
    dir: () => dirOf(tab.session.doc.path ?? tab.diskOf) ?? (windowRoot || null),
    file: () => tab.session.doc.path ?? tab.diskOf,
    theme: () => [theme.mode, theme.appearance, theme.palette],
    prefs: () => prefsFor(settings ?? (s as Settings)),
    view: () => (tab.active ? (views?.state.view ?? tab.view) : tab.view),
    onFocus: () => views?.markFocused('preview'),
    // Shown in Preview view at startup or by `Mod+2`: the keys go to it,
    // never to the hidden editor (§6, §7).
    wantsFocus: () => tab.active && views?.focused === 'preview',
  });
  if (tab.previewLine !== undefined) p.restoreLine(tab.previewLine);
  tab.preview = p;
  return p;
}

/** How many tabs keep their preview in the background (§13.1). */
const LIVE_PREVIEWS = 3;

/**
 * The active tab's preview follows the view (§6): created and rendered when
 * shown. Only the 3 most recently used tabs keep theirs (§13.1).
 */
function updatePreview(): void {
  const tab = cur();
  if (!started || !views || !tab) return;
  const shown = previewShown(views.state.view);
  if (shown || tab.preview) {
    const p = ensurePreview(tab);
    p.setView(views.state.view);
    p.setActive(shown);
  }
  const live = tabs.tabs.filter((t) => t.preview).map((t) => t.id);
  for (const id of previewsToRelease(tabs.recent, live, LIVE_PREVIEWS))
    tabs.get(id)?.releasePreview();
}

/**
 * Makes `tab` the active one (§4.1): the outgoing tab keeps its state,
 * scroll, view and preview; the incoming one's are put back.
 */
function activate(tab: Tab): void {
  if (!view || !views) return;
  const prev = cur();
  if (prev === tab) return;
  const start = performance.now();
  const outgoing = prev ? view.state : null;
  if (prev) {
    stateSaver.cancel();
    void saveFileState(prev);
    prev.view = views.state.view;
    prev.zen = zen;
    prev.focused = views.focused;
    prev.preview?.setActive(false);
    prev.richRender?.setActive(false);
    prev.leave(view.state, view.scrollSnapshot());
  }
  tabs.activate(tab.id);
  let state = tab.enter();
  if (tab.configGen !== configGen && settings) {
    // Settings, theme or Zen changed while it was in the background.
    state = state.update({ effects: windowConfigEffects(windowConfig(tab, settings)) }).state;
    tab.configGen = configGen;
  }
  view.setState(state);
  outline?.documentChanged();
  const scroll = tab.scroll;
  tab.scroll = null;
  if (scroll) view.dispatch({ effects: scroll });
  // The find panel belongs to the window: it stays open across tabs.
  if (outgoing && findModule && shell)
    findModule.carryFind(view, findHost(shell.editorPane), outgoing);
  applyIndentation(tab);
  views.show(tab.view);
  // Zen is per tab (§4.1): its own, put back quietly.
  setZen(tab.zen, true);
  syncMode();
  updatePreview();
  sync?.viewChanged();
  void syncWindow();
  refreshStatus();
  refreshTabs();
  // Its own focused pane, the shown one outside Split (§6).
  const pane = paneOf(tab.view) ?? tab.focused;
  if (started) views.focus(pane);
  else views.markFocused(pane);
  perfLog(`tab · switch · ${(performance.now() - start).toFixed(1)} ms`);
}

/** Next / previous window of the window bar (§4.1), wrapping. */
async function stepWindowCmd(step: 1 | -1): Promise<void> {
  const label = stepWindow(windowItems, appWindow.label, step);
  if (label) await focusWindow(label);
}

async function focusWindow(label: string): Promise<void> {
  await invoke('focus_window', { label }).catch((e: unknown) =>
    toasts.show(`Couldn’t switch window: ${String(e)}`, { kind: 'error' }),
  );
}

/** Next / previous tab (§4.1), wrapping. */
function stepTab(step: 1 | -1): void {
  const t = tabs.neighbour(step);
  if (t) activate(t);
}

/** A document asked for: a file (`path`), or a new untitled buffer. */
interface Target {
  path?: string;
  line?: number;
  col?: number;
  /** A heading id (`file.md#anchor`, §7). */
  anchor?: string;
  /** Followed link: the view of the tab it was in (§6). */
  view?: View;
  /** Untitled: the folder its Save dialog starts in (§4.2). */
  dir?: string | null;
  /** Untitled: its initial unsaved text (`pome -`). */
  text?: string;
  /** `--readonly` (§5.7). */
  readonly?: boolean;
  /** `--view`, or a link's view from another window (wins over the remembered one). */
  cliView?: View;
}

/** The active tab's folder: its file's, or the one an untitled tab inherited. */
function activeDir(): string | null {
  const t = cur();
  if (!t) return null;
  return dirOf(t.session.doc.path ?? t.diskOf) ?? t.untitledDir;
}

/** The active tab is an empty, unmodified untitled buffer: a file opens in its place (§4.2). */
function replaceable(t: Tab | undefined): t is Tab {
  return (
    t !== undefined &&
    t.session.doc.path === null &&
    !t.session.dirty &&
    t.state.doc.length === 0 &&
    !t.session.doc.readOnly
  );
}

/**
 * Opens documents as tabs (§4.2): a file already open gets the focus (and
 * the cursor, if a line is given); the others open after the active tab, the
 * first one in place of an empty untitled tab. The last one is activated.
 */
async function openTargets(targets: Target[], at?: number): Promise<Tab[]> {
  if (!settings) return [];
  const result: Tab[] = [];
  let last: Tab | undefined;
  let created = false;
  let anchor: string | undefined;
  const fresh: Target[] = [];
  for (const t of targets) {
    const open = t.path ? tabs.find((x) => x.session.doc.path === t.path) : undefined;
    anchor = t.anchor;
    if (!open) fresh.push(t);
    else if (t.line !== undefined) {
      result.push(open);
      last = open;
      const line = t.line;
      const col = t.col;
      // After activation: the cursor lands in the view.
      setTimeout(() => moveCursor(open, line, col));
    } else {
      result.push(open);
      last = open;
    }
  }
  if (fresh.length) {
    const opened = await invoke<OpenedDocument[]>('open_documents', {
      targets: fresh.map((t) => ({
        path: t.path ?? null,
        line: t.line ?? null,
        col: t.col ?? null,
        text: t.text ?? null,
        readonly: t.readonly ?? false,
        view: t.cliView ?? null,
      })),
    });
    const first = fresh[0];
    let replace =
      (first?.path || first?.text !== undefined) && replaceable(cur()) ? cur() : undefined;
    for (const [i, o] of opened.entries()) {
      const tab = createTab(o, settings, fresh[i]);
      if (replace) {
        retire(replace);
        tabs.insert(tab, replace.id);
        replace = undefined;
      } else if (at !== undefined) tabs.insertAt(tab, at++);
      else tabs.insert(tab);
      result.push(tab);
      last = tab;
      created = true;
    }
    const warnings = opened.map((o) => o.document).filter((d) => d.warning && !d.malformed);
    for (const d of warnings) void message(d.warning ?? '', { title: 'pome', kind: 'warning' });
  }
  if (last) activate(last);
  if (last && anchor) await goToAnchor(last, anchor, created);
  return result;
}

/** Puts the cursor of `tab` (active) at `line` / `col`, centered (§4.2). */
function moveCursor(tab: Tab, line: number, col: number | undefined): void {
  if (!view || !tab.active) return;
  const doc = view.state.doc;
  const l = doc.line(Math.min(Math.max(line, 1), doc.lines));
  const pos = Math.min(l.from + Math.max((col ?? 1) - 1, 0), l.to);
  view.dispatch({
    selection: { anchor: pos },
    effects: [
      recordStop.of(view.state.selection.main.head),
      EditorView.scrollIntoView(pos, { y: 'center' }),
    ],
  });
}

/** `Mod+O` (§4.2): the native dialog, several files → several tabs. */
async function openFiles(): Promise<void> {
  const dir = activeDir();
  const picked = await openDialog({
    multiple: true,
    directory: false,
    ...(dir ? { defaultPath: dir } : {}),
    filters: [
      { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  const paths = Array.isArray(picked) ? picked : picked ? [picked] : [];
  if (paths.length) await openTargets(paths.map((path) => ({ path })));
}

/** A tab leaves the window for good (closed, or replaced). */
function retire(tab: Tab): void {
  tab.dispose();
  void invoke('close_document', { id: tab.id }).catch(() => undefined);
}

/**
 * `Mod+W` (§4.2): a dirty tab asks first; closing the last tab closes the
 * window (which asks).
 */
async function closeTab(tab: Tab | undefined): Promise<boolean> {
  if (!tab) return false;
  if (tabs.size === 1) {
    await appWindow.close();
    return false;
  }
  if (tab.session.dirty) activate(tab);
  if (tab.active) stateSaver.cancel();
  await saveFileState(tab);
  if (!(await tab.session.closeRequested())) return false;
  const index = tabs.indexOf(tab.id);
  const next = tabs.remove(tab.id);
  retire(tab);
  // Kept for "Reopen closed tab" (an untitled buffer closed unsaved is gone).
  const path = tab.session.doc.path;
  if (path && !tab.diskOf) {
    closedTabs.push({ path, index });
    void invoke('add_closed_tab', { path }).catch(() => undefined);
  }
  crossNav.closed(tab.id, path);
  if (next) activate(next);
  refreshTabs();
  refreshStatus();
  return true;
}

/** Closes these tabs one by one; a "Cancel" stops (§4.1 context menu). */
async function closeTabs(list: Tab[]): Promise<void> {
  for (const t of list) if (!(await closeTab(t))) return;
}

function closeOthers(tab: Tab | undefined): Promise<void> {
  return closeTabs(tabs.tabs.filter((t) => t !== tab));
}

function closeToRight(tab: Tab | undefined): Promise<void> {
  const i = tab ? tabs.indexOf(tab.id) : -1;
  return closeTabs(i < 0 ? [] : tabs.tabs.slice(i + 1));
}

/** Clean tabs; the active one stays if all are clean (the window stays). */
function closeSaved(): Promise<void> {
  let list = tabs.tabs.filter((t) => !t.session.dirty);
  if (list.length === tabs.size) list = list.filter((t) => !t.active);
  return closeTabs(list);
}

/** `Mod+Shift+T` (§4.1): the last closed file, at its place, with its state (§11). */
async function reopenClosedTab(): Promise<void> {
  const open = (p: string): boolean => tabs.find((t) => t.session.doc.path === p) !== undefined;
  const c = closedTabs.pop(open);
  if (!c) {
    flashHint('No closed tab to reopen');
    return;
  }
  await openTargets([{ path: c.path }], c.index);
}

const REVEAL = mac ? 'Reveal in Finder' : 'Reveal in File Manager';

/** "Copy path" / "Copy relative path" (§4.2): relative to the window's root. */
async function copyPath(tab: Tab | undefined, relative: boolean): Promise<void> {
  const path = tab?.session.doc.path;
  if (!path) return;
  const text = relative ? relativeTo(windowRoot, path) : path;
  try {
    await invoke('copy_text', { text });
    flashHint(relative ? 'Relative path copied' : 'Path copied');
  } catch (e) {
    toasts.show(`Couldn’t copy the path: ${String(e)}`, { kind: 'error' });
  }
}

async function revealTab(tab: Tab | undefined): Promise<void> {
  const path = tab?.session.doc.path;
  if (!path) return;
  await invoke('reveal_path', { path }).catch((e: unknown) =>
    toasts.show(`Couldn’t show the file: ${String(e)}`, { kind: 'error' }),
  );
}

/** `keybindings.json` as the window gets it (`keybindings.rs`). */
interface KeybindingsPayload {
  entries: UserEntry[];
  warnings: string[];
  error: string | null;
  /** As in `SettingsPayload`. */
  fromPome: boolean;
}

const EDITING = new Set(EDIT_COMMANDS.map((c) => c.id));

/** CodeMirror's editing keys from the effective keymap (user `when`s checked live). */
function editorKeys(): ReturnType<typeof editorKeymap> {
  return editorKeymap(dispatcher.bindings(), (w) => evaluateWhen(w, context()));
}

/** The menus show the effective shortcuts (§10). */
function sendMenuKeys(): void {
  void invoke('set_menu_keys', { keys: menuAccelerators(dispatcher.bindings()) }).catch(
    (e: unknown) => logToFile('warn', `set_menu_keys: ${String(e)}`),
  );
}

/** What the entries of `keybindings.json` are checked against. */
const mergeOptions = (): MergeOptions => ({
  mac,
  whenKeys: Object.keys(context()),
  known: (id) => commands.get(id) !== undefined,
  editing: (id) => EDITING.has(id),
});

/**
 * `keybindings.json` (§11, §12): merged with the defaults, applied live to
 * the dispatcher, the editor's keys and the menus; problems reported once
 * per change (the bad entries are skipped, the rest applies).
 */
async function applyKeybindings(p: KeybindingsPayload): Promise<void> {
  const gen = ++keybindingsGen;
  // The merge (`user-keys.ts`) loads only when the file has entries.
  const m = p.entries.length
    ? (await import('./user-keys')).mergeKeymap(defaultKeymapFor(mac), p.entries, mergeOptions())
    : { keymap: defaultKeymapFor(mac), removed: [], warnings: [] };
  if (gen !== keybindingsGen) return; // a newer version of the file arrived meanwhile
  dispatcher.setKeymap(m.keymap);
  removedBindings = m.removed;
  if (view) setEditorKeys(view, editorKeys());
  configChanged();
  if (started) sendMenuKeys();
  const problems = [
    ...(p.error ? [`${p.error}; no shortcut of the file applies`] : []),
    ...p.warnings,
    ...m.warnings,
  ];
  const more = problems.length > 4 ? ` (and ${problems.length - 4} more)` : '';
  const text = problems.length
    ? `keybindings.json: ${problems.slice(0, 4).join(' · ')}${more}`
    : null;
  keyProblems.set(text, p.fromPome);
  if (p.entries.length || text)
    perfLog(`keybindings · ${p.entries.length} user entries · ${problemsLog(text, keyProblems)}`);
}

/** `Preferences: Open Keyboard Shortcuts (JSON)`: a tab (created with a commented header). */
async function openKeybindingsFile(): Promise<void> {
  try {
    const path = await invoke<string>('open_keybindings');
    await openTargets([{ path }]);
  } catch (e) {
    toasts.show(`Couldn’t open keybindings.json: ${String(e)}`, { kind: 'error' });
  }
}

/** `Developer: Copy Diagnostics` (§13.6): version, OS, webview, changed settings. */
async function copyDiagnostics(): Promise<void> {
  try {
    await invoke<string>('copy_diagnostics');
    toasts.show('Diagnostics copied to the clipboard', { durationMs: 2500 });
  } catch (e) {
    toasts.show(`Couldn’t copy the diagnostics: ${String(e)}`, { kind: 'error' });
  }
}

/** The finder (`Mod+P`, FINDER_SPEC): in its default mode, or on `at()`. */
async function openFinder(at?: () => Promise<Place | 'browse'>): Promise<void> {
  const start = async (): Promise<Place | 'browse' | 'search'> =>
    (await at?.()) ?? settings?.['finder.defaultMode'] ?? 'browse';
  if (finder?.isOpen) {
    finder.open(await start()); // another root, or the menu
    return;
  }
  if (finderKeys || overlayFocused()) return;
  const since = performance.now();
  const restoreFocus = focusRestorer();
  dispatcher.cancelChord();
  // Keys typed before the field is there are for it, not the document.
  const early: KeyboardEvent[] = [];
  finderKeys = (e) => early.push(e) > 0;
  let place: Place | 'browse' | 'search';
  try {
    [finder, place] = await Promise.all([finder ?? loadFinder(), start()]);
  } catch (e) {
    finderKeys = null;
    toasts.show(`Couldn’t open the finder: ${String(e)}`, { kind: 'error' });
    return;
  }
  const f = finder;
  finderKeys = (e) => f.key(e);
  f.open(place, { restoreFocus, early, since });
}

/** The active tab's file, or the folder an untitled one inherited. */
function currentPlace(): { file: string | null; dir: string } | null {
  const t = cur();
  const file = t?.session.doc.path ?? t?.diskOf ?? null;
  const dir = file === null ? activeDir() : '';
  return dir === null ? null : { file, dir };
}

const rootChanged = (root: string): void => {
  windowRoot = root;
  refreshStatus();
};

/** `Mod+Alt+K N`: the finder on the current file's folder, the root if it is outside. */
async function newInFolder(): Promise<void> {
  const file = currentPlace()?.file;
  await openFinder(async () => {
    if (!file) return 'browse';
    const args = { file, dir: '', showAll: false, changeRoot: false };
    const place = await invoke<Place | null>('finder_place', args);
    return place ? { ...place, file: null } : 'browse';
  });
}

/** The current file in the finder; the root follows when it is outside (Finder §4.4). */
async function goToCurrentFolder(): Promise<void> {
  if (finder?.isOpen) {
    finder.goToCurrent();
    return;
  }
  const at = currentPlace();
  if (!at) return;
  await openFinder(async () => {
    const args = { ...at, showAll: finder?.allFiles ?? false, changeRoot: true };
    const place = await invoke<(Place & { root: string | null }) | null>('finder_place', args);
    if (place?.root) rootChanged(place.root);
    return place ?? 'browse';
  });
}

async function loadFinder(): Promise<Finder> {
  const [m, { api }, home] = await Promise.all([
    import('./finder/popup'),
    import('./finder/api'),
    homeFolder(),
  ]);
  const at = (p: { line: number | null; col: number | null }): { line?: number; col?: number } => ({
    ...(p.line !== null ? { line: p.line } : {}),
    ...(p.col !== null ? { col: p.col } : {}),
  });
  return new m.Finder(
    {
      mac,
      home,
      root: () => windowRoot,
      current: () => {
        const tab = cur();
        return tab
          ? { path: tab.session.doc.path, name: labels().get(tab.id) ?? 'Untitled' }
          : null;
      },
      currentPlace,
      rootChanged,
      openPaths,
      headings: () => (view && views?.state.view !== 'preview' ? sourceHeadings(view.state) : null),
      openFile: (path, pos, newWindow) =>
        void (newWindow
          ? openInNewWindow({ path, ...at(pos) })
          : openTargets([{ path, ...at(pos) }])),
      goToLine: (pos) => {
        const tab = cur();
        if (tab && pos.line !== null) moveCursor(tab, pos.line, pos.col ?? undefined);
      },
      goToHeading: (h) => {
        if (!view) return;
        views?.focus('editor');
        view.dispatch(jumpTo(view.state, h.from, 'start'));
      },
      revealed: (name) =>
        toasts.show(
          `${name} is a program: shown in ${mac ? 'Finder' : 'the file manager'}, not opened`,
          { durationMs: 4000 },
        ),
      openFolder: () => void openOtherFolder(),
      closed: () => {
        finderKeys = null;
      },
      perfLog: (line) => perfLog(line),
    },
    api,
  );
}

/** The files of the window's tabs. */
const openPaths = (): string[] => tabs.tabs.flatMap((t) => t.session.doc.path ?? []);

const homeFolder = (): Promise<string> =>
  import('@tauri-apps/api/path').then((p) => p.homeDir()).catch(() => '');

async function openInNewWindow(target: {
  path: string;
  line?: number;
  col?: number;
}): Promise<void> {
  await invoke('open_in_new_window', { target }).catch((e: unknown) =>
    toasts.show(`Couldn’t open a window: ${String(e)}`, { kind: 'error' }),
  );
}

/** "Open Other Folder…": the window's root changes; the finder shows it. */
async function openOtherFolder(): Promise<void> {
  const picked = await openDialog({
    directory: true,
    multiple: false,
    ...(windowRoot ? { defaultPath: windowRoot } : {}),
    title: 'Window root folder',
  });
  if (typeof picked !== 'string') return;
  try {
    rootChanged(await invoke<string>('set_window_root', { root: picked }));
  } catch (e) {
    toasts.show(`Couldn’t use that folder: ${String(e)}`, { kind: 'error' });
    return;
  }
  await openFinder();
}

/** `Mod+R` (§4.2): the closed folders and the last 30 files; `Mod+Enter` = file in a new window. */
async function openRecent(): Promise<void> {
  if (overlayFocused()) return;
  const restoreFocus = focusRestorer();
  const [m, folders, home] = await Promise.all([
    import('./recent-pick'),
    invoke<RecentFolder[]>('recent_folders').catch((): RecentFolder[] => []),
    homeFolder(),
  ]);
  if (!folders.length) {
    toasts.show('No recently closed folders', { durationMs: 2500 });
    return;
  }
  const path = await m.recentPick(folders, { home, mac, restoreFocus });
  if (path === undefined) return;
  if (!(await invoke<boolean>('open_recent_folder', { path })))
    toasts.show(`${path} is no longer there`, { kind: 'error' });
}

/** "Reopen Closed Window" (§4.1): the folder closed last, with its tabs. */
async function reopenClosedWindow(): Promise<void> {
  if (!(await invoke<boolean>('reopen_closed_window')))
    toasts.show('No closed window to reopen', { durationMs: 2500 });
}

async function clearRecent(): Promise<void> {
  await invoke('clear_recent').catch(() => undefined);
  toasts.show('Recently opened files and folders cleared', { durationMs: 2000 });
}

/** `Mod+,` (§11): `settings.json` in a tab (created the first time). */
async function openSettings(): Promise<void> {
  try {
    const path = await invoke<string>('open_settings');
    await openTargets([{ path }]);
  } catch (e) {
    toasts.show(`Couldn’t open the settings: ${String(e)}`, { kind: 'error' });
  }
}

/**
 * "Preferences: Open Default Settings" (§11): a read-only tab after the
 * `settings.json` one (else after the active one); already open: the focus.
 */
async function openDefaultSettings(): Promise<void> {
  const isOpen = (): Tab | undefined => tabs.find((t) => t.title !== null);
  const open = isOpen();
  if (open) return activate(open);
  const o = await invoke<OpenedDocument>('open_default_settings');
  if (!settings || isOpen()) return; // asked twice in a row
  const tab = createTab(o, settings);
  const empty = cur();
  const file = tabs.find((t) => t.session.configFile === 'settings');
  if (replaceable(empty)) {
    retire(empty);
    tabs.insert(tab, empty.id);
  } else if (file) tabs.insertAt(tab, tabs.indexOf(file.id) + 1);
  else tabs.insert(tab);
  activate(tab);
}

/** What the settings picks (§11) need; `run` opens one. */
async function settingsPicker(run: (o: SettingsPickOptions) => Promise<void>): Promise<void> {
  const tab = tabs.tabs.find((t) => t.session.configFile === 'settings' && t.session.dirty);
  const end = (): void => {
    settingsPick = undefined;
  };
  await run({
    schema: () => invoke('settings_schema'),
    modified: () => invoke('modified_settings'),
    reset: (key) => invoke('reset_setting', { key }),
    onError: (e) => toasts.show(`Couldn’t change the setting: ${String(e)}`, { kind: 'error' }),
    unsaved: tab && {
      save: () => tab.session.save(false),
      show: () => activate(tab),
    },
    onOpen: (applied) => (settingsPick = applied),
    restoreFocus: () => {
      end();
      views?.focus(views.focused); // a setting may have changed the view
    },
    mac,
  });
  end();
}

/** "Preferences: Change Setting…" (§11). */
async function changeSetting(): Promise<void> {
  if (overlayFocused()) return;
  const m = await import('./change-setting');
  await settingsPicker((o) =>
    m.changeSetting({
      ...o,
      values: () => settings as unknown as Record<string, unknown>,
      write: (key, value) => invoke('update_setting', { key, value }),
    }),
  );
}

/** "Preferences: Show Modified Settings", "Reset Setting to Default…" (§11). */
async function modifiedSettings(enter: 'show' | 'reset'): Promise<void> {
  if (overlayFocused()) return;
  const m = await import('./modified-settings');
  await settingsPicker((o) =>
    m.modifiedSettings({
      ...o,
      enter,
      open: showSetting,
      onUnreadable: (e) =>
        toasts.show(`Couldn’t list the modified settings: ${String(e)}`, { kind: 'error' }),
    }),
  );
}

/** `settings.json` in a tab at a setting's line, its value selected. */
async function showSetting(
  { key, line }: { key: string; line: number | null },
  schema: SettingsSchema,
): Promise<void> {
  try {
    const path = await invoke<string>('open_settings');
    const { valueRange } = await import('./settings-validate');
    const tab = (await openTargets([{ path, line: line ?? 1 }])).at(-1);
    // After the cursor of a tab already open (`openTargets`).
    setTimeout(() => {
      if (!view || !tab?.active) return;
      const range = valueRange(view.state.doc.toString(), key, schema);
      if (range) view.dispatch({ selection: { anchor: range.from, head: range.to } });
    });
  } catch (e) {
    toasts.show(`Couldn’t open the settings: ${String(e)}`, { kind: 'error' });
  }
}

/** "Open disk version" (§4.4): a read-only tab `file.md (on disk)` after the active one. */
async function openDiskVersion(path: string, encoding: string | null): Promise<void> {
  if (!settings) return;
  const o = await invoke<OpenedDocument>('open_disk_version', { path, encoding }).catch(
    (e: unknown) => {
      toasts.show(`Couldn’t read the file: ${String(e)}`, { kind: 'error' });
      return null;
    },
  );
  if (!o) return;
  // One disk version per file: the new read replaces the old one.
  const old = tabs.find((t) => t.diskOf === path);
  const tab = createTab(o, settings);
  tabs.insert(tab);
  activate(tab);
  if (old) {
    tabs.remove(old.id);
    retire(old);
    refreshTabs();
  }
}

/** Tab labels (§4.1), by id. */
function labels(): Map<string, string> {
  return tabLabels(
    tabs.tabs.map((t) => ({
      id: t.id,
      path: t.session.doc.path,
      untitled: t.untitled,
      diskOf: t.diskOf,
      title: t.title,
    })),
  );
}

function tabItems(): TabItem[] {
  const l = labels();
  const active = cur();
  return tabs.tabs.map((t) => {
    const label = l.get(t.id) ?? '';
    const { path } = t.session.doc;
    return {
      id: t.id,
      label,
      title: path ?? (t.diskOf ? `${t.diskOf} (disk version, read-only)` : label),
      dirty: t.session.dirty,
      readOnly: t.session.doc.readOnly,
      active: t === active,
    };
  });
}

/** `tabBar` (§4.1): `auto` shows it from the second tab. */
function tabBarWanted(): boolean {
  const mode = settings?.tabBar ?? 'auto';
  return mode === 'always' || (mode === 'auto' && tabs.size > 1);
}

/** Shows / hides / updates the tab bar (cheap: called on every tab change). */
function refreshTabs(): void {
  reportDirty();
  const root = shell?.tabBarRoot;
  if (!root) return;
  // `Ctrl+Tab`'s list must open at once on the first press.
  if (tabs.size > 1 && !switcherModule)
    void import('./tab-switcher').then((m) => (switcherModule = m));
  const want = tabBarWanted();
  if (root.hidden === want) {
    root.hidden = !want;
    view?.requestMeasure();
    sync?.previewLayoutChanged();
  }
  if (!want) return;
  if (tabBar) tabBar.render(tabItems());
  else void loadTabBar(root);
}

async function loadTabBar(root: HTMLElement): Promise<void> {
  if (tabBarLoading) return;
  tabBarLoading = true;
  const { TabBar } = await import('./tab-bar');
  tabBar = new TabBar(root, {
    activate: (id) => {
      const t = tabs.get(id);
      if (t) activate(t);
    },
    close: (id) => void closeTab(tabs.get(id)),
    move: (id, to) => {
      if (tabs.moveTo(id, to)) refreshTabs();
    },
    menu: (id) => void showTabMenu(id),
    list: () => void listTabs(),
    detach: (id, x, y) => void detachTab(id, x, y),
  });
  refreshTabs();
}

/** The tab's context menu (§4.1), a native menu. */
async function showTabMenu(id: string): Promise<void> {
  const tab = tabs.get(id);
  if (!tab) return;
  const { Menu } = await import('@tauri-apps/api/menu');
  const hasPath = tab.session.doc.path !== null;
  const i = tabs.indexOf(id);
  // Ids without a dot: the app menu handler (lib.rs) runs ids with one as commands.
  const menu = await Menu.new({
    items: [
      { id: 'tab-close', text: 'Close', action: () => void closeTab(tab) },
      {
        id: 'tab-close-others',
        text: 'Close Others',
        enabled: tabs.size > 1,
        action: () => void closeOthers(tab),
      },
      {
        id: 'tab-close-right',
        text: 'Close to the Right',
        enabled: i < tabs.size - 1,
        action: () => void closeToRight(tab),
      },
      { id: 'tab-close-saved', text: 'Close Saved', action: () => void closeSaved() },
      { item: 'Separator' },
      {
        id: 'tab-copy-path',
        text: 'Copy Path',
        enabled: hasPath,
        action: () => void copyPath(tab, false),
      },
      { id: 'tab-reveal', text: REVEAL, enabled: hasPath, action: () => void revealTab(tab) },
    ],
  });
  // At the pointer (a position would be in window coordinates, title bar included).
  await menu.popup();
}

/**
 * The status bar's view switcher (§6, Rich gate G1): a menu of the views,
 * the current one checked, with their keys; Zen (over Editor and Rich).
 * Items run the registered commands.
 */
async function showViewMenu(): Promise<void> {
  if (!views) return;
  const { CheckMenuItem, Menu, PredefinedMenuItem } = await import('@tauri-apps/api/menu');
  const current = views.state.view;
  const keys = menuAccelerators(dispatcher.bindings());
  const shown = VIEWS.filter((v) => v !== 'rich' || (richEnabled() && !cur()?.json));
  // Ids without a dot: the app menu handler (lib.rs) runs ids with one as commands.
  const items = await Promise.all(
    shown.map((v) =>
      CheckMenuItem.new({
        id: `view-menu-${v}`,
        text: VIEW_LABELS[v],
        checked: v === current,
        accelerator: keys[`view.${v}`],
        action: () => commands.execute(`view.${v}`),
      }),
    ),
  );
  const zenItem = await CheckMenuItem.new({
    id: 'view-menu-zen',
    text: 'Zen',
    checked: zen,
    enabled: zenAllowed(current),
    accelerator: keys['view.toggleZen'],
    action: () => commands.execute('view.toggleZen'),
  });
  const menu = await Menu.new({
    items: [...items, await PredefinedMenuItem.new({ item: 'Separator' }), zenItem],
  });
  await menu.popup();
}

/** The tab bar's overflow button / "Show All Tabs…": a quick pick of the tabs. */
async function listTabs(): Promise<void> {
  if (overlayFocused()) return;
  const restoreFocus = focusRestorer();
  const l = labels();
  const { quickPick } = await import('./quick-pick');
  const id = await quickPick(
    tabs.tabs.map((t) => ({
      label: `${t.session.dirty ? '● ' : ''}${l.get(t.id) ?? ''}`,
      description: dirOf(t.session.doc.path ?? t.diskOf) ?? undefined,
      value: t.id,
    })),
    { placeholder: 'Select a tab', title: 'Open tabs', active: cur()?.id, restoreFocus },
  );
  const t = id ? tabs.get(id) : undefined;
  if (t) activate(t);
}

/** `Ctrl+Tab` / `Ctrl+Shift+Tab` (§4.1): most recently used tabs, while `Ctrl` is held. */
async function cycleRecent(step: 1 | -1): Promise<void> {
  const held = ctrlHeld;
  const m = switcherModule ?? (switcherModule = await import('./tab-switcher'));
  const restoreFocus = focusRestorer();
  const l = labels();
  const order = [...tabs.recent, ...tabs.tabs.map((t) => t.id)].filter(
    (id, i, all) => all.indexOf(id) === i && tabs.get(id),
  );
  m.cycleTabs(
    {
      items: () =>
        order.map((id) => ({
          id,
          label: l.get(id) ?? id,
          title: tabs.get(id)?.session.doc.path ?? '',
        })),
      commit: (id) => {
        const t = tabs.get(id);
        if (t && t !== cur()) activate(t);
        else restoreFocus();
      },
      restoreFocus,
    },
    step,
    held,
  );
}

/** Go to tab 1…9 (§4.1); 9 = the last one. */
function gotoTab(n: number): void {
  const t = tabs.nth(n);
  if (t) activate(t);
}

/** Move tab left / right (§4.1). */
function moveTab(step: -1 | 1): void {
  const t = cur();
  if (t && tabs.move(t.id, step)) refreshTabs();
}

/** Tells Rust which documents are unsaved: the quit question lists them (§4.2). */
function reportDirty(): void {
  const l = labels();
  const names = tabs.tabs
    .filter((t) => t.session.dirty)
    .map((t) => (t.session.doc.path ? t.session.name : (l.get(t.id) ?? 'Untitled')));
  const key = names.join('\0');
  if (key === shownDirty) return;
  shownDirty = key;
  void invoke('set_dirty_documents', { names }).catch(() => undefined);
}

/** The status bar's root item (§4.1): the folder in Finder until "Open other folder…" (24). */
async function revealRoot(): Promise<void> {
  await invoke('reveal_path', { path: windowRoot }).catch((e: unknown) =>
    toasts.show(`Couldn’t show the folder: ${String(e)}`, { kind: 'error' }),
  );
}

/** `Mod+Shift+N` (§4.2): an empty window rooted at this one's root. */
async function newWindow(): Promise<void> {
  await invoke('new_window').catch((e: unknown) =>
    toasts.show(`Couldn’t open a window: ${String(e)}`, { kind: 'error' }),
  );
}

interface WindowRow {
  label: string;
  title: string;
  root: string;
  current: boolean;
}

/**
 * "Switch Window…" (§4.1): a quick pick of the windows, most recently focused
 * first, the previous one highlighted (so `Ctrl+W` `Enter` goes back).
 */
async function switchWindow(): Promise<void> {
  if (overlayFocused()) return;
  const rows = await invoke<WindowRow[]>('list_windows').catch(() => []);
  const restoreFocus = focusRestorer();
  const { quickPick } = await import('./quick-pick');
  const label = await quickPick(
    rows.map((w) => ({
      label: `${w.title}${w.current ? ' (this window)' : ''}`,
      description: w.root,
      value: w.label,
    })),
    {
      placeholder: 'Select a window',
      title: 'Open windows',
      matchOn: 'all',
      active: rows.find((w) => !w.current)?.label,
      restoreFocus,
    },
  );
  if (label && label !== appWindow.label) await focusWindow(label);
}

/**
 * A tab dragged out of the window (§4.1): its document moves to a new window
 * at the drop point with its unsaved text, cursor, folds, scroll and view
 * (not its undo history). The last tab stays (the window would just move).
 */
async function detachTab(id: string, x: number, y: number): Promise<void> {
  const tab = tabs.get(id);
  if (!tab || !view || !views || tabs.size < 2 || tab.diskOf || tab.title) return;
  const s = tab.session;
  const fileState: TabFileState = {
    view: tab.active ? views.state.view : tab.view,
    zen: zenOf(tab),
    ...captureEditor(tab.state),
    scrollLine: tab.active ? topLine(view) : tab.fileState.scrollLine,
    previewLine: tab.preview?.topLine() ?? tab.previewLine ?? tab.fileState.previewLine,
  };
  try {
    await invoke('detach_tab', {
      id,
      path: s.doc.path,
      encoding: s.doc.encoding,
      eol: s.doc.eol,
      bom: s.doc.bom,
      backupKey: s.key,
      text: s.dirty ? tab.state.doc.toString() : null,
      fileState,
      x,
      y,
    });
  } catch (e) {
    toasts.show(`Couldn’t move the tab: ${String(e)}`, { kind: 'error' });
    return;
  }
  if (tab.active) stateSaver.cancel();
  const next = tabs.remove(id);
  tab.dispose();
  await s.detached();
  crossNav.closed(id, s.doc.path);
  if (next) activate(next);
  refreshTabs();
  refreshStatus();
  perfLog('tab · moved to a new window');
}

/**
 * `pome …` forwarded to this window, or a link followed in another one (§3):
 * the tabs open (or get the focus), the window comes forward, a `--wait`
 * caller learns which tabs to wait for.
 */
async function serveRequest(r: OpenRequestEvent): Promise<void> {
  const targets: Target[] = r.targets.map((t) => ({
    ...(t.path !== null ? { path: t.path } : {}),
    ...(t.line !== null ? { line: t.line } : {}),
    ...(t.col !== null ? { col: t.col } : {}),
    ...(t.text !== null ? { text: t.text } : {}),
    ...(t.view !== null ? { cliView: t.view } : {}),
    ...(t.anchor !== null ? { anchor: t.anchor } : {}),
    readonly: t.readonly,
  }));
  let opened: Tab[] = [];
  try {
    opened = targets.length ? await openTargets(targets) : [];
  } finally {
    if (r.waitId !== null)
      await invoke('request_opened', { waitId: r.waitId, ids: opened.map((t) => t.id) });
  }
  for (const t of r.targets) if (t.notice) toasts.show(t.notice, { durationMs: 5000 });
  perfLog(`request served (${opened.length} tabs)`);
  if (await appWindow.isMinimized()) await appWindow.unminimize();
  await appWindow.setFocus();
}

/**
 * The app quits (§4.2): the question was asked once for every window
 * (`quit.rs`); this window saves if asked, then closes without asking.
 */
/**
 * The window's file tabs, under its root folder: `pome dir/` reopens them
 * (§3). Untitled buffers and disk-version copies aren't kept.
 */
async function saveFolderTabs(): Promise<void> {
  const paths = tabs.tabs.filter((t) => !t.diskOf).map((t) => t.session.doc.path);
  const active = cur();
  await invoke('save_folder_tabs', {
    tabs: paths.filter((p): p is string => !!p),
    active: active && !active.diskOf ? active.session.doc.path : null,
  }).catch((e: unknown) => logToFile('warn', `save_folder_tabs: ${String(e)}`));
}

async function quitWindow(mode: 'close' | 'save' | 'discard'): Promise<void> {
  stateSaver.cancel();
  await Promise.all([...tabs.tabs.map((t) => saveFileState(t)), saveFolderTabs()]);
  if (mode === 'save') {
    for (const t of tabs.tabs.filter((x) => x.session.dirty)) {
      activate(t);
      if (!(await t.session.save(false))) {
        await invoke('quit_cancelled');
        return;
      }
    }
  }
  await Promise.all(tabs.tabs.map((t) => t.session.closed()));
  await appWindow.destroy();
}

/**
 * Closing the window (§4.2): one question for all its dirty documents
 * (Save All / Don't Save / Cancel); `true` = it may close.
 */
async function confirmCloseAll(): Promise<boolean> {
  const all = [...tabs.tabs];
  const dirty = all.filter((t) => t.session.dirty);
  const [only] = dirty;
  if (dirty.length === 1 && only) {
    activate(only);
    if (!(await only.session.closeRequested())) return false;
  } else if (dirty.length > 1) {
    const names = dirty.map((t) => `• ${t.session.name}`).join('\n');
    const answer = await message(
      `Do you want to save the changes you made to ${dirty.length} documents?\n\n${names}\n\n` +
        'Your changes will be lost if you don’t save them.',
      {
        title: 'pome',
        kind: 'warning',
        buttons: { yes: 'Save All', no: 'Don’t Save', cancel: 'Cancel' },
      },
    );
    if (answer === 'Save All' || answer === 'Yes') {
      for (const t of dirty) {
        activate(t);
        if (!(await t.session.save(false))) return false;
      }
    } else if (answer !== 'Don’t Save' && answer !== 'No') return false;
  }
  await Promise.all(all.map((t) => t.session.closed()));
  return true;
}

// The window is created hidden (tauri.conf.json) and shown once the editor is
// in the DOM, so there is no white flash (§13.1). Not via
// requestAnimationFrame: a hidden WKWebView never fires it.
async function start(): Promise<void> {
  const workspace = document.getElementById('workspace');
  const editorPane = document.getElementById('editor-pane');
  const previewPane = document.getElementById('preview-pane');
  const outlineRoot = document.getElementById('outline');
  const statusRoot = document.getElementById('status-bar');
  const bannerRoot = document.getElementById('banners');
  const tabBarRoot = document.getElementById('tab-bar');
  if (
    !workspace ||
    !outlineRoot ||
    !editorPane ||
    !previewPane ||
    !statusRoot ||
    !bannerRoot ||
    !tabBarRoot
  )
    throw new Error('shell markup missing');
  shell = { workspace, outlineRoot, editorPane, previewPane, statusRoot, bannerRoot, tabBarRoot };
  registerCommands();
  // Before asking for the documents: a request sent meanwhile isn't lost.
  await appWindow.listen<OpenRequestEvent>('open-request', (e) => {
    if (started) void serveRequest(e.payload);
    else earlyRequests.push(e.payload);
  });
  await listen<'close' | 'save' | 'discard'>('quit', (e) => void quitWindow(e.payload));
  try {
    req = await invoke<OpenRequest>('initial_document');
    windowRoot = req.root;
    perfForced = req.debugPerf && !req.settings.values['debug.perf'];
    applySettings(req.settings);
    void applyKeybindings(req.keybindings);
    const initialSettings = req.settings.values;
    perfLog('document received');
    recentCommands = req.recentCommands.filter((c) => typeof c === 'string');
    findHistory = req.findHistory.filter((q) => typeof q === 'string');
    zoom = clampZoom(req.zoom);
    if (zoom !== 1) setZoom(zoom, false);
    const opened = req.documents.map((o) => createTab(o, initialSettings));
    for (const t of opened) tabs.insert(t);
    const first = (req.active === null ? undefined : opened[req.active]) ?? opened.at(-1);
    if (!first) throw new Error('no document');
    // A tab opening in Rich: its chunk before the first paint (no source flash).
    if (first.view === 'rich') await loadRich();
    // The view starts with the active tab's state (`activate` below puts it back).
    const editor = new EditorView({ state: first.state, parent: editorPane });
    view = editor;
    editor.scrollDOM.addEventListener('scroll', () => stateSaver.trigger(), { passive: true });
    installDrop(editor);
    editor.dom.addEventListener('focusin', () => views?.markFocused('editor'));
    perfLog('editor created');
    if (req.debugPerf) installKeyLatency(editor.dom);

    statusBar = new StatusBar(statusRoot, {
      run: (id) => commands.execute(id),
      keyFor: (id) => dispatcher.keyFor(id),
      viewMenu: () => void showViewMenu(),
      focusWindow: (label) => void focusWindow(label),
      moveWindow: (label, to) =>
        void invoke('move_window_in_bar', { label, to }).catch((e: unknown) =>
          console.warn('move window', e),
        ),
    });
    views = new Views({
      workspace,
      panes: { editor: editorPane, preview: previewPane },
      initial: { view: first.view, ...savedLayout(req.layout) },
      focusPane,
      switching: (from, to) => switcher?.switching(from, to),
      left: placeOutline,
      onChange: () => {
        // Zen is over Editor or Rich (§4.1): Split and Preview leave it.
        if (zen && views && !zenAllowed(views.state.view)) setZen(false);
        syncMode();
        updatePreview();
        sync?.viewChanged();
        stateSaver.trigger();
        layoutSaver.trigger();
        refreshStatus();
      },
    });
    sync = new ScrollSync({
      view: editor,
      page: () => curPreview()?.shownPage() ?? null,
      split: () => views?.state.view === 'split',
    });
    sync.setEnabled(initialSettings['sync.scroll']);
    sync.setMarker(initialSettings['preview.cursorMarker']);
    switcher = new ViewSwitcher({
      view: editor,
      preview: curPreview,
      sync,
      syncOn: () => settings?.['sync.scroll'] ?? true,
    });
    theme.subscribe((mode, appearance, palette) => {
      perfLog(`theme · ${theme.name} · ${appearance} ${palette}`);
      setEditorDark(editor, appearance === 'dark');
      configChanged();
      for (const p of previews()) p.setTheme(mode, appearance, palette);
      redrawRich();
      // Native title bar / window background follow the app theme.
      appWindow.setTheme(mode === 'auto' ? null : mode).catch((e: unknown) => console.error(e));
      refreshStatus();
    });
    activate(first);
    views.focus(views.focused);
    await listenFiles();
    await listen<SettingsPayload>('settings-changed', (e) => applySettings(e.payload));
    await listen<KeybindingsPayload>(
      'keybindings-changed',
      (e) => void applyKeybindings(e.payload),
    );
    await listen<Notice>('app-notice', (e) => showNotice(e.payload));
    // A menu item (or its key, which the page left alone) while a field
    // outside the editor has the focus: an editing command is the field's,
    // even where the command is disabled (Preview view).
    await appWindow.listen<string>('run-command', (e) => {
      if (EDITING.has(e.payload) && editInField(e.payload)) return;
      commands.execute(e.payload);
    });
    await listen<WindowItem[]>('windows-changed', (e) => {
      windowItems = e.payload;
      refreshStatus();
    });
    // Windows opened before this one listened.
    void invoke<WindowItem[]>('window_bar')
      .then((items) => {
        windowItems = items;
        refreshStatus();
      })
      .catch(() => undefined);
    req.notices.forEach(showNotice);
    sendMenuKeys();
  } finally {
    if (req?.maximized) await appWindow.maximize().catch(() => undefined);
    await appWindow.show();
    // Launched from a terminal, the app isn't active: without this the window
    // opens behind the terminal, without keyboard focus (§3: opening a file
    // focuses its window).
    await appWindow.setFocus();
    perfLog('window shown');
    // The editor first; the preview loads right after its first paint
    // (§13.1), never competing with it for the main thread, and not at all
    // in Editor view (§6). An occluded window may not paint soon: a timer.
    let previewStarted = false;
    const startPreview = (): void => {
      if (previewStarted) return;
      previewStarted = true;
      updatePreview();
    };
    afterNextPaint((t) => {
      perfLog('editor first paint', t);
      startPreview();
    });
    setTimeout(startPreview, 300);
  }
  started = true;
  perfLog(webviewFeatures());
  // A followed link that opened this window: its heading (§7).
  const linked = req.documents.at(-1);
  const active = cur();
  if (linked?.anchor && active) await goToAnchor(active, linked.anchor, true);
  for (const r of earlyRequests.splice(0)) await serveRequest(r);
  // `pome dir/` (the finder, §3), or a menu command chosen with no window.
  if (req.command) commands.execute(req.command);
  // An invalid encoding has its banner; other problems (unreadable file) a dialog.
  for (const o of req.documents) {
    const { warning, malformed } = o.document;
    if (warning && !malformed) await message(warning, { title: 'pome', kind: 'warning' });
  }
}

/** Local time as `YYYYMMDD-HHMMSS`: pasted / copied image names (§5.3). */
function timestamp(d = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** The active document's path, or `null` after a "Save the document first" toast (§5.3). */
function savedPath(): string | null {
  const path = cur()?.session.doc.path ?? null;
  if (!path)
    toasts.show('Save the document first: images are saved next to it.', { durationMs: 4000 });
  return path;
}

const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
};

setPasteHost({
  async saveImage(bytes, mime) {
    const doc = savedPath();
    if (!doc) return null;
    try {
      return await invoke<Inserted>('save_pasted_image', bytes, {
        headers: {
          'x-pome-doc': encodeURIComponent(doc),
          'x-pome-ext': IMAGE_TYPES[mime] ?? 'png',
          'x-pome-stamp': timestamp(),
        },
      });
    } catch (e) {
      toasts.show(`Couldn’t save the image: ${String(e)}`, { kind: 'error' });
      return null;
    }
  },
});

setClipboardReader(() => invoke<string | null>('clipboard_text'));

/** Suggestions and the insert picker (§5.3); none in JSON files. */
function completionFor(json: boolean, s: Settings): Extension {
  return json
    ? []
    : markdownCompletion(completionHost, {
        suggest: s['editor.suggest'],
        insertTrigger: s['editor.insertTrigger'],
        emoji: s['editor.emojiSuggest'],
      });
}

/** What completion asks the shell for (§5.3): renderer headings, folders, other files. */
const completionHost: CompletionHost = {
  headings: (text) => invoke<Heading[]>('document_headings', { text }),
  async listDir(rel) {
    const doc = cur()?.session.doc.path;
    if (!doc) return null;
    return invoke<{ name: string; dir: boolean }[]>('list_folder', { doc, rel }).catch(() => []);
  },
  async fileHeadings(rel) {
    const doc = cur()?.session.doc.path;
    if (!doc) return [];
    return invoke<Heading[]>('markdown_file_headings', { doc, rel }).catch(() => []);
  },
};

/**
 * Files dropped on the editor (§5.3): they reach Tauri as paths (the
 * webview gets no file drops). Images from elsewhere are copied next to the
 * document, other files linked, at the drop point.
 */
function installDrop(editor: EditorView): void {
  void getCurrentWebview().onDragDropEvent(async (e) => {
    if (e.payload.type !== 'drop' || !e.payload.paths.length || editor.state.readOnly) return;
    const scale = window.devicePixelRatio || 1;
    const x = e.payload.position.x / scale;
    const y = e.payload.position.y / scale;
    const pane = editor.dom.getBoundingClientRect();
    // Only drops on the editor pane.
    if (x < pane.left || x > pane.right || y < pane.top || y > pane.bottom) return;
    const doc = savedPath();
    if (!doc) return;
    const pos = editor.posAtCoords({ x, y }) ?? editor.state.selection.main.head;
    try {
      const files = await invoke<Inserted[]>('import_dropped_files', {
        doc,
        stamp: timestamp(),
        paths: e.payload.paths,
      });
      perfLog(`drop · ${files.length} files · ${files.filter((f) => f.image).length} images`);
      insertFiles(editor, files, Math.min(pos, editor.state.doc.length));
    } catch (err) {
      toasts.show(`Couldn’t add the dropped files: ${String(err)}`, { kind: 'error' });
    }
  });
}

/**
 * External changes (§4.4), to the tab of that document (a background tab
 * reloads, or shows its banner when activated); closing the window (§4.2).
 */
async function listenFiles(): Promise<void> {
  await appWindow.listen<{ id: string; path: string; kind: 'changed' | 'deleted' }>(
    'file-changed',
    (e) => {
      const s = tabs.get(e.payload.id)?.session;
      // A late event for a file the tab no longer shows (Save As).
      if (s && e.payload.path === s.doc.path) void s.diskChanged(e.payload.kind);
    },
  );
  await appWindow.onCloseRequested(async (e) => {
    stateSaver.cancel();
    await Promise.all([...tabs.tabs.map((t) => saveFileState(t)), saveFolderTabs()]);
    if (!(await confirmCloseAll())) e.preventDefault();
  });
}

void start();
