import type { Text } from '@codemirror/state';
import type { View } from './layout';
import type { EditorConfig } from './indentation';
import type { SettingsPayload } from './settings';

/** Where a document comes from (EDITOR_SPEC §14). Mirrors `document.rs`. */
export type Origin = 'file' | 'untitled' | 'stdin';

export interface DocumentInfo {
  /** Text without the BOM, line endings as in the file. */
  text: string;
  path: string | null;
  origin: Origin;
  /** `false` when the file will be created by the first save. */
  exists: boolean;
  /** `encoding_rs` name: `UTF-8`, `UTF-16LE`, `windows-1252`… */
  encoding: string;
  bom: boolean;
  eol: Eol;
  readOnly: boolean;
  /** The file can be written (or created): "Edit anyway" for `--readonly` (§5.7). */
  writable: boolean;
  /** Bytes invalid in `encoding`: read-only until "Reopen with Encoding…" (§4.2). */
  malformed: boolean;
  warning: string | null;
}

export type Eol = '\n' | '\r\n';

/** A toast raised on the Rust side (settings, state, panics). */
export interface Notice {
  kind: 'info' | 'error';
  message: string;
  /** Offer "Open log folder". */
  logAction: boolean;
}

/** A document prepared for a tab (`open.rs` `Opened`). */
export interface OpenedDocument {
  /** Document id (`d1`, `d2`…): watcher, preview resources, render stream. */
  id: string;
  document: DocumentInfo;
  line: number | null;
  col: number | null;
  /** `--view` (wins over the remembered view and `defaultView`, §6). */
  view: View | null;
  /** `--readonly` (§5.7). */
  readonly: boolean;
  /** Crash backup key of this buffer (`f-…` per file, `u-…` untitled). */
  backupKey: string;
  /** Unsaved text from a crash backup, to restore over `document.text` (§4.2). */
  restored: string | null;
  /** `.editorconfig` properties of the file (§5.4). */
  editorconfig: EditorConfig;
  /** Remembered state of this file (§11), unchecked. */
  fileState: unknown;
  /** "Open disk version" (§4.4): the file this read-only copy was read from. */
  diskOf?: string | null;
  /** Read-only text made by pome ("Default Settings", §11): its tab's name. */
  title?: string | null;
  /** `file.md#anchor` (a followed link, §7): the heading to go to. */
  anchor?: string | null;
  /** A toast once it is open (`pome -` with invalid UTF-8). */
  notice?: string | null;
  /**
   * Moved from another window (a dragged-out tab, §4.1): `restored` is its
   * unsaved text (applied silently), `fileState` its cursor, folds, view.
   */
  moved?: boolean;
  /** pome's own `settings.json` / `keybindings.json`, by real path (§11). */
  configFile?: ConfigFile | null;
}

/** pome's own config files: never auto saved (§4.2), their own completion. */
export type ConfigFile = 'settings' | 'keybindings';

/** A document asked of an existing window (`open-request` event, §3). */
export interface RequestTarget {
  path: string | null;
  line: number | null;
  col: number | null;
  /** `pome -`: the untitled tab's text. */
  text: string | null;
  readonly: boolean;
  view: View | null;
  anchor: string | null;
  notice: string | null;
}

/** `pome …` forwarded to this window, or a link from another window. */
export interface OpenRequestEvent {
  targets: RequestTarget[];
  /** Report the tabs opened (`request_opened`): a `--wait` caller. */
  waitId: number | null;
  link: boolean;
}

/** What the window opens with (`initial_document` command). */
export interface OpenRequest {
  /** One tab each, in order; `active` (an index), else the last one, is active. */
  documents: OpenedDocument[];
  active: number | null;
  /** Root folder of the window (§4.1). */
  root: string;
  /** Run once the window is up: `file.quickOpen` (`pome dir/`, §3), a menu command chosen with no window. */
  command: string | null;
  /** Open maximized (the last closed window was, §4.1). */
  maximized: boolean;
  /** `debug.perf` on (setting, `POME_DEBUG_PERF=1` or `--debug-perf`). */
  debugPerf: boolean;
  settings: SettingsPayload;
  /** `keybindings.json` (`keybindings.rs`): entries, problems. */
  keybindings: {
    entries: { key: string; command: string; when: string | null; line: number }[];
    warnings: string[];
    error: string | null;
    fromPome: boolean;
  };
  /** Split ratio, orientation, sides, unchecked. */
  layout: unknown;
  /** Palette commands, most recently used first. */
  recentCommands: string[];
  /** Search history, most recent first (§5.5). */
  findHistory: string[];
  /** Toasts raised before the page was up. */
  notices: Notice[];
  canInstallCli: boolean;
  /** UI zoom factor (§13.5), unchecked. */
  zoom: unknown;
}

/** How the file is written back; a change of any field makes the buffer dirty. */
export interface FileFormat {
  encoding: string;
  bom: boolean;
  eol: Eol;
}

export function sameFormat(a: FileFormat, b: FileFormat): boolean {
  return a.encoding === b.encoding && a.bom === b.bom && a.eol === b.eol;
}

/** Status bar label: `UTF-8`, `UTF-8 with BOM`, `UTF-16 LE`, `Windows 1252`… */
export function encodingLabel(f: Pick<FileFormat, 'encoding' | 'bom'>): string {
  const name = f.encoding.replace(/^UTF-16(LE|BE)$/, 'UTF-16 $1').replace(/^windows-/, 'Windows ');
  return f.bom && f.encoding === 'UTF-8' ? 'UTF-8 with BOM' : name;
}

/** Text with `\n` line endings, as CodeMirror holds it. */
export function normalizeEol(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

const SEP = /[/\\]/;

/** `file.md — parent-folder`, `● ` prefix when dirty (§4.1). */
export function windowTitle(path: string | null, dirty: boolean): string {
  let title = 'Untitled';
  if (path) {
    const parts = path.split(SEP).filter(Boolean);
    const name = parts.at(-1) ?? path;
    const folder = parts.at(-2);
    title = folder ? `${name} — ${folder}` : name;
  }
  return dirty ? `● ${title}` : title;
}

/** Offset of 1-based `line` / `col`, clamped to the document. */
export function offsetAt(doc: Text, line: number | null, col: number | null): number {
  if (line == null) return 0;
  const l = doc.line(Math.min(Math.max(line, 1), doc.lines));
  const c = Math.min(Math.max((col ?? 1) - 1, 0), l.length);
  return l.from + c;
}
