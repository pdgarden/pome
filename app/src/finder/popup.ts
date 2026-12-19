/**
 * The finder (`Mod+P`, FINDER_SPEC): one field that always keeps the focus, a
 * list (Recent, Fuzzy, Headings) or columns (Path), a preview, a footer. The
 * query and the mode (browse or search) are the single source of truth: going
 * somewhere only changes them, and typing never changes the mode.
 *
 * Its keys come from the window's capture listener, before the app's
 * dispatcher (`key`, §9). What depends on the rows (`Enter`, moving,
 * completing) waits for the answer to the query as it stands, and so do the
 * keys typed meanwhile: nothing acts on the rows of an older query.
 */
import { OVERLAY_ATTR } from '../commands';
import { rank } from '../fuzzy';
import { headingItems } from '../goto';
import type { SourceHeading } from '../headings';
import { tilde } from '../recent-pick';
import type { Entry, FinderApi, Place, Plan, Preview, Reply, Status } from './api';
import { fileIcon } from './icons';
import {
  complete,
  deleteSegment,
  folderQuery,
  formatSize,
  keyAction,
  middleCut,
  nextSegment,
  parentOf,
  parseQuery,
  pastQuery,
  pieces,
  placeQuery,
  suggest,
  switchMode,
  type Action,
  type Mode,
  type ParsedQuery,
  type Piece,
  type Span,
} from './logic';
import './finder.css';

export interface FinderHost {
  mac: boolean;
  /** The window's root folder and the home folder, to show. */
  root: () => string;
  home: string;
  /** The active tab: its file (`null`: untitled) and its name. */
  current: () => { path: string | null; name: string } | null;
  /** The active tab's file, or the folder an untitled one inherited. */
  currentPlace: () => { file: string | null; dir: string } | null;
  /** The window has another root. */
  rootChanged: (root: string) => void;
  /** The files of the window's tabs. */
  openPaths: () => string[];
  /** The active document's headings; `null` where they can't be jumped to. */
  headings: () => SourceHeading[] | null;
  /** The finder is closed, the focus back, when these run. */
  openFile: (path: string, at: Position, newWindow: boolean) => void;
  goToLine: (at: Position) => void;
  goToHeading: (h: SourceHeading) => void;
  /** An executable was shown in the file manager instead of opened. */
  revealed: (name: string) => void;
  /** "Open Other Folder…", which opens the finder again. */
  openFolder: () => void;
  closed: () => void;
  perfLog: (line: string) => void;
}

export interface Position {
  line: number | null;
  col: number | null;
}

type Row =
  | { kind: 'entry'; entry: Entry }
  | { kind: 'heading'; heading: SourceHeading; indent: number; hits: readonly number[] }
  /** The last row: what the query would create (§6). */
  | { kind: 'create'; plan: Plan }
  /** `:42` alone: the current file. */
  | { kind: 'line'; name: string; path: string | null };

/** What to open on, when not on a file: a folder, or the start of a mode. */
export type Start = 'browse' | 'search';

export interface OpenOptions {
  restoreFocus: () => void;
  /** Keys pressed while the code was loading. */
  early?: readonly KeyboardEvent[];
  /** When it was asked for (`performance.now()`). */
  since?: number;
}

const ROW_HEIGHT = 28;
/** Rows drawn at most. */
const MAX_ROWS = 2000;
const JUMP = 3;
const PREVIEW_DELAY = 50;
/** Asked again while the index is being built. */
const INDEXING_DELAY = 400;

const count = (n: number): string => n.toLocaleString('en');
const files = (n: number): string => `${count(n)} listed file${n === 1 ? '' : 's'}`;
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...content: (string | Node)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...content);
  return e;
}

const marked = (list: readonly Piece[]): (string | Node)[] =>
  list.map((p) => (p.hit ? el('mark', '', p.text) : p.text));

/** A folder path that is cut in its middle when it doesn't fit. */
function folderPath(path: string, spans: readonly Span[]): HTMLElement[] {
  const cut = middleCut(path);
  return [
    el('span', 'finder-path-head', ...marked(pieces(path, spans, 0, cut))),
    el('span', 'finder-path-tail', ...marked(pieces(path, spans, cut))),
  ];
}

export class Finder {
  private readonly backdrop = el('div', 'finder-backdrop');
  private readonly input = el('input', 'finder-input');
  /** The suggestion, in grey behind the field: the text typed, unseen, before it. */
  private readonly ghostTyped = el('span', 'finder-ghost-typed');
  private readonly ghostRest = el('span', 'finder-ghost-rest');
  private readonly modeButton = el('button', 'finder-mode');
  private readonly rootButton = el('button', 'finder-root');
  private readonly error = el('div', 'finder-error');
  private readonly body = el('div', 'finder-body');
  private readonly parentColumn = el('div', 'finder-column finder-parent');
  private readonly list = el('div', 'finder-column finder-list');
  private readonly preview = el('div', 'finder-column finder-preview');
  private readonly hints = el('span', 'finder-hints');
  private readonly statusLine = el('span', 'finder-status');

  private shown = false;
  private restoreFocus: () => void = () => undefined;
  /** For the window, not remembered (§7). */
  private showAll = false;

  /** Searching everywhere, or browsing (§4). */
  private search = false;
  private query: ParsedQuery = parseQuery('', false);
  /** The folder last browsed, to come back to from a search. */
  private folder = '';
  /** The query browsing wrote: `→` goes on browsing, no suggestion takes it. */
  private browsed: string | null = null;
  /** The last request, and the last one answered. */
  private asked = 0;
  private answered = 0;
  /** What waits for the answer. */
  private later: (() => void)[] = [];
  /** The files changed while a request was running. */
  private stale = false;
  /** The path to select in the next answer. */
  private wanted: string | null = null;
  private reply: Reply | null = null;
  private drawn = '';
  private rows: Row[] = [];
  private selected = -1;
  private opening = false;
  /** Something is running that the next keys have to wait for. */
  private busy = false;
  /** Changes at each opening: what an older one started is dropped. */
  private session = 0;
  /** The past queries on this root (§9.2). */
  private history: string[] = [];
  private suggestion = '';
  private composing = false;
  private indexingTimer: ReturnType<typeof setTimeout> | undefined;

  private previews = new Map<string, Preview>();
  private previewing = 0;
  private previewTimer: ReturnType<typeof setTimeout> | undefined;

  /** For the performance log. */
  private since: number | null = null;
  private indexLogged = false;

  constructor(
    private readonly host: FinderHost,
    private readonly api: FinderApi,
  ) {
    const { input } = this;
    input.type = 'text';
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-label', 'File name or path');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', 'finder-list');
    input.setAttribute('aria-autocomplete', 'list');
    this.modeButton.type = 'button';
    this.modeButton.tabIndex = -1;
    this.modeButton.title = `Browse folders or search everywhere (${host.mac ? '⌘U' : 'Ctrl+U'})`;
    this.rootButton.type = 'button';
    this.rootButton.tabIndex = -1;
    this.error.setAttribute('role', 'alert');
    this.list.id = 'finder-list';
    for (const [column, label] of [
      [this.list, 'Results'],
      [this.parentColumn, 'Parent folder'],
    ] as const) {
      column.setAttribute('role', 'listbox');
      column.setAttribute('aria-label', label);
    }
    this.body.append(this.parentColumn, this.list, this.preview);
    const ghost = el('div', 'finder-ghost', this.ghostTyped, this.ghostRest);
    ghost.setAttribute('aria-hidden', 'true');
    const field = el('div', 'finder-field', ghost, input);
    const popup = el(
      'div',
      'finder',
      el('div', 'finder-head', this.modeButton, field, this.rootButton),
      this.error,
      this.body,
      el('div', 'finder-footer', this.hints, this.statusLine),
    );
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-modal', 'true');
    popup.setAttribute('aria-label', 'Go to File');
    this.backdrop.setAttribute(OVERLAY_ATTR, '');
    this.backdrop.append(popup);
    this.listen();
  }

  private listen(): void {
    const { input } = this;
    input.addEventListener('input', () => this.changed());
    // Suggested only with the caret at the end.
    document.addEventListener('selectionchange', () => {
      if (this.shown) this.drawSuggestion();
    });
    for (const type of ['keyup', 'mouseup'])
      input.addEventListener(type, () => this.drawSuggestion());
    for (const type of ['compositionstart', 'compositionend'])
      input.addEventListener(type, () => {
        this.composing = type === 'compositionstart';
        this.drawSuggestion();
      });
    // App shortcuts already ran (capture phase): the rest stays in the field.
    input.addEventListener('keydown', (e) => e.stopPropagation());
    input.addEventListener('blur', () => {
      // Something else in the window took the focus (a tab opened from the
      // terminal): the finder leaves it there. Not when the window lost it.
      if (this.shown && document.hasFocus()) this.close(false);
    });
    this.backdrop.addEventListener('mousedown', (e) => {
      if (e.target !== input) e.preventDefault(); // the field keeps the focus
      if (e.target === this.backdrop) this.close();
    });
    this.rootButton.addEventListener('click', () => this.host.openFolder());
    this.modeButton.addEventListener('click', () => {
      this.later.push(() => this.act('switchMode'));
      this.settle();
    });
    const rowAt = (e: Event): number | null => {
      const row = (e.target as Element).closest<HTMLElement>('.finder-row');
      return row ? Number(row.dataset.index) : null;
    };
    this.list.addEventListener('click', (e) => {
      const i = rowAt(e);
      if (i !== null) this.select(i);
    });
    this.list.addEventListener('dblclick', (e) => {
      if (rowAt(e) !== null) this.act('open');
    });
    this.parentColumn.addEventListener('click', (e) => {
      const i = rowAt(e);
      const r = this.reply;
      const entry = i !== null && r?.mode === 'path' ? r.parentEntries[i] : undefined;
      if (entry?.isDir) this.browse(folderQuery(entry.path));
      else if (entry) this.reveal(entry);
    });
    this.api.onChange(() => {
      this.previews.clear();
      this.refresh();
    });
  }

  get isOpen(): boolean {
    return this.shown;
  }

  /** "All files" is on (§7). */
  get allFiles(): boolean {
    return this.showAll;
  }

  /** Shows the finder; already open (another root): starts over. */
  open(at: Start | Place, o?: OpenOptions): void {
    const place = typeof at === 'string' ? null : at;
    this.search = at === 'search';
    this.folder = '';
    this.session++;
    this.busy = false;
    this.composing = false;
    if (o) this.restoreFocus = o.restoreFocus;
    this.since = o?.since ?? null;
    this.indexLogged = false;
    this.later = [];
    this.previews.clear();
    this.reply = null;
    this.drawn = '';
    this.rows = [];
    this.selected = -1;
    this.list.replaceChildren();
    this.parentColumn.replaceChildren();
    this.preview.replaceChildren();
    this.statusLine.textContent = '';
    this.previewing++;
    this.body.dataset.mode = parseQuery('', this.search).mode;
    this.shown = true;
    this.useRoot();
    if (!this.backdrop.isConnected) document.body.append(this.backdrop);
    this.input.focus();
    if (place) this.browse(placeQuery(place), place.file);
    else this.go('');
    if (this.since !== null)
      this.host.perfLog(`finder · field ${(performance.now() - this.since).toFixed(0)} ms`);
    for (const e of o?.early ?? []) if (this.shown) this.replay(e);
  }

  /** The window's root, shown, and its past queries. */
  private useRoot(): void {
    const root = this.host.root();
    this.rootButton.title = `${root}\nOpen Other Folder…`;
    this.rootButton.replaceChildren(...folderPath(tilde(root, this.host.home), []));
    this.history = [];
    const { session } = this;
    this.api.history().then(
      (list) => {
        if (!this.shown || session !== this.session || root !== this.host.root()) return;
        this.history = list;
        this.drawSuggestion();
      },
      () => undefined, // no suggestions
    );
  }

  close(restore = true): void {
    if (!this.shown) return;
    this.shown = false;
    this.asked++;
    this.previewing++;
    this.later = [];
    this.stale = false;
    clearTimeout(this.indexingTimer);
    clearTimeout(this.previewTimer);
    this.backdrop.remove();
    this.host.closed();
    if (restore) this.restoreFocus();
  }

  // ── Keys (§9) ───────────────────────────────────────────────────────────

  /** A key of the window, before anyone else; `true` = taken. */
  key(e: KeyboardEvent, waited = false): boolean {
    // 229: the key that ends a composition (WebKit).
    if (!this.shown || e.isComposing || e.keyCode === 229) return false;
    const action = keyAction(e, this.host.mac);
    if (action === 'close') {
      this.close();
      return true;
    }
    if (!waited && (this.later.length || this.busy) && (action || typed(e))) {
      this.later.push(() => this.replay(e, true));
      return true;
    }
    if (!action) return false;
    if (action === 'lineEnd') {
      if (this.accept(this.suggestion)) return true;
      if (!e.ctrlKey) return false;
      this.input.setSelectionRange(this.input.value.length, this.input.value.length);
      this.drawSuggestion();
      return true;
    }
    // Without one: a word on macOS; elsewhere "Go Forward", not for now.
    if (action === 'acceptSegment')
      return this.accept(nextSegment(this.suggestion)) || !this.host.mac;
    if (action === 'right' && this.accept(this.suggestion)) return true;
    if ((action === 'right' || action === 'left') && !this.caretAtEnd()) return false;
    if (action === 'left' && this.query.mode !== 'path') return false;
    this.act(action, waited);
    return true;
  }

  /** A key that came too early; `waited`: its turn has come, others may follow. */
  private replay(e: KeyboardEvent, waited = false): void {
    const text = typed(e);
    if (this.key(e, waited) || !text) return;
    const { input } = this;
    input.setRangeText(text, input.selectionStart ?? 0, input.selectionEnd ?? 0, 'end');
    this.changed();
  }

  /** `first`: before the keys still waiting, which were typed after it. */
  private act(action: Action, first = false): void {
    switch (action) {
      case 'close':
        return this.close();
      case 'switchMode':
        return this.switchMode();
      case 'deleteSegment':
        return this.deleteSegment();
      case 'openFolder':
        return this.host.openFolder();
      case 'selectAll':
        return this.input.select();
      case 'toggleAll':
        this.showAll = !this.showAll;
        return this.ask(this.selectedPath());
      case 'create':
        return this.create();
      case 'nothing':
        return;
    }
    const run = (): void => this.actOnRows(action);
    if (first) this.later.unshift(run);
    else this.later.push(run);
    this.settle();
  }

  private actOnRows(action: Action): void {
    const page = Math.max(1, Math.floor(this.list.clientHeight / ROW_HEIGHT) - 1);
    switch (action) {
      case 'next':
        return this.move(1, true);
      case 'previous':
        return this.move(-1, true);
      case 'jumpDown':
        return this.move(JUMP);
      case 'jumpUp':
        return this.move(-JUMP);
      case 'pageDown':
        return this.move(page);
      case 'pageUp':
        return this.move(-page);
      case 'open':
        return void this.activate(false);
      case 'openWindow':
        return void this.activate(true);
      case 'complete':
        return this.complete();
      case 'currentFolder':
        return this.goToCurrent();
      case 'into':
      case 'right': {
        const entry = this.selectedEntry();
        if (entry?.isDir) this.browse(folderQuery(entry.path));
        else if (entry && this.query.mode !== 'path') this.reveal(entry);
        return;
      }
      case 'up':
      case 'left':
        return this.up();
    }
  }

  private caretAtEnd(): boolean {
    const { selectionStart, selectionEnd, value } = this.input;
    return selectionStart === value.length && selectionEnd === value.length;
  }

  // ── Suggestion (§9.2) ───────────────────────────────────────────────────

  private drawSuggestion(): void {
    const { input } = this;
    const had = this.suggestion !== '';
    const show = !this.composing && this.caretAtEnd() && input.value !== this.browsed;
    this.suggestion = show ? suggest(this.history, input.value, this.search) : '';
    this.ghostTyped.textContent = this.suggestion && input.value;
    this.ghostRest.textContent = this.suggestion;
    // The field has scrolled: nowhere to put it.
    if (this.suggestion && this.ghostTyped.offsetWidth > input.clientWidth) {
      this.suggestion = '';
      this.ghostTyped.textContent = this.ghostRest.textContent = '';
    }
    if (had !== (this.suggestion !== '')) this.drawHints();
  }

  /** Adds `text`, of the suggestion shown, to the query; `false`: none. */
  private accept(text: string): boolean {
    if (!text || !this.caretAtEnd()) return false;
    this.go(this.input.value + text);
    return true;
  }

  private record(query: ParsedQuery, path: string): void {
    const past = pastQuery(query, path);
    if (past) this.api.record(past).catch(() => undefined);
  }

  private deleteSegment(): void {
    const { input } = this;
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? 0;
    const before = input.value.slice(0, start);
    input.setRangeText('', start === end ? deleteSegment(before).length : start, end, 'end');
    this.changed();
  }

  // ── Query ───────────────────────────────────────────────────────────────

  /** Goes to a folder or a file in it, from either mode, then selects `want`. */
  private browse(query: string, want: string | null = null): void {
    this.search = false;
    this.browsed = query;
    this.write(query, want);
  }

  /** Browse ↔ search, with what was typed (§4). */
  private switchMode(): void {
    const { query, folder } = switchMode(this.input.value, this.search, this.folder);
    this.folder = folder;
    if (this.search) return this.browse(query);
    this.search = true;
    this.go(query);
  }

  /** Changes the query, as typing does. */
  private go(query: string): void {
    this.browsed = null;
    this.write(query);
  }

  private write(query: string, want: string | null = null): void {
    this.input.value = query;
    this.input.setSelectionRange(query.length, query.length);
    this.changed(want);
  }

  private reveal(entry: Entry): void {
    this.browse(folderQuery(parentOf(entry.path)), entry.path);
  }

  /** The folder above, the one left selected. */
  private up(): void {
    const r = this.reply;
    if (r?.mode !== 'path') return;
    if (!r.dir) this.browse('');
    else this.browse(folderQuery(parentOf(r.dir)), r.dir);
  }

  private complete(): void {
    const r = this.reply;
    const entry = this.selectedEntry();
    if (r?.mode !== 'path') {
      if (entry) this.reveal(entry);
      return;
    }
    const text = complete(this.query.text, r.filter, r.entries, entry);
    if (text !== null) this.go(text);
  }

  private changed(want: string | null = null): void {
    this.query = parseQuery(this.input.value, this.search);
    this.showError(null);
    this.modeButton.textContent =
      this.query.mode === 'headings' ? 'headings' : this.search ? 'search' : 'browse';
    this.input.placeholder = this.search
      ? 'Search every folder, or @heading'
      : 'File name, folder/, or @heading';
    this.drawSuggestion();
    this.ask(want);
  }

  /**
   * The rows for the query as it stands. `keep`: the path to select in them.
   * `quiet`: the same query again, for what changed on the disk.
   */
  private ask(keep: string | null, quiet = false): void {
    const { mode, text, line } = this.query;
    const seq = ++this.asked;
    this.wanted = keep;
    this.stale = false;
    this.drawHints();
    if (mode === 'headings' || (text === '' && line !== null)) {
      this.reply = null;
      this.drawn = '';
      this.rows = mode === 'headings' ? this.headingRows(text) : this.lineRow();
      this.answer(seq, false);
      return;
    }
    const t0 = performance.now();
    this.api
      .query(
        text,
        this.search,
        this.showAll,
        this.host.current()?.path ?? null,
        this.host.openPaths(),
      )
      .then(
        (reply) => {
          if (seq !== this.asked) return; // a newer query, or closed
          this.drawStatus(reply.status);
          const { indexing, listed } = reply.status;
          const drawn = JSON.stringify({ ...reply, status: [indexing, listed > 0] });
          const same = quiet && drawn === this.drawn;
          this.reply = reply;
          this.drawn = drawn;
          this.rows = reply.entries.slice(0, MAX_ROWS).map((entry) => ({ kind: 'entry', entry }));
          if (reply.create) this.rows.push({ kind: 'create', plan: reply.create });
          this.answer(seq, quiet, same);
          this.logAnswer(reply, quiet, t0);
          clearTimeout(this.indexingTimer);
          if (reply.status.indexing && this.shown)
            this.indexingTimer = setTimeout(() => this.refresh(), INDEXING_DELAY);
        },
        (e: unknown) => {
          if (seq !== this.asked) return;
          this.reply = null;
          this.drawn = '';
          this.rows = [];
          this.answer(seq, false);
          this.showError(message(e));
        },
      );
  }

  /** The rows are those of the current query. */
  private answer(seq: number, quiet: boolean, same = false): void {
    this.answered = seq;
    const { wanted, reply } = this;
    const at = wanted === null ? -1 : this.rows.findIndex((r) => pathOf(r) === wanted);
    this.wanted = null;
    if (at >= 0) this.selected = at;
    else {
      // The selected file is gone: its neighbor. The create row only when it
      // is alone, and not while a search may still find files.
      const others = this.rows.filter((r) => r.kind !== 'create').length;
      const searching = reply?.mode === 'fuzzy' && reply.status.indexing;
      const last = others || searching ? others - 1 : this.rows.length - 1;
      this.selected = Math.min(quiet ? Math.max(this.selected, 0) : 0, last);
    }
    if (same) this.drawSelection();
    else this.draw(quiet);
    this.settle();
    if (this.stale) this.refresh();
  }

  /** Runs what waited for the answer; it may ask something else. */
  private settle(): void {
    while (this.shown && !this.busy && this.answered === this.asked) {
      const act = this.later.shift();
      if (!act) return;
      act();
    }
  }

  /** The same query again, the selection kept on its path. */
  private refresh(): void {
    if (!this.shown) return;
    if (this.answered !== this.asked) this.stale = true;
    else if (this.reply) this.ask(this.selectedPath(), true);
  }

  private headingRows(text: string): Row[] {
    const all = this.host.headings();
    if (!all?.length) return [];
    return rank(headingItems(all), text, (i) => i.label).map(({ item, match }) => ({
      kind: 'heading',
      heading: item.value,
      indent: item.indent ?? 0,
      hits: match.positions,
    }));
  }

  private lineRow(): Row[] {
    const tab = this.host.current();
    return tab ? [{ kind: 'line', ...tab }] : [];
  }

  // ── Selection and opening (§7) ──────────────────────────────────────────

  private selectedEntry(): Entry | null {
    const row = this.rows[this.selected];
    return row?.kind === 'entry' ? row.entry : null;
  }

  /** What to keep selected: the create row only when it was chosen among others. */
  private selectedPath(): string | null {
    const row = this.rows[this.selected];
    if (!row || (row.kind === 'create' && this.rows.length === 1)) return null;
    return pathOf(row);
  }

  private select(i: number): void {
    this.selected = i;
    this.drawSelection();
  }

  private move(by: number, wrap = false): void {
    const n = this.rows.length;
    if (!n) return;
    const to = this.selected + by;
    this.select(wrap ? (to + n) % n : Math.min(Math.max(to, 0), n - 1));
  }

  /** Runs `f`, the keys typed meanwhile kept for after it; shows its error. */
  private hold(f: (current: () => boolean) => Promise<void>): void {
    const { session } = this;
    const current = (): boolean => this.shown && session === this.session;
    this.busy = true;
    f(current)
      .catch((e: unknown) => {
        if (current()) this.showError(message(e));
      })
      .finally(() => {
        if (session !== this.session) return;
        this.busy = false;
        this.settle();
      });
  }

  /** The path typed, whatever row is selected (§6). */
  private create(): void {
    const { query } = this;
    if (query.mode === 'headings' || this.opening) return;
    this.hold(async (current) => {
      const { path, isDir } = await this.api.create(query.text);
      if (!isDir) this.record(query, path);
      if (!current()) return;
      this.previews.clear();
      if (isDir) return this.browse(folderQuery(path));
      const file = await this.api.path(path, this.host.openPaths());
      if (!current()) return;
      this.close();
      this.host.openFile(file, { line: query.line, col: query.col }, false);
    });
  }

  /** The current file in its folder, the root changed if it is outside (§4.4). */
  goToCurrent(): void {
    const tab = this.host.currentPlace();
    if (!tab) return;
    this.hold(async (current) => {
      const place = await this.api.place(tab.file, tab.dir, this.showAll);
      if (!place) return;
      if (place.root !== null) this.host.rootChanged(place.root);
      if (!current()) return;
      if (place.root !== null) {
        this.previews.clear();
        this.useRoot();
      }
      this.browse(placeQuery(place), place.file);
    });
  }

  private async activate(newWindow: boolean): Promise<void> {
    const row = this.rows[this.selected];
    if (!row) return;
    const at: Position = { line: this.query.line, col: this.query.col };
    if (row.kind === 'create') {
      if (!newWindow) this.create();
      return;
    }
    if (row.kind === 'heading') {
      if (newWindow) return;
      this.close();
      this.host.goToHeading(row.heading);
      return;
    }
    if (row.kind === 'line') {
      if (newWindow && !row.path) return;
      this.close();
      if (newWindow && row.path) this.host.openFile(row.path, at, true);
      else this.host.goToLine(at);
      return;
    }
    const { entry } = row;
    if (entry.isDir) {
      if (!newWindow) this.browse(folderQuery(entry.path));
      return;
    }
    if (this.opening) return;
    this.opening = true;
    const { query } = this;
    try {
      const path = entry.text ? await this.api.path(entry.path, this.host.openPaths()) : null;
      const opened = path !== null || (await this.api.openExternal(entry.path));
      if (opened) this.record(query, entry.path);
      if (!this.shown) return;
      this.close();
      if (path !== null) this.host.openFile(path, at, newWindow);
      else if (!opened) this.host.revealed(entry.name);
    } catch (e) {
      if (!this.shown || query !== this.query) return;
      this.showError(message(e));
      this.previews.clear();
      this.refresh();
    } finally {
      this.opening = false;
    }
  }

  // ── Drawing ─────────────────────────────────────────────────────────────

  private draw(keepScroll: boolean): void {
    const { mode } = this.query;
    // No preview for headings and `:42`.
    this.body.dataset.mode = this.reply ? mode : 'headings';
    const top = this.list.scrollTop;
    const items = this.rows.map((row, i) => this.drawRow(row, i));
    const note = this.note();
    // The create row stays last.
    if (note)
      items.splice(this.reply?.create ? -1 : items.length, 0, el('div', 'finder-message', note));
    this.list.replaceChildren(...items);
    this.list.scrollTop = keepScroll ? top : 0;
    this.drawParent();
    this.drawSelection();
  }

  /** Why the list is empty, or cut. */
  private note(): string | null {
    const r = this.reply;
    const all = r?.entries.length ?? this.rows.length;
    if (all) return all > MAX_ROWS ? `First ${count(MAX_ROWS)} of ${count(all)}` : null;
    if (this.query.mode === 'headings') return 'No headings in the current file';
    if (!r) return null;
    if (r.mode === 'recent') return 'No recent files';
    const none = this.showAll ? 'Empty folder' : 'No markdown files';
    if (r.mode === 'path') return r.message ?? (r.filter ? 'Nothing matches' : none);
    if (r.status.indexing) return 'Indexing…';
    return r.status.listed || this.showAll ? 'No matching files' : none;
  }

  private drawRow(row: Row, i: number): HTMLElement {
    const out = el('div', 'finder-row');
    if (row.kind === 'entry') this.drawEntry(out, row.entry);
    else if (row.kind === 'create') {
      const plus = el('span', 'finder-plus', '+');
      plus.setAttribute('aria-hidden', 'true');
      const path = created(row.plan);
      out.title = path;
      out.append(plus, el('span', 'finder-name', 'Create ', el('span', 'finder-strong', path)));
    } else if (row.kind === 'heading') {
      const { heading, hits } = row;
      const text = heading.text || '(empty heading)';
      out.style.paddingLeft = `${12 + row.indent * 16}px`;
      const spans = hits.map((h) => [h, h + 1] as const);
      out.append(
        el('span', 'finder-name', ...marked(pieces(text, spans))),
        el('span', 'finder-muted finder-end', `H${heading.level}`),
      );
    } else {
      const { line, col } = this.query;
      out.append(
        fileIcon(row.name, false),
        el('span', 'finder-name finder-strong', row.name),
        el('span', 'finder-muted', `line ${line}${col === null ? '' : `, column ${col}`}`),
      );
    }
    out.id = `finder-row-${i}`;
    out.dataset.index = String(i);
    out.setAttribute('role', 'option');
    out.setAttribute('aria-selected', 'false');
    return out;
  }

  private drawEntry(out: HTMLElement, entry: Entry, plain = false): void {
    const { path, name, isDir } = entry;
    const spans = plain ? [] : entry.spans;
    out.title = path;
    out.append(fileIcon(name, isDir));
    if (plain || this.query.mode === 'path') {
      const label = el('span', 'finder-name', ...marked(pieces(name, spans)));
      if (isDir) label.append(el('span', 'finder-muted', '/'));
      out.append(label);
    } else {
      const at = path.length - name.length;
      out.append(el('span', 'finder-name finder-strong', ...marked(pieces(path, spans, at))));
      if (at > 0)
        out.append(
          el('span', 'finder-muted finder-folder', ...folderPath(path.slice(0, at - 1), spans)),
        );
    }
    if (plain) return;
    const end = el('span', 'finder-muted finder-end');
    if (entry.hidden) end.append(el('span', 'finder-tag', 'hidden'));
    if (entry.open) end.append(el('span', 'finder-tag', 'open'));
    if (isDir && entry.count !== null) end.append(count(entry.count));
    if (!isDir && !entry.text) {
      const mark = el('span', '', '↗');
      mark.title = 'Opens in its default app';
      end.append(mark);
    }
    if (end.hasChildNodes()) out.append(end);
  }

  private drawParent(): void {
    const r = this.reply;
    const entries = r?.mode === 'path' ? r.parentEntries.slice(0, MAX_ROWS) : [];
    let current: HTMLElement | undefined;
    this.parentColumn.replaceChildren(
      ...entries.map((entry, i) => {
        const row = el('div', 'finder-row');
        this.drawEntry(row, entry, true);
        row.dataset.index = String(i);
        row.setAttribute('role', 'option');
        const here = r?.mode === 'path' && entry.path === r.dir;
        row.setAttribute('aria-selected', String(here));
        if (here) current = row;
        return row;
      }),
    );
    current?.scrollIntoView({ block: 'nearest' });
  }

  private drawSelection(): void {
    this.list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
    const row = this.list.querySelector(`#finder-row-${this.selected}`);
    if (row) {
      row.setAttribute('aria-selected', 'true');
      row.scrollIntoView({ block: 'nearest' });
      this.input.setAttribute('aria-activedescendant', row.id);
    } else this.input.removeAttribute('aria-activedescendant');
    this.showPreview();
  }

  private drawHints(): void {
    const { mac } = this.host;
    const ctrl = mac ? '⌃' : 'Ctrl+';
    const open = `${mac ? '↩' : 'Enter'} open`;
    const create = `${mac ? '⌘↩' : 'Ctrl+Enter'} create`;
    const win = `${mac ? '⇧⌘↩' : 'Ctrl+Shift+Enter'} new window`;
    const tab = mac ? '⇥' : 'Tab';
    const other = (mode: string): string => `${mac ? '⌘U' : 'Ctrl+U'} ${mode}`;
    const all = `${ctrl}. ${this.showAll ? 'markdown only' : 'all files'}`;
    const keys: Record<Mode, string[]> = {
      path: [
        open,
        create,
        `${tab} complete`,
        `${ctrl}L into`,
        `${ctrl}H up`,
        other('search everywhere'),
        win,
        all,
      ],
      fuzzy: [open, create, `${tab} show in folder`, other('browse'), win, all],
      recent: [open, `${tab} show in folder`, other('browse'), win],
      headings: [`${mac ? '↩' : 'Enter'} go to heading`],
    };
    const accept = this.suggestion ? ['→ accept', `${mac ? '⌥→' : 'Alt+→'} up to /`] : [];
    this.hints.textContent = [...accept, ...keys[this.query.mode], 'Esc close'].join('   ');
  }

  private drawStatus(s: Status): void {
    this.statusLine.textContent = [
      s.waiting
        ? 'not indexed'
        : s.indexing
          ? 'Indexing…'
          : `${count(s.listed)} md · ${count(s.files)} files`,
      this.showAll ? 'all files' : 'md only',
      ...(s.truncated ? ['index truncated'] : []),
    ].join('   ');
  }

  private showError(text: string | null): void {
    this.error.textContent = text ?? '';
    this.error.hidden = text === null;
  }

  /** Never the query: it is the user's content (E §13.6). */
  private logAnswer(reply: Reply, quiet: boolean, t0: number): void {
    const { perfLog } = this.host;
    const now = performance.now();
    if (this.since !== null) {
      perfLog(`finder · first rows ${(now - this.since).toFixed(0)} ms`);
      this.since = null;
    }
    if (!quiet)
      perfLog(`finder · ${reply.mode} · ${reply.entries.length} rows ${(now - t0).toFixed(0)} ms`);
    if (!reply.status.indexing && !reply.status.waiting && !this.indexLogged) {
      this.indexLogged = true;
      perfLog(`finder · ${reply.status.listed} listed, ${reply.status.files} files`);
    }
  }

  // ── Preview (§8) ────────────────────────────────────────────────────────

  private showPreview(): void {
    clearTimeout(this.previewTimer);
    const seq = ++this.previewing;
    const row = this.rows[this.selected];
    if (row?.kind === 'create') {
      this.drawPlan(row.plan);
      return;
    }
    const entry = this.selectedEntry();
    if (!entry) {
      this.preview.replaceChildren();
      return;
    }
    const known = this.previews.get(entry.path);
    if (known) {
      this.drawPreview(entry, known);
      return;
    }
    this.previewTimer = setTimeout(() => {
      const t0 = performance.now();
      this.api.preview(entry.path).then(
        (p) => {
          if (seq !== this.previewing) return;
          this.previews.set(entry.path, p);
          this.drawPreview(entry, p);
          this.host.perfLog(`finder · preview ${(performance.now() - t0).toFixed(0)} ms`);
        },
        (e: unknown) => {
          if (seq === this.previewing)
            this.previewOf(entry, el('div', 'finder-message', message(e)));
        },
      );
    }, PREVIEW_DELAY);
  }

  private drawPlan(plan: Plan): void {
    const head = el(
      'div',
      'finder-preview-head',
      el('div', 'finder-strong', plan.isDir ? 'New folder' : 'New file'),
      el('div', 'finder-muted', created(plan)),
    );
    const what = plan.isDir
      ? 'Creates the folder, then shows it here.'
      : 'Creates an empty file and opens it.';
    const folders = plan.path.includes('/') ? ' Missing folders above it are created too.' : '';
    this.preview.replaceChildren(head, el('div', 'finder-message', what + folders));
    this.preview.scrollTop = 0;
  }

  private previewOf(entry: Entry, ...content: HTMLElement[]): void {
    const title = el('div', 'finder-strong', entry.isDir ? `${entry.name}/` : entry.name);
    const head = el('div', 'finder-preview-head', title);
    if (entry.path !== entry.name) head.append(el('div', 'finder-muted', entry.path));
    this.preview.replaceChildren(head, ...content);
    this.preview.scrollTop = 0;
  }

  private drawPreview(entry: Entry, p: Preview): void {
    const muted = (text: string): HTMLElement => el('div', 'finder-muted', text);
    if (p.kind === 'text') {
      this.previewOf(
        entry,
        p.text ? el('pre', '', p.text) : el('div', 'finder-message', 'Empty file'),
        ...(p.truncated ? [muted('…')] : []),
      );
    } else if (p.kind === 'file') {
      const date = p.modified === null ? null : new Date(p.modified);
      this.previewOf(
        entry,
        muted(formatSize(p.size)),
        ...(date
          ? [
              muted(
                `Modified ${date.toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}`,
              ),
            ]
          : []),
      );
    } else {
      const rows: HTMLElement[] = p.entries.map((e) => {
        const row = el('div', 'finder-item', fileIcon(e.name, e.isDir));
        row.append(e.isDir ? `${e.name}/` : e.name);
        return row;
      });
      if (p.count !== null) rows.unshift(muted(files(p.count)));
      if (!p.entries.length) rows.push(el('div', 'finder-message', 'Empty folder'));
      if (p.total > p.entries.length)
        rows.push(muted(`… ${count(p.total - p.entries.length)} more`));
      this.previewOf(entry, ...rows);
    }
  }
}

/** A plan's path as shown. */
const created = (p: Plan): string => (p.isDir ? `${p.path}/` : p.path);

function pathOf(row: Row): string | null {
  if (row.kind === 'entry') return row.entry.path;
  return row.kind === 'create' ? row.plan.path : null;
}

/** The character a key types in a field, if any. */
function typed(e: KeyboardEvent): string | null {
  return [...e.key].length === 1 && !e.ctrlKey && !e.metaKey ? e.key : null;
}
