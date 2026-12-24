/**
 * The window's document and its file (EDITOR_SPEC §4.2, §4.4): save with the
 * on-save edits, encoding / line endings, external changes (silent reload or
 * banner), crash backups, "Reopen with Encoding…", "Open disk version",
 * closing a dirty window. The Rust side (`file_commands.rs`) does the I/O.
 */
import { invoke } from '@tauri-apps/api/core';
import { confirm, message, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { completionStatus } from '@codemirror/autocomplete';
import { Transaction, type Text } from '@codemirror/state';
import { AutoSave, type AutoSaveMode } from './autosave';
import type { Banners } from './banners';
import { Debouncer } from './debounce';
import {
  encodingLabel,
  normalizeEol,
  sameFormat,
  windowTitle,
  type ConfigFile,
  type DocumentInfo,
  type Eol,
  type FileFormat,
} from './document';
import { setEditorReadOnly, type StateHost } from './editor';
import { DEFAULT_ON_SAVE, onSaveChanges, type OnSaveOptions } from './on-save';
import { perfLog } from './perf';
import type { QuickPickItem } from './quick-pick';
import { textChanges } from './text-diff';

/** Backup ≤ 2 s after the last change (§4.2): 1 s idle, 2 s max while typing. */
const BACKUP_IDLE_MS = 1000;
const BACKUP_MAX_MS = 2000;

/** "Reopen with Encoding…" list (§4.2), `encoding_rs` names. */
export const ENCODINGS: QuickPickItem<string>[] = [
  ['UTF-8', 'Unicode'],
  ['UTF-16LE', 'Unicode'],
  ['UTF-16BE', 'Unicode'],
  ['windows-1252', 'Western (ISO-8859-1, Latin-1)'],
  ['ISO-8859-15', 'Western (Latin-9)'],
  ['macintosh', 'Western (Mac Roman)'],
  ['windows-1250', 'Central European'],
  ['ISO-8859-2', 'Central European (Latin-2)'],
  ['windows-1251', 'Cyrillic'],
  ['KOI8-R', 'Cyrillic'],
  ['windows-1253', 'Greek'],
  ['windows-1254', 'Turkish'],
  ['Shift_JIS', 'Japanese'],
  ['EUC-JP', 'Japanese'],
  ['GBK', 'Simplified Chinese'],
  ['gb18030', 'Simplified Chinese'],
  ['Big5', 'Traditional Chinese'],
  ['EUC-KR', 'Korean'],
].map(([value = '', description]) => ({
  label: encodingLabel({ encoding: value, bom: false }),
  description,
  value,
}));

/** UTF-8 / UTF-16 are found from the BOM; anything else must be asked for on read. */
function forcedEncoding(encoding: string): string | null {
  return encoding === 'UTF-8' || encoding.startsWith('UTF-16') ? null : encoding;
}

/** The document's editor state: in the window's view, or held by a background tab. */
export interface DocHost extends StateHost {
  focus(): void;
}

export interface FileSessionOptions {
  /** Document id (watcher, resource roots: `open.rs`). */
  id: string;
  host: DocHost;
  doc: DocumentInfo;
  backupKey: string;
  banners: Banners;
  /** "Open disk version" (§4.4): opens a read-only tab with the disk content. */
  openDiskVersion: (path: string, encoding: string | null) => void;
  /** On-save edits (settings `files.*`). */
  onSave?: () => OnSaveOptions;
  /** `files.autoSave` at startup (`autoSave.setMode` on change). */
  autoSave?: AutoSaveMode;
  /** `files.autoSaveDelay` at startup, ms (`autoSave.setDelay` on change). */
  autoSaveDelay?: number;
  /** pome's own `settings.json` / `keybindings.json`: no auto save (§4.2). */
  configFile?: ConfigFile | null;
  /** `--readonly`: read-only, with "Edit anyway" if the file is writable (§5.7). */
  readonlyRequested?: boolean;
  /** Dirty / read-only / path / format changed; `moved` = new path. */
  onChange: (moved: boolean) => void;
  /** Untitled: the folder its Save dialog starts in (§4.2). */
  defaultDir?: string | null;
}

/** Where the Save dialog starts (§4.2): the file, else `Untitled.md` in `dir`. */
export function saveDefaultPath(path: string | null, dir: string | null | undefined): string {
  if (path) return path;
  if (!dir) return 'Untitled.md';
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return dir.endsWith(sep) ? `${dir}Untitled.md` : `${dir}${sep}Untitled.md`;
}

export class FileSession {
  doc: DocumentInfo;
  dirty = false;
  readonly autoSave: AutoSave;
  /** Which of pome's config files this is (Save As can change it). */
  configFile: ConfigFile | null;
  private readonly host: DocHost;
  private savedText: Text;
  private savedFormat: FileFormat;
  /** The file disappeared: dirty until saved (§4.4). */
  private deleted = false;
  private saving = false;
  /** A programmatic replacement is being dispatched (no dirty / backup churn). */
  private applying = false;
  private backupKey: string;
  private readonly backup: Debouncer;
  /** Backup writes / removals, in order (a late write can't undo a removal). */
  private backupOps: Promise<unknown> = Promise.resolve();
  /** `--readonly` until "Edit anyway". */
  private readonlyRequested: boolean;

  constructor(private readonly o: FileSessionOptions) {
    this.host = o.host;
    this.doc = o.doc;
    this.backupKey = o.backupKey;
    this.savedText = o.host.state.doc;
    this.savedFormat = this.format;
    this.backup = new Debouncer(() => this.writeBackup(), BACKUP_IDLE_MS, BACKUP_MAX_MS);
    this.readonlyRequested = o.readonlyRequested ?? false;
    this.configFile = o.configFile ?? null;
    if (this.readonlyRequested && !this.doc.readOnly) this.setReadOnly(true);
    this.autoSave = new AutoSave({
      mode: o.autoSave ?? 'off',
      ...(o.autoSaveDelay === undefined ? {} : { delayMs: o.autoSaveDelay }),
      // A half-typed setting must not apply: config files wait for `Mod+S`.
      canSave: () =>
        this.dirty && this.doc.path !== null && !this.doc.readOnly && this.configFile === null,
      busy: () => completionStatus(this.host.state) !== null,
      save: () => void this.save(false),
    });
    if (o.doc.malformed) this.showMalformed();
    if (this.canEditAnyway) this.showReadonly();
  }

  /** Opened `--readonly` but the file can be written (§5.7). */
  get canEditAnyway(): boolean {
    return this.readonlyRequested && this.doc.writable && !this.doc.malformed;
  }

  /** "Edit anyway": leaves the `--readonly` mode. */
  editAnyway(): void {
    if (!this.canEditAnyway) return;
    this.readonlyRequested = false;
    this.o.banners.hide('readonly');
    this.setReadOnly(false);
    this.host.focus();
  }

  private setReadOnly(ro: boolean): void {
    this.doc = { ...this.doc, readOnly: ro };
    setEditorReadOnly(this.host, ro);
    this.o.onChange(false);
  }

  private showReadonly(): void {
    this.o.banners.show('readonly', {
      message: 'Opened read-only.',
      actions: [{ label: 'Edit anyway', run: () => this.editAnyway() }],
      dismissible: true,
    });
  }

  get format(): FileFormat {
    return { encoding: this.doc.encoding, bom: this.doc.bom, eol: this.doc.eol };
  }

  /** The editor text changed (any transaction). */
  edited(): void {
    if (this.applying) return;
    this.refreshDirty();
    this.autoSave.changed();
  }

  /**
   * Restores the text of a crash backup over the disk text (undoable: undo
   * goes back to the file), with a banner offering to discard it (§4.2).
   */
  restore(text: string): void {
    this.replace(text, true);
    this.refreshDirty();
    if (!this.dirty) return;
    perfLog('banner: restored from crash backup');
    this.o.banners.show('restored', {
      message: 'Restored unsaved changes from a session that didn’t close normally.',
      actions: [
        {
          label: 'Discard',
          run: () => {
            this.replace(this.savedText.toString(), true);
            this.refreshDirty();
          },
        },
      ],
    });
  }

  /** Save / Save As (§4.2); `true` when written. */
  async save(saveAs: boolean): Promise<boolean> {
    if (this.doc.readOnly || this.saving) return false;
    this.saving = true;
    try {
      const path =
        (!saveAs && this.doc.path) ||
        (await saveDialog({
          defaultPath: saveDefaultPath(this.doc.path, this.o.defaultDir),
          filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt'] }],
        }));
      if (!path) return false;
      // Final newline / trailing spaces: an undoable edit, so the editor shows
      // exactly what is written.
      const fix = onSaveChanges(this.host.state.doc, this.o.onSave?.() ?? DEFAULT_ON_SAVE);
      if (fix.length) this.host.dispatch({ changes: fix, userEvent: 'input.save' });
      const snapshot = this.host.state.doc;
      const format = this.format;
      const { backupKey, configFile } = await invoke<{
        backupKey: string;
        configFile?: ConfigFile | null;
      }>('save_document', {
        id: this.o.id,
        path,
        text: snapshot.sliceString(0, snapshot.length, format.eol),
        encoding: format.encoding,
        bom: format.bom,
      });
      const moved = path !== this.doc.path;
      if (backupKey !== this.backupKey) this.removeBackup(this.backupKey);
      this.backupKey = backupKey;
      this.configFile = configFile ?? null;
      this.savedText = snapshot;
      this.savedFormat = format;
      this.deleted = false;
      this.doc = { ...this.doc, path, origin: 'file', exists: true };
      for (const id of ['changed', 'deleted', 'restored'] as const) this.o.banners.hide(id);
      this.refreshDirty(moved, true);
      return true;
    } catch (e) {
      await message(`Couldn’t save the file.\n\n${String(e)}`, { title: 'pome', kind: 'error' });
      return false;
    } finally {
      this.saving = false;
    }
  }

  /** `file-changed` from the watcher (§4.4). */
  async diskChanged(kind: 'changed' | 'deleted'): Promise<void> {
    if (!this.doc.path) return;
    if (kind === 'deleted') {
      perfLog('banner: file deleted on disk');
      this.deleted = true;
      this.o.banners.hide('changed');
      this.o.banners.show('deleted', {
        message: 'File deleted on disk. Saving will create it again.',
        kind: 'warning',
      });
      this.refreshDirty();
      return;
    }
    if (this.deleted) {
      this.deleted = false;
      this.o.banners.hide('deleted');
      this.refreshDirty();
    }
    if (this.dirty) this.showChanged();
    else await this.reload(false);
  }

  /**
   * Reads the file again and applies it as a diff (cursors, folds, scroll
   * kept; undoable, §5.2). `force` = the user asked (Reload): their changes go.
   */
  async reload(force: boolean): Promise<void> {
    const path = this.doc.path;
    if (!path) return;
    const before = this.host.state.doc;
    const d = await this.read(path, forcedEncoding(this.doc.encoding));
    if (!d) return;
    if (!force && this.host.state.doc !== before && this.dirty) {
      this.showChanged(); // typed while reading
      return;
    }
    const n = this.replace(d.text, true);
    this.loaded(d);
    perfLog(`reloaded from disk (${n} changes)`);
  }

  /** "Reopen with Encoding…" (§4.2): pick, then read the file again in it. */
  async reopenWithEncoding(): Promise<void> {
    const path = this.doc.path;
    if (!path) return;
    const { quickPick } = await import('./quick-pick');
    const encoding = await quickPick(ENCODINGS, {
      placeholder: 'Reopen with encoding',
      matchOn: 'all',
      active: this.doc.encoding,
    });
    if (!encoding) return;
    if (
      this.dirty &&
      !(await confirm('Reopening the file discards your unsaved changes.', {
        title: 'pome',
        kind: 'warning',
        okLabel: 'Reopen',
        cancelLabel: 'Cancel',
      }))
    )
      return;
    const d = await this.read(path, encoding);
    if (!d) return;
    // Not an edit: undo can't bring back the text decoded the other way.
    this.replace(d.text, false);
    this.loaded(d);
  }

  /** Line endings used on save (§4.2): a format change, so the buffer is dirty. */
  setEol(eol: Eol): void {
    if (this.doc.readOnly || eol === this.doc.eol) return;
    this.doc = { ...this.doc, eol };
    this.refreshDirty();
  }

  toggleEol(): void {
    this.setEol(this.doc.eol === '\n' ? '\r\n' : '\n');
  }

  /** "Open disk version" (§4.4): a read-only tab with the file's content. */
  private showDiskVersion(): void {
    const path = this.doc.path;
    if (path) this.o.openDiskVersion(path, forcedEncoding(this.doc.encoding));
  }

  /** The tab (or window) is closing (§4.2): `true` = it may close. */
  async closeRequested(): Promise<boolean> {
    if (this.dirty) {
      const name = this.name;
      const answer = await message(
        `Do you want to save the changes you made to “${name}”?\n\n` +
          'Your changes will be lost if you don’t save them.',
        {
          title: 'pome',
          kind: 'warning',
          buttons: { yes: 'Save', no: 'Don’t Save', cancel: 'Cancel' },
        },
      );
      if (answer === 'Save' || answer === 'Yes') return this.save(false);
      if (answer !== 'Don’t Save' && answer !== 'No') return false;
    }
    await this.closed();
    return true;
  }

  /** File name (folder too in the title), or `Untitled`. */
  get name(): string {
    return this.doc.path ? windowTitle(this.doc.path, false) : 'Untitled';
  }

  /** Crash backup key (`f-…` per file, `u-…` untitled). */
  get key(): string {
    return this.backupKey;
  }

  /**
   * Takes `text` as the buffer without a banner (a tab moved from another
   * window, §4.1): dirty if it differs from the file.
   */
  adopt(text: string): void {
    this.replace(text, false);
    this.refreshDirty();
  }

  /** Moved to another window: pending backup writes finish, the backup stays (its new tab owns it). */
  async detached(): Promise<void> {
    this.backup.cancel();
    this.autoSave.setMode('off');
    await this.backupOps;
  }

  /** Closed on purpose (saved, or "Don't Save"): its crash backup goes (§4.2). */
  async closed(): Promise<void> {
    this.backup.cancel();
    this.removeBackup(this.backupKey);
    await this.backupOps;
  }

  private async read(path: string, encoding: string | null): Promise<DocumentInfo | null> {
    try {
      const d = await invoke<DocumentInfo>('read_document', { path, encoding });
      if (!d.exists) {
        await this.diskChanged('deleted');
        return null;
      }
      if (d.readOnly && !d.malformed) throw new Error(d.warning ?? 'unreadable');
      return d;
    } catch (e) {
      this.o.banners.show('error', {
        message: `Couldn’t read the file from disk: ${String(e)}`,
        kind: 'warning',
      });
      return null;
    }
  }

  /** The buffer now holds `d` as on disk (reload, reopen). */
  private loaded(d: DocumentInfo): void {
    this.doc = {
      ...this.doc,
      exists: true,
      encoding: d.encoding,
      bom: d.bom,
      eol: d.eol,
      readOnly: d.readOnly || this.readonlyRequested,
      writable: d.writable,
      malformed: d.malformed,
    };
    setEditorReadOnly(this.host, this.doc.readOnly);
    this.savedText = this.host.state.doc;
    this.savedFormat = this.format;
    this.deleted = false;
    for (const id of ['changed', 'deleted', 'restored', 'error'] as const) this.o.banners.hide(id);
    if (d.malformed) this.showMalformed();
    else this.o.banners.hide('encoding');
    this.refreshDirty(false, true);
  }

  /** Replaces the editor text with `text` through a minimal diff. */
  private replace(text: string, undoable: boolean): number {
    const changes = textChanges(this.host.state.doc.toString(), normalizeEol(text));
    if (!changes.length) return 0;
    this.applying = true;
    try {
      this.host.dispatch({
        changes,
        annotations: [Transaction.addToHistory.of(undoable), Transaction.userEvent.of('reload')],
      });
    } finally {
      this.applying = false;
    }
    return changes.length;
  }

  /**
   * Recomputes `dirty`, keeps the crash backup in step (written while dirty,
   * removed once clean) and notifies. `force` notifies even if unchanged.
   */
  private refreshDirty(moved = false, force = false): void {
    const current = this.host.state.doc;
    const dirty =
      this.deleted ||
      !sameFormat(this.format, this.savedFormat) ||
      current.length !== this.savedText.length ||
      !current.eq(this.savedText);
    const changed = dirty !== this.dirty;
    this.dirty = dirty;
    if (dirty) this.backup.trigger();
    else if (changed || force) {
      this.backup.cancel();
      this.removeBackup(this.backupKey);
    }
    if (changed || moved || force) this.o.onChange(moved);
  }

  private showChanged(): void {
    perfLog('banner: file changed on disk');
    this.o.banners.show('changed', {
      message: 'File changed on disk.',
      kind: 'warning',
      actions: [
        { label: 'Reload', run: () => void this.reload(true) },
        { label: 'Keep mine', run: () => undefined },
        { label: 'Open disk version', run: () => this.showDiskVersion() },
      ],
      dismissible: false,
    });
  }

  private showMalformed(): void {
    this.o.banners.show('encoding', {
      message: `This file isn’t valid ${encodingLabel(this.doc)}: it is open read-only so it can’t be damaged.`,
      kind: 'warning',
      actions: [{ label: 'Reopen with Encoding…', run: () => void this.reopenWithEncoding() }],
    });
  }

  private writeBackup(): void {
    if (!this.dirty) return;
    const backup = {
      key: this.backupKey,
      path: this.doc.path,
      text: this.host.state.doc.toString(),
      ...this.format,
    };
    this.queueBackup(async () => {
      await invoke('write_backup', { backup });
      perfLog(`crash backup written (${backup.text.length} chars)`);
    });
  }

  private removeBackup(key: string): void {
    this.queueBackup(() => invoke('remove_backup', { key }));
  }

  private queueBackup(op: () => Promise<unknown>): void {
    this.backupOps = this.backupOps.then(op).catch((e: unknown) => {
      console.error('crash backup:', e);
    });
  }
}
