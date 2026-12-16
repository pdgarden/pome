/**
 * The finder popup (FILE_FINDER_SPEC.md): one input that always keeps the
 * focus, a single list (Recent / Fuzzy) or yazi-style columns (Path), a
 * preview column, a footer. The query is the single source of truth: every
 * navigation action is a change to the query (§9.2).
 */
import {
  api,
  type CreatePlan,
  type Entry,
  type IndexStatus,
  type Preview,
  type QueryResult,
} from './api';
import { fileIcon } from './icons';
import {
  acceptNextSegment,
  completePath,
  deletePreviousSegment,
  dirQuery,
  formatSize,
  highlight,
  middleTruncate,
  modeOf,
  parentOf,
  pushHistory,
  suggest,
  type Mode,
} from './logic';
import './finder.css';

export interface FinderHost {
  mac: boolean;
  /** The open file (relative path), excluded from Recent (§5.1). */
  currentFile(): string | null;
  /** Opens a file; rejects with a message shown under the input. */
  open(file: { path: string; isMarkdown: boolean }): Promise<void>;
  /** The popup closed; `opened` = a file was opened. */
  closed(opened: boolean): void;
}

type Row = { kind: 'entry'; entry: Entry } | { kind: 'create'; plan: CreatePlan };

const ROW_HEIGHT = 28;
/** Rows drawn at most in Path mode (huge folders). */
const MAX_ROWS = 2000;
const PREVIEW_DEBOUNCE_MS = 50;
/** Folder part of a fuzzy row, in chars, before middle truncation (§15). */
const MAX_DIR_CHARS = 60;
/** Rows moved by `Cmd/Ctrl+↑/↓`. */
const JUMP_ROWS = 3;

const mdCountText = (n: number): string => `${n.toLocaleString('en')} md`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Appends `chars` (each with its original index, `-1` = never a hit) with hits marked. */
function appendHighlighted(
  parent: HTMLElement,
  chars: readonly [string, number][],
  hits: ReadonlySet<number>,
): void {
  const segs = highlight(
    chars.map(([c]) => c),
    new Set(chars.flatMap(([, i], k) => (i >= 0 && hits.has(i) ? [k] : []))),
  );
  for (const s of segs) {
    if (s.hit) parent.append(el('mark', '', s.text));
    else parent.append(s.text);
  }
}

const indexed = (s: string): [string, number][] => Array.from(s).map((c, i) => [c, i]);

function loadHistory(key: string): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export class FinderPopup {
  private readonly backdrop = el('div', 'finder-backdrop');
  private readonly input = el('input', 'finder-input');
  /** The grey suggestion behind the input: typed text (invisible) + the rest. */
  private readonly ghost = el('div', 'finder-ghost');
  private readonly ghostTyped = el('span', 'finder-ghost-typed');
  private readonly ghostRest = el('span', 'finder-ghost-rest');
  private readonly modeLabel = el('span', 'finder-mode');
  private readonly rootLabel = el('span', 'finder-root');
  private readonly errorLine = el('div', 'finder-error');
  private readonly body = el('div', 'finder-body');
  private readonly parentCol = el('div', 'finder-col finder-parent');
  private readonly listCol = el('div', 'finder-col finder-list');
  private readonly previewCol = el('div', 'finder-col finder-preview');
  private readonly hints = el('span', 'finder-hints');
  private readonly statusEl = el('span', 'finder-status');

  private isOpenState = false;
  private showAll = false;
  private result: QueryResult | null = null;
  private rows: Row[] = [];
  private sel = -1;
  private seq = 0;
  private previewSeq = 0;
  private previewTimer = 0;
  private statusTimer = 0;
  private readonly previewCache = new Map<string, Preview>();
  /** Entry to select when the next results arrive (go up, reveal, Tab). */
  private pendingSelect: string | null = null;
  private status: IndexStatus | null = null;
  /** Queries that opened something, most recent first (per workspace). */
  private history: string[];
  private readonly historyKey: string;
  /** The history entry shown in grey after the typed text, if any. */
  private suggestion: string | null = null;

  constructor(
    private readonly host: FinderHost,
    rootName: string,
  ) {
    const popup = el('div', 'finder');
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-modal', 'true');
    popup.setAttribute('aria-label', 'Find a file');
    const head = el('div', 'finder-head');
    this.input.type = 'text';
    this.input.spellcheck = false;
    this.input.autocomplete = 'off';
    this.input.setAttribute('autocorrect', 'off');
    this.input.setAttribute('autocapitalize', 'off');
    this.input.setAttribute('role', 'combobox');
    this.input.setAttribute('aria-expanded', 'true');
    this.input.setAttribute('aria-controls', 'finder-list');
    this.input.setAttribute('aria-autocomplete', 'list');
    this.input.placeholder = 'Search files, type a path with /, or a new file name';
    this.rootLabel.textContent = rootName;
    this.historyKey = `finder.history:${rootName}`;
    this.history = loadHistory(this.historyKey);
    this.ghost.setAttribute('aria-hidden', 'true');
    this.ghost.append(this.ghostTyped, this.ghostRest);
    const inputWrap = el('div', 'finder-input-wrap');
    inputWrap.append(this.ghost, this.input);
    head.append(this.modeLabel, inputWrap, this.rootLabel);
    this.errorLine.hidden = true;
    this.errorLine.setAttribute('role', 'alert');
    this.listCol.id = 'finder-list';
    this.listCol.setAttribute('role', 'listbox');
    this.listCol.setAttribute('aria-label', 'Results');
    this.parentCol.setAttribute('role', 'listbox');
    this.parentCol.setAttribute('aria-label', 'Parent folder');
    this.body.append(this.parentCol, this.listCol, this.previewCol);
    const footer = el('div', 'finder-footer');
    footer.append(this.hints, this.statusEl);
    popup.append(head, this.errorLine, this.body, footer);
    this.backdrop.append(popup);
    this.backdrop.hidden = true;
    document.body.append(this.backdrop);

    this.input.addEventListener('input', () => {
      this.clearError();
      this.pendingSelect = null;
      this.updateGhost();
      void this.refresh();
    });
    this.input.addEventListener('keydown', (e) => this.onKey(e));
    // The caret left the end: no suggestion (zsh shows it only there).
    for (const ev of ['keyup', 'mouseup', 'blur'] as const)
      this.input.addEventListener(ev, () => this.updateGhost());
    this.backdrop.addEventListener('mousedown', (e) => {
      if (e.target === this.backdrop) {
        e.preventDefault();
        this.close(false);
      }
    });
    // Rows never take the focus from the input.
    popup.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement).closest('.finder-row')) e.preventDefault();
    });
    this.listCol.addEventListener('click', (e) => {
      const i = this.rowIndex(e);
      if (i !== null) this.select(i);
    });
    this.listCol.addEventListener('dblclick', (e) => {
      const i = this.rowIndex(e);
      if (i !== null) {
        this.select(i);
        void this.activate();
      }
    });
    this.parentCol.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('.finder-row');
      const r = this.result;
      if (!row || r?.mode !== 'path') return;
      const entry = r.parentEntries[Number(row.dataset.i)];
      if (!entry) return;
      if (entry.isDir) this.setQuery(dirQuery(entry.path));
      else this.setQuery(dirQuery(parentOf(entry.path)), entry.path);
    });
    void api.onIndexChanged(() => {
      void this.refreshStatus();
      if (!this.isOpenState) return;
      this.previewCache.clear();
      const row = this.rows[this.sel];
      void this.refresh(row?.kind === 'entry' ? row.entry.path : null);
    });
  }

  get isOpen(): boolean {
    return this.isOpenState;
  }

  /** Shows the popup with `query` (§4); already open: just sets the query. */
  open(query = ''): void {
    if (!this.isOpenState) {
      this.isOpenState = true;
      this.previewCache.clear();
      this.backdrop.hidden = false;
      void this.refreshStatus();
    }
    this.setQuery(query);
    this.input.focus();
  }

  close(opened: boolean): void {
    if (!this.isOpenState) return;
    this.isOpenState = false;
    this.seq++;
    this.previewSeq++;
    clearTimeout(this.previewTimer);
    clearTimeout(this.statusTimer);
    this.backdrop.hidden = true;
    this.clearError();
    this.host.closed(opened);
  }

  // ── Query ─────────────────────────────────────────────────────────────

  private setQuery(query: string, select: string | null = null): void {
    this.input.value = query;
    this.input.setSelectionRange(query.length, query.length);
    this.pendingSelect = select;
    this.clearError();
    this.updateGhost();
    void this.refresh();
  }

  // ── History suggestion ───────────────────────────────────────────────

  private updateGhost(): void {
    const typed = this.input.value;
    const focused = document.activeElement === this.input;
    this.suggestion = focused && this.caretAtEnd() ? suggest(this.history, typed) : null;
    this.ghostTyped.textContent = this.suggestion ? typed : '';
    this.ghostRest.textContent = this.suggestion ? this.suggestion.slice(typed.length) : '';
    // Too long to fit: the overlay would no longer line up with the input.
    if (this.suggestion && this.ghost.scrollWidth > this.input.clientWidth) {
      this.suggestion = null;
      this.ghostTyped.textContent = '';
      this.ghostRest.textContent = '';
    }
    this.renderHints(modeOf(typed));
  }

  /** `→` / `End` / `Ctrl+E`: the whole suggestion; `Alt+→`: its next segment. */
  private acceptSuggestion(partial: boolean): boolean {
    const s = this.suggestion;
    if (!s) return false;
    this.setQuery(partial ? acceptNextSegment(this.input.value, s) : s);
    return true;
  }

  private remember(query: string): void {
    this.history = pushHistory(this.history, query);
    try {
      localStorage.setItem(this.historyKey, JSON.stringify(this.history));
    } catch {
      // Storage full or unavailable: the history lives for this session only.
    }
  }

  private async refresh(keep: string | null = null): Promise<void> {
    const query = this.input.value;
    this.modeLabel.textContent = modeOf(query);
    this.renderHints(modeOf(query));
    const seq = ++this.seq;
    let res: QueryResult;
    try {
      res = await api.query(query, this.showAll, this.host.currentFile());
    } catch (e) {
      if (seq === this.seq) this.showError(String(e));
      return;
    }
    // Stale (§14): a newer query was sent, or the popup closed.
    if (seq !== this.seq || !this.isOpenState) return;
    const previous = this.sel;
    this.result = res;
    this.rows = res.entries.slice(0, MAX_ROWS).map((entry): Row => ({ kind: 'entry', entry }));
    const create = res.mode === 'recent' ? null : res.create;
    if (create && !create.exists) this.rows.push({ kind: 'create', plan: create });
    const want = this.pendingSelect ?? keep;
    this.pendingSelect = null;
    let i = want ? this.rows.findIndex((r) => r.kind === 'entry' && r.entry.path === want) : -1;
    if (i < 0) i = keep !== null ? Math.min(Math.max(previous, 0), this.rows.length - 1) : 0;
    // No match: the create row is the only row, so it is selected (§6.1).
    this.sel = this.rows.length ? i : -1;
    this.render();
  }

  // ── Rendering ─────────────────────────────────────────────────────────

  private render(): void {
    const r = this.result;
    if (!r) return;
    this.body.dataset.mode = r.mode;
    this.renderParent();
    this.listCol.replaceChildren();
    if (r.mode === 'path' && r.message) this.listCol.append(el('div', 'finder-message', r.message));
    if (!r.entries.length) {
      const text =
        r.mode === 'recent'
          ? 'No recent files'
          : r.mode === 'fuzzy'
            ? this.status && this.status.markdownCount === 0 && !this.showAll
              ? 'No markdown files'
              : 'No matching files'
            : r.message
              ? null
              : r.filter
                ? 'Nothing matches'
                : 'Empty folder';
      if (text) this.listCol.append(el('div', 'finder-message', text));
    }
    this.rows.forEach((row, i) => this.listCol.append(this.renderRow(row, i, r.mode)));
    if (r.entries.length > MAX_ROWS)
      this.listCol.append(el('div', 'finder-message', `First ${MAX_ROWS} entries only`));
    this.updateSelection();
  }

  private renderParent(): void {
    this.parentCol.replaceChildren();
    const r = this.result;
    if (r?.mode !== 'path' || r.parent === null) return;
    let current: HTMLElement | null = null;
    r.parentEntries.forEach((entry, i) => {
      const row = this.entryRow(entry, 'path', false);
      row.dataset.i = String(i);
      if (entry.path === r.dir) {
        row.classList.add('current');
        current = row;
      }
      this.parentCol.append(row);
    });
    if (current) (current as HTMLElement).scrollIntoView({ block: 'nearest' });
  }

  private renderRow(row: Row, i: number, mode: Mode): HTMLElement {
    let div: HTMLElement;
    if (row.kind === 'create') {
      div = el('div', 'finder-row create');
      const p = row.plan;
      div.append(el('span', 'finder-icon', '+'));
      const label = el('span', 'finder-name');
      label.append('Create ', el('strong', '', p.isDir ? `${p.path}/` : p.path));
      div.append(label);
      if (p.error) div.append(el('span', 'finder-dim finder-row-error', p.error));
    } else {
      div = this.entryRow(row.entry, mode, true);
    }
    div.id = `finder-opt-${i}`;
    div.dataset.i = String(i);
    div.setAttribute('role', 'option');
    div.setAttribute('aria-selected', 'false');
    return div;
  }

  private entryRow(entry: Entry, mode: Mode, highlights: boolean): HTMLElement {
    const div = el('div', 'finder-row');
    const hits = new Set(highlights ? entry.matchIndices : []);
    if (mode === 'path') {
      div.append(fileIcon(entry.name, entry.isDir));
      const name = el('span', 'finder-name');
      appendHighlighted(name, indexed(entry.name), hits);
      if (entry.isDir) name.append(el('span', 'finder-dim', '/'));
      div.append(name);
      if (entry.isDir && entry.mdCount !== null) {
        const count = el('span', 'finder-dim finder-count', String(entry.mdCount));
        count.title = `${mdCountText(entry.mdCount)} file${entry.mdCount === 1 ? '' : 's'} in this folder and below`;
        div.append(count);
      }
    } else {
      // File name in bold, its folder dimmed after it (§5.2).
      const chars = Array.from(entry.path);
      const nameStart = chars.length - Array.from(entry.name).length;
      const name = el('span', 'finder-name strong');
      appendHighlighted(
        name,
        chars.slice(nameStart).map((c, k): [string, number] => [c, nameStart + k]),
        hits,
      );
      div.append(fileIcon(entry.name, entry.isDir), name);
      if (nameStart > 0) {
        const dir = el('span', 'finder-dim finder-dir');
        appendHighlighted(dir, middleTruncate(chars.slice(0, nameStart - 1), MAX_DIR_CHARS), hits);
        div.append(dir);
      }
    }
    if (!entry.isDir && !entry.isMarkdown) {
      const ext = el('span', 'finder-ext', '↗');
      ext.title = 'Opens in the default application';
      div.append(ext);
    }
    div.title = entry.path;
    return div;
  }

  private updateSelection(): void {
    for (const row of this.listCol.querySelectorAll('.finder-row.selected')) {
      row.classList.remove('selected');
      row.setAttribute('aria-selected', 'false');
    }
    const current = this.listCol.querySelector<HTMLElement>(`#finder-opt-${this.sel}`);
    if (current) {
      current.classList.add('selected');
      current.setAttribute('aria-selected', 'true');
      current.scrollIntoView({ block: 'nearest' });
      this.input.setAttribute('aria-activedescendant', current.id);
    } else {
      this.input.removeAttribute('aria-activedescendant');
    }
    this.schedulePreview();
  }

  private select(i: number): void {
    this.sel = i;
    this.updateSelection();
  }

  private renderHints(mode: Mode): void {
    const m = this.host.mac;
    const mod = m ? '⌘' : 'Ctrl+';
    const ctrl = m ? '⌃' : 'Ctrl+';
    const parts =
      mode === 'path'
        ? ['↵ open', '⇥ complete', `${ctrl}H up`, `${ctrl}L into`, `${mod}↑↓ ×${JUMP_ROWS}`, `${mod}↵ create`]
        : ['↵ open', '⇥ reveal', `${mod}↑↓ ×${JUMP_ROWS}`, `${mod}↵ create`];
    if (this.suggestion) parts.unshift(`→ accept${m ? '  ⌥→' : '  Alt+→'} segment`);
    parts.push(`${ctrl}. ${this.showAll ? 'md only' : 'all files'}`, 'esc close');
    this.hints.textContent = parts.join('   ');
  }

  private async refreshStatus(): Promise<void> {
    clearTimeout(this.statusTimer);
    try {
      this.status = await api.status();
    } catch {
      return;
    }
    const s = this.status;
    const parts = [
      s.indexing ? 'Indexing…' : `${s.markdownCount.toLocaleString('en')} md · ${s.fileCount.toLocaleString('en')} files`,
      this.showAll ? 'all files' : 'md only',
    ];
    if (s.truncated) parts.push('index truncated');
    this.statusEl.textContent = parts.join('  ·  ');
    // While indexing, Fuzzy searches what is there so far: keep it fresh.
    if (s.indexing && this.isOpenState)
      this.statusTimer = window.setTimeout(() => {
        void this.refreshStatus();
        if (modeOf(this.input.value) === 'fuzzy') void this.refresh(null);
      }, 400);
  }

  // ── Preview (§8) ─────────────────────────────────────────────────────

  private schedulePreview(): void {
    clearTimeout(this.previewTimer);
    const seq = ++this.previewSeq;
    const row = this.rows[this.sel];
    if (!row) {
      this.previewCol.replaceChildren();
      return;
    }
    if (row.kind === 'create') {
      this.renderCreatePreview(row.plan);
      return;
    }
    const entry = row.entry;
    const cached = this.previewCache.get(entry.path);
    if (cached) {
      this.renderPreview(entry, cached);
      return;
    }
    this.previewTimer = window.setTimeout(() => {
      api.preview(entry.path).then(
        (p) => {
          if (seq !== this.previewSeq) return;
          this.previewCache.set(entry.path, p);
          this.renderPreview(entry, p);
        },
        (e: unknown) => {
          if (seq !== this.previewSeq) return;
          this.previewCol.replaceChildren(
            this.previewHead(entry.name, entry.path),
            el('div', 'finder-message', String(e)),
          );
        },
      );
    }, PREVIEW_DEBOUNCE_MS);
  }

  private previewHead(title: string, sub: string): HTMLElement {
    const head = el('div', 'finder-preview-head');
    head.append(el('div', 'finder-preview-title', title));
    if (sub && sub !== title) head.append(el('div', 'finder-dim', sub));
    return head;
  }

  private renderPreview(entry: Entry, p: Preview): void {
    const head = this.previewHead(entry.isDir ? `${entry.name}/` : entry.name, entry.path);
    if (p.kind === 'markdown') {
      const pre = el('pre', 'finder-text', p.text || ' ');
      const parts: HTMLElement[] = [head, pre];
      if (!p.text) parts.push(el('div', 'finder-message', 'Empty file'));
      if (p.truncated) parts.push(el('div', 'finder-dim finder-more', '…'));
      this.previewCol.replaceChildren(...parts);
    } else if (p.kind === 'file') {
      const dl = el('dl', 'finder-meta');
      dl.append(el('dt', '', 'Size'), el('dd', '', formatSize(p.size)));
      dl.append(el('dt', '', 'Modified'), el('dd', '', new Date(p.modified * 1000).toLocaleString()));
      this.previewCol.replaceChildren(
        head,
        dl,
        el('div', 'finder-dim', '↗ Enter opens it in the default application'),
      );
    } else {
      const list = el('div', 'finder-preview-list');
      for (const e of p.entries.slice(0, 200)) {
        const row = el('div', `finder-preview-item${e.isDir ? ' dir' : ''}`);
        row.append(fileIcon(e.name, e.isDir), e.isDir ? `${e.name}/` : e.name);
        list.append(row);
      }
      if (!p.entries.length) list.append(el('div', 'finder-message', 'Empty folder'));
      if (p.mdCount !== null)
        head.append(el('div', 'finder-dim', `${mdCountText(p.mdCount)} file${p.mdCount === 1 ? '' : 's'} (incl. subfolders)`));
      this.previewCol.replaceChildren(head, list);
    }
  }

  private renderCreatePreview(plan: CreatePlan): void {
    const path = plan.isDir ? `${plan.path}/` : plan.path;
    const parts: HTMLElement[] = [
      this.previewHead(plan.isDir ? 'New folder' : 'New file', ''),
      el('pre', 'finder-text', path),
    ];
    if (plan.error) parts.push(el('div', 'finder-error-text', plan.error));
    else
      parts.push(
        el(
          'div',
          'finder-dim',
          plan.isDir
            ? 'Creates the folder (and missing parents), then goes into it.'
            : 'Creates an empty file (and missing folders), then opens it.',
        ),
      );
    this.previewCol.replaceChildren(...parts);
  }

  // ── Actions ──────────────────────────────────────────────────────────

  private selectedEntry(): Entry | null {
    const row = this.rows[this.sel];
    return row?.kind === 'entry' ? row.entry : null;
  }

  private move(delta: number, wrap: boolean): void {
    const n = this.rows.length;
    if (!n) return;
    const next = this.sel + delta;
    this.select(wrap ? (((next % n) + n) % n) : Math.min(Math.max(next, 0), n - 1));
  }

  private async activate(): Promise<void> {
    const row = this.rows[this.sel];
    if (!row) return;
    if (row.kind === 'create') return this.create();
    if (row.entry.isDir) this.setQuery(dirQuery(row.entry.path));
    else await this.openEntry(row.entry);
  }

  private async openEntry(entry: Entry): Promise<void> {
    const query = this.input.value;
    try {
      await this.host.open(entry);
      // Path mode: the file's full path, so the suggestion leads straight back to it.
      if (modeOf(query) === 'path') this.remember(`/${entry.path}`);
      else if (modeOf(query) === 'fuzzy') this.remember(query);
      this.close(true);
    } catch (e) {
      this.showError(String(e));
      // §10: deleted since listed: refresh the list.
      void this.refresh(null);
    }
  }

  /** `Cmd/Ctrl+Enter`, or `Enter` on the create row (§6). */
  private async create(): Promise<void> {
    const query = this.input.value;
    if (!query.trim()) return;
    try {
      const created = await api.create(query);
      if (created.kind === 'dir') {
        this.setQuery(dirQuery(created.path));
        return;
      }
      await this.host.open({ path: created.path, isMarkdown: true });
      this.remember(`/${created.path}`);
      this.close(true);
    } catch (e) {
      this.showError(String(e));
    }
  }

  /** Path mode with the file's folder, the file selected. */
  private reveal(entry: Entry): void {
    this.setQuery(dirQuery(parentOf(entry.path)), entry.path);
  }

  /** `Ctrl+L` / `→`: into the selected folder, or reveal a file (§9). */
  private goIntoOrReveal(): boolean {
    const entry = this.selectedEntry();
    if (!entry) return false;
    if (entry.isDir) this.setQuery(dirQuery(entry.path));
    else if (this.result?.mode !== 'path') this.reveal(entry);
    else return false;
    return true;
  }

  /** `Ctrl+H` / `←`: up one folder, the folder we left selected. */
  private goUp(): void {
    const r = this.result;
    if (r?.mode !== 'path' || modeOf(this.input.value) !== 'path') return;
    if (r.dir === null) {
      this.setQuery(deletePreviousSegment(this.input.value));
    } else if (r.dir === '') {
      if (r.filter) this.setQuery('/');
    } else {
      this.setQuery(dirQuery(parentOf(r.dir)), r.dir);
    }
  }

  private complete(): void {
    const r = this.result;
    if (!r) return;
    if (r.mode !== 'path') {
      const entry = this.selectedEntry();
      if (entry) this.reveal(entry);
      return;
    }
    const entries = r.entries;
    const c = completePath(this.input.value, r.filter, entries, this.selectedEntry());
    if (c) this.setQuery(c.query, c.select ?? null);
  }

  private toggleShowAll(): void {
    this.showAll = !this.showAll;
    this.previewCache.clear();
    void this.refreshStatus();
    const entry = this.selectedEntry();
    void this.refresh(entry?.path ?? null);
  }

  private caretAtEnd(): boolean {
    const n = this.input.value.length;
    return this.input.selectionStart === n && this.input.selectionEnd === n;
  }

  /** §9. Every shortcut handled here calls `preventDefault()`, so macOS
   *  WebKit's `Ctrl+` text bindings (`Ctrl+H` = backspace…) never fire. */
  private onKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    const mac = this.host.mac;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const ctrl = e.ctrlKey && !e.metaKey && !e.altKey;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    // Cmd+↑/↓ on macOS, Ctrl+↑/↓ elsewhere: jump a few rows.
    const jump = (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey;
    let handled = true;
    if (k === 'Escape') this.close(false);
    else if ((k === 'ArrowDown' && plain) || (ctrl && (k === 'j' || k === 'n'))) this.move(1, true);
    else if ((k === 'ArrowUp' && plain) || (ctrl && (k === 'k' || k === 'p'))) this.move(-1, true);
    else if (jump && (k === 'ArrowDown' || k === 'ArrowUp'))
      this.move(k === 'ArrowDown' ? JUMP_ROWS : -JUMP_ROWS, false);
    else if (k === 'PageDown' || k === 'PageUp') {
      const page = Math.max(1, Math.floor(this.listCol.clientHeight / ROW_HEIGHT) - 1);
      this.move(k === 'PageDown' ? page : -page, false);
    } else if (k === 'Enter' && (e.metaKey || e.ctrlKey)) void this.create();
    else if (k === 'Enter') void this.activate();
    else if (k === 'Tab') this.complete();
    else if (ctrl && k === 'l') this.goIntoOrReveal();
    else if (k === 'ArrowRight' && plain && this.suggestion) this.acceptSuggestion(false);
    else if ((k === 'End' && plain) || (ctrl && k === 'e')) handled = this.acceptSuggestion(false);
    else if (k === 'ArrowRight' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)
      handled = this.acceptSuggestion(true);
    else if (k === 'ArrowRight' && plain && this.caretAtEnd()) handled = this.goIntoOrReveal();
    else if (ctrl && k === 'h') this.goUp();
    else if (k === 'ArrowLeft' && plain && this.caretAtEnd() && modeOf(this.input.value) === 'path')
      this.goUp();
    else if (ctrl && k === 'w') this.setQuery(deletePreviousSegment(this.input.value));
    else if (ctrl && k === 'u') this.setQuery('');
    else if (e.ctrlKey && (k === '.' || e.code === 'Period')) this.toggleShowAll();
    else if (mac && e.metaKey && !e.shiftKey && k === 'p') this.input.select();
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  private rowIndex(e: MouseEvent): number | null {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.finder-row');
    return row?.dataset.i === undefined ? null : Number(row.dataset.i);
  }

  private showError(message: string): void {
    this.errorLine.textContent = message;
    this.errorLine.hidden = false;
  }

  private clearError(): void {
    this.errorLine.hidden = true;
    this.errorLine.textContent = '';
  }
}
