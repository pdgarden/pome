/**
 * Settings as the frontend sees them (EDITOR_SPEC §11). The typed defaults,
 * validation and schema live on the Rust side (`settings.rs`): every key
 * arrives resolved, so this file only mirrors the types.
 */
import type { AutoSaveMode } from './autosave';
import type { CodeMode, PreviewPrefs } from './bridge';
import type { CursorBlinking, EditorDisplay, WhitespaceMode } from './editor-display';
import type { IndentSettings } from './indentation';
import { defaultView as autoView, type View } from './layout';
import type { OnSaveOptions } from './on-save';
import type { ThemeName } from './theme';

export interface Settings {
  theme: ThemeName;
  defaultView: 'auto' | View;
  cycleViews: View[];
  tabBar: 'auto' | 'always' | 'never';
  'editor.fontFamily': string;
  'editor.fontSize': number;
  'editor.lineHeight': number;
  'editor.softWrap': boolean;
  'editor.wrapColumn': number;
  'editor.headingSizes': boolean;
  'editor.lineNumbers': boolean;
  'editor.outline': boolean;
  /** px (180–400). */
  'editor.outlineWidth': number;
  'editor.rulers': number[];
  'editor.indentGuides': boolean;
  'editor.renderWhitespace': WhitespaceMode;
  'editor.insertSpaces': boolean;
  'editor.tabSize': number;
  'editor.detectIndentation': boolean;
  'editor.scrollPastEnd': boolean;
  'editor.cursorBlinking': CursorBlinking;
  'editor.cursorWidth': number;
  'editor.imagesFolder': string;
  'editor.suggest': boolean;
  'editor.insertTrigger': string;
  'editor.emojiSuggest': boolean;
  'files.ensureFinalNewline': boolean;
  'files.trimTrailingWhitespace': boolean;
  'files.autoSave': AutoSaveMode;
  /** `afterDelay` delay, ms (200–60000). */
  'files.autoSaveDelay': number;
  'preview.toc': boolean;
  'preview.justify': boolean;
  'preview.language': string;
  'preview.codeMode': CodeMode;
  'preview.lineNumbers': boolean;
  'preview.tablesWide': boolean;
  'preview.minimap': boolean;
  'preview.singleKeyShortcuts': boolean;
  'preview.remoteImages': 'allow' | 'block';
  'preview.cursorMarker': boolean;
  'sync.scroll': boolean;
  'zen.columnHint': boolean;
  'rich.enabled': boolean;
  'rich.slashMenu': boolean;
  'rich.revealAll': boolean;
  'finder.defaultMode': 'browse' | 'search';
  'finder.showGitignored': boolean;
  'finder.showTrackedDotFolders': boolean;
  'finder.showDotFiles': boolean;
  'finder.extraExtensions': string[];
  'debug.perf': boolean;
}

/** `settings-changed` payload and part of the first page (`Parsed` in Rust). */
export interface SettingsPayload {
  values: Settings;
  /** Unknown keys, wrong types (the default was used). */
  warnings: string[];
  /** Unreadable / invalid file: all defaults. */
  error: string | null;
  /** The file holds what pome last wrote: its problems show in the tab, not in a toast. */
  fromPome: boolean;
}

/** The editor's display settings (§5.4), Zen mode (§4.1) and the Rich view (RICH_SPEC §9). */
export function editorDisplay(s: Settings, zen = false, rich = false): EditorDisplay {
  return {
    fontFamily: s['editor.fontFamily'],
    fontSize: s['editor.fontSize'],
    lineHeight: s['editor.lineHeight'],
    softWrap: s['editor.softWrap'],
    wrapColumn: s['editor.wrapColumn'],
    headingSizes: s['editor.headingSizes'],
    lineNumbers: s['editor.lineNumbers'],
    rulers: s['editor.rulers'],
    indentGuides: s['editor.indentGuides'],
    renderWhitespace: s['editor.renderWhitespace'],
    scrollPastEnd: s['editor.scrollPastEnd'],
    cursorBlinking: s['editor.cursorBlinking'],
    cursorWidth: s['editor.cursorWidth'],
    zen,
    zenHint: s['zen.columnHint'],
    rich,
    slashMenu: s['rich.slashMenu'],
    revealAll: s['rich.revealAll'],
  };
}

/** The indentation settings (§5.4), below `.editorconfig` and detection. */
export function indentSettings(s: Settings): IndentSettings {
  return {
    insertSpaces: s['editor.insertSpaces'],
    tabSize: s['editor.tabSize'],
    detectIndentation: s['editor.detectIndentation'],
  };
}

/** The preview preferences (RENDERING_SPEC §17, EDITOR_SPEC §7), pushed to the iframe. */
export function previewPrefs(s: Settings): PreviewPrefs {
  return {
    toc: s['preview.toc'],
    justify: s['preview.justify'],
    language: s['preview.language'],
    codeMode: s['preview.codeMode'],
    lineNumbers: s['preview.lineNumbers'],
    tablesWide: s['preview.tablesWide'],
    minimap: s['preview.minimap'],
    remoteImages: s['preview.remoteImages'],
  };
}

/** The settings with a toggle of their own that change how the editor draws the text (§11). */
export type DisplayToggle =
  | 'editor.softWrap'
  | 'editor.lineNumbers'
  | 'editor.headingSizes'
  | 'editor.renderWhitespace'
  | 'rich.revealAll';

const DISPLAY_LABEL: Record<DisplayToggle, string> = {
  'editor.softWrap': 'Word wrap',
  'editor.lineNumbers': 'Line numbers',
  'editor.headingSizes': 'Heading sizes',
  'editor.renderWhitespace': 'Whitespace',
  'rich.revealAll': 'All markers',
};

/** A toggle's state, as the View menu checks it: for whitespace, `all`. */
export function displayOn(s: Settings, key: DisplayToggle): boolean {
  return key === 'editor.renderWhitespace' ? s[key] === 'all' : s[key];
}

/** The value a toggle writes: whitespace goes `all` ↔ `trailing`, from `none` / `boundary` to `all`. */
export function toggledDisplay(s: Settings, key: DisplayToggle): boolean | WhitespaceMode {
  const on = !displayOn(s, key);
  return key === 'editor.renderWhitespace' ? (on ? 'all' : 'trailing') : on;
}

/** The status bar's words after a toggle; says where it shows if `view` doesn't show it. */
export function displayHint(s: Settings, key: DisplayToggle, view: View): string {
  const value = s[key];
  const state = typeof value === 'string' ? value : value ? 'on' : 'off';
  const rich = key === 'rich.revealAll';
  const seen = rich ? view === 'rich' : view === 'editor' || view === 'split';
  return `${DISPLAY_LABEL[key]}: ${state}${seen ? '' : ` (in ${rich ? 'Rich' : 'the Editor'})`}`;
}

const CODE_MODES: readonly CodeMode[] = ['scroll', 'wrap', 'wide'];

/** The next code block mode of `w`: scroll → wrap → wide (RENDERING_SPEC §7). */
export function nextCodeMode(mode: CodeMode): CodeMode {
  return CODE_MODES[(CODE_MODES.indexOf(mode) + 1) % CODE_MODES.length] ?? 'scroll';
}

/** A code block mode in a toast (mdv's wording). */
export function codeModeLabel(mode: CodeMode): string {
  return { scroll: 'scroll', wrap: 'wrap', wide: 'full width' }[mode];
}

export function onSaveOptions(s: Settings): OnSaveOptions {
  return {
    ensureFinalNewline: s['files.ensureFinalNewline'],
    trimTrailingWhitespace: s['files.trimTrailingWhitespace'],
  };
}

/** A view as shown: Rich is Editor while `rich.enabled` is off (RICH_SPEC §3 "Rollout"). */
export function usableView(view: View, richEnabled: boolean): View {
  return view === 'rich' && !richEnabled ? 'editor' : view;
}

/** `defaultView` resolved for a window this wide (§6). */
export function resolveDefaultView(
  setting: Settings['defaultView'],
  windowWidth: number,
  richEnabled = false,
): View {
  return usableView(setting === 'auto' ? autoView(windowWidth) : setting, richEnabled);
}

/**
 * The view of a new tab (§6): `--view` > the view of the tab a link was
 * followed from > remembered for this file > JSON: Editor > `defaultView`.
 * Rich is Editor while `rich.enabled` is off, and for JSON (not markdown).
 */
export function initialView(o: {
  cli: View | null;
  link?: View;
  remembered?: View;
  json: boolean;
  setting: Settings['defaultView'];
  windowWidth: number;
  richEnabled?: boolean;
}): View {
  const v =
    o.cli ??
    o.link ??
    o.remembered ??
    (o.json ? 'editor' : resolveDefaultView(o.setting, o.windowWidth, o.richEnabled));
  return usableView(v, (o.richEnabled ?? false) && !o.json);
}

/**
 * The text of the settings problems toast, or `null` when there is none.
 * Shown once per distinct set of problems (§11: reported once).
 */
export function problemsMessage(p: Pick<SettingsPayload, 'warnings' | 'error'>): string | null {
  if (p.error) return p.error;
  if (!p.warnings.length) return null;
  const [first, ...rest] = p.warnings;
  const more = rest.length ? ` (and ${rest.length} more)` : '';
  return `settings.json: ${first}${more}`;
}
