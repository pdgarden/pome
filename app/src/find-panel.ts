/**
 * Editor find / replace (EDITOR_SPEC §5.5): an inline panel at the top right
 * of the editor, with pome's own matching (`find-engine.ts`: match case,
 * whole word, regex, preserve case, in selection), live highlight, counter,
 * marks along the scrollbar, `Alt+Enter` to multi-cursor, replace one / all
 * (one undo step), and the search history shared with the preview's find.
 * Loaded on the first `Mod+F` / `F3` (lazy chunk); its editor extension is
 * added to the view then (`appendConfig`).
 */
import {
  CharCategory,
  EditorSelection,
  type EditorState,
  type Extension,
  Prec,
  type Range,
  StateEffect,
  StateField,
  type TransactionSpec,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import {
  compile,
  type Compiled,
  counterText,
  EMPTY_QUERY,
  execAt,
  type FindQuery,
  findMatches,
  type Match,
  matchIndex,
  MAX_MATCHES,
  replacementFor,
  stepIndex,
} from './find-engine';
import { type FindHistoryStore, HistoryCursor } from './find-history';
import { noStop, recordStop } from './nav-history';

export interface FindHost {
  /** The editor's pane: the panel and the scrollbar marks are placed in it. */
  parent: HTMLElement;
  history: FindHistoryStore;
  /** A short status hint ("wrapped", "3 replaced"). */
  hint: (text: string) => void;
  /** Gives the keyboard focus back to the editor. */
  focusEditor: () => void;
  /** The panel got the focus: the editor pane is the focused one. */
  onFocus: () => void;
  /** A perf line (counts and times, never the query, §13.6). */
  perfLog: (line: string) => void;
}

// --- State --------------------------------------------------------------------

export interface FindValue {
  open: boolean;
  query: FindQuery;
  compiled: Compiled;
  matches: readonly Match[];
  capped: boolean;
  /** "In selection": the ranges searched, mapped through edits; `null` = whole document. */
  scope: readonly Match[] | null;
  /** Matches mapped through edits since the last search (a new one is scheduled). */
  stale: boolean;
}

const INITIAL: FindValue = {
  open: false,
  query: EMPTY_QUERY,
  compiled: null,
  matches: [],
  capped: false,
  scope: null,
  stale: false,
};

export interface FindUpdate {
  query?: FindQuery;
  open?: boolean;
  scope?: readonly Match[] | null;
}

export const setFind = StateEffect.define<FindUpdate>();
/** Searches again (after edits, before a step). */
export const refreshFind = StateEffect.define<null>();

/** The matches of `v.query` in `state` (within its scope). */
export function searchState(state: EditorState, v: FindValue): FindValue {
  const compiled = compile(v.query);
  if (!compiled || 'error' in compiled)
    return { ...v, compiled, matches: [], capped: false, stale: false };
  const word = state.charCategorizer(0);
  const { matches, capped } = findMatches(
    state.doc.toString(),
    compiled.re,
    { wholeWord: v.query.wholeWord, isWord: (c) => word(c) === CharCategory.Word },
    v.scope,
    MAX_MATCHES,
  );
  return { ...v, compiled, matches, capped, stale: false };
}

export const findField = StateField.define<FindValue>({
  create: () => INITIAL,
  update(value, tr) {
    let v = value;
    if (tr.docChanged) {
      const ch = tr.changes;
      const matches: Match[] = [];
      for (const m of v.matches) {
        const from = ch.mapPos(m.from, 1);
        const to = ch.mapPos(m.to, -1);
        if (to > from || (m.from === m.to && to === from)) matches.push({ from, to });
      }
      const scope = v.scope?.map((r) => ({ from: ch.mapPos(r.from, -1), to: ch.mapPos(r.to, 1) }));
      v = { ...v, matches, scope: scope ?? null, stale: v.query.search !== '' };
    }
    let again = false;
    for (const e of tr.effects) {
      if (e.is(setFind)) {
        v = { ...v, ...e.value };
        again = true;
      } else if (e.is(refreshFind)) again = true;
    }
    if (!again) return v;
    return searchState(tr.state, v);
  },
});

export function findValue(state: EditorState): FindValue {
  return state.field(findField, false) ?? INITIAL;
}

/** The index of the match under the main selection, or -1. */
export function currentIndex(state: EditorState, v = findValue(state)): number {
  const { from, to } = state.selection.main;
  return matchIndex(v.matches, from, to);
}

/** "In selection" ranges for the selection: its non-empty ranges, else the cursors' lines. */
export function scopeOf(state: EditorState): Match[] {
  const ranges = state.selection.ranges.filter((r) => !r.empty);
  const src = ranges.length
    ? ranges.map((r) => ({ from: r.from, to: r.to }))
    : state.selection.ranges.map((r) => {
        const l = state.doc.lineAt(r.head);
        return { from: l.from, to: l.to };
      });
  return src.sort((a, b) => a.from - b.from);
}

/** All matches as selections (`Alt+Enter`); the main one at / after the cursor. */
export function selectAllMatchesSpec(state: EditorState): TransactionSpec | null {
  const { matches } = findValue(state);
  if (!matches.length) return null;
  const { from, to } = state.selection.main;
  const cur = matchIndex(matches, from, to);
  const main = cur >= 0 ? cur : stepIndex(matches, from, from, 1).index;
  return {
    selection: EditorSelection.create(
      matches.map((m) => EditorSelection.range(m.from, m.to)),
      Math.max(0, main),
    ),
    annotations: noStop.of(true),
    userEvent: 'select.search',
  };
}

/** Replace all matches: one transaction, so one undo step. `null` without matches. */
export function replaceAllSpec(state: EditorState): (TransactionSpec & { count: number }) | null {
  const v = searchState(state, findValue(state));
  if (!v.compiled || 'error' in v.compiled || !v.matches.length) return null;
  const text = state.doc.toString();
  const re = v.compiled.re;
  const changes = v.matches.map((m) => ({
    from: m.from,
    to: m.to,
    insert: replacementFor(
      v.query,
      text.slice(m.from, m.to),
      v.query.regex ? execAt(text, re, m.from) : null,
    ),
  }));
  return {
    changes,
    effects: refreshFind.of(null),
    userEvent: 'input.replace.all',
    count: changes.length,
  };
}

/** Replace the match under the main selection; `null` when the selection isn't one. */
export function replaceOneSpec(state: EditorState): TransactionSpec | null {
  const v = findValue(state);
  const i = currentIndex(state, v);
  const m = v.matches[i];
  if (!m || !v.compiled || 'error' in v.compiled) return null;
  const text = state.doc.toString();
  const insert = replacementFor(
    v.query,
    text.slice(m.from, m.to),
    v.query.regex ? execAt(text, v.compiled.re, m.from) : null,
  );
  return {
    changes: { from: m.from, to: m.to, insert },
    selection: EditorSelection.cursor(m.from + insert.length),
    effects: refreshFind.of(null),
    userEvent: 'input.replace',
  };
}

// --- Highlighting -------------------------------------------------------------

const matchMark = Decoration.mark({ class: 'cm-searchMatch' });
const currentMark = Decoration.mark({ class: 'cm-searchMatch cm-searchMatch-selected' });
const scopeMark = Decoration.mark({ class: 'cm-findScope' });
/** Marks drawn per visible range at most (a regex like `.` on a long line). */
const MAX_VISIBLE_MARKS = 2000;

function firstEndingAfter(matches: readonly Match[], pos: number): number {
  let lo = 0;
  let hi = matches.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((matches[mid] as Match).to < pos) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function decorations(view: EditorView): DecorationSet {
  const v = findValue(view.state);
  if (!v.open) return Decoration.none;
  const out: Range<Decoration>[] = [];
  const { from: sf, to: st } = view.state.selection.main;
  for (const { from, to } of view.visibleRanges) {
    for (const s of v.scope ?? [])
      if (s.to > from && s.from < to && s.to > s.from)
        out.push(scopeMark.range(Math.max(s.from, from), Math.min(s.to, to)));
    let n = 0;
    for (let i = firstEndingAfter(v.matches, from); i < v.matches.length; i++) {
      const m = v.matches[i] as Match;
      if (m.from > to || ++n > MAX_VISIBLE_MARKS) break;
      if (m.from === m.to) continue;
      out.push((m.from === sf && m.to === st ? currentMark : matchMark).range(m.from, m.to));
    }
  }
  return Decoration.set(out, true);
}

const highlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorations(view);
    }
    update(u: ViewUpdate): void {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.selectionSet ||
        findValue(u.startState) !== findValue(u.state)
      )
        this.decorations = decorations(u.view);
    }
  },
  { decorations: (p) => p.decorations },
);

const theme = EditorView.baseTheme({
  '.cm-searchMatch': {
    backgroundColor: 'var(--find-match)',
    outline: '1px solid var(--find-match-border)',
  },
  '.cm-searchMatch-selected': { backgroundColor: 'var(--find-current)' },
  '.cm-findScope': { backgroundColor: 'var(--find-scope)' },
});

// --- Panel ----------------------------------------------------------------------

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = mac ? '⌘' : 'Ctrl+';
const ALT = mac ? '⌥' : 'Alt+';

type ToggleKey = 'caseSensitive' | 'wholeWord' | 'regex' | 'preserveCase';

/** Delay before searching again after an edit (matches are mapped meanwhile). */
const REFRESH_MS = 150;

class Panel {
  readonly dom: HTMLElement;
  private readonly find: HTMLInputElement;
  private readonly replace: HTMLInputElement;
  private readonly counter: HTMLElement;
  private readonly replaceRow: HTMLElement;
  private readonly expand: HTMLButtonElement;
  private readonly toggles = new Map<ToggleKey, HTMLButtonElement>();
  private readonly inSelection: HTMLButtonElement;
  private readonly replaceButtons: HTMLButtonElement[] = [];
  private readonly marks: HTMLCanvasElement;
  private history: HistoryCursor | null = null;
  /** Where live search looks from (the selection when the query was started). */
  searchStart = 0;
  /** The panel already jumped once since it opened (that jump left a history stop). */
  jumped = false;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private marksFrame = 0;

  constructor(
    private readonly view: EditorView,
    private readonly host: FindHost,
  ) {
    const el = <K extends keyof HTMLElementTagNameMap>(
      tag: K,
      props: Partial<HTMLElementTagNameMap[K]> = {},
    ): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), props);
    const button = (text: string, title: string, run: () => void): HTMLButtonElement => {
      const b = el('button', { type: 'button', textContent: text, title });
      b.setAttribute('aria-label', title);
      // Clicks keep the focus in the field.
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', run);
      return b;
    };
    const toggle = (
      key: ToggleKey,
      text: string,
      title: string,
      letter: string,
    ): HTMLButtonElement => {
      const b = button(text, `${title} (${mac ? `${MOD}${ALT}` : ALT}${letter})`, () =>
        this.setToggle(key, !this.query()[key]),
      );
      b.className = 'toggle';
      b.setAttribute('aria-pressed', 'false');
      this.toggles.set(key, b);
      return b;
    };

    this.find = el('input', { type: 'text', placeholder: 'Find', spellcheck: false });
    this.find.setAttribute('aria-label', 'Find');
    this.replace = el('input', { type: 'text', placeholder: 'Replace', spellcheck: false });
    this.replace.setAttribute('aria-label', 'Replace');
    this.counter = el('span', { className: 'counter' });
    this.counter.setAttribute('aria-live', 'polite');
    this.expand = button('›', 'Toggle Replace', () =>
      this.showReplace(this.replaceRow.hidden !== false),
    );
    this.expand.className = 'expand';
    this.inSelection = button('⌸', `Find in Selection (${mac ? `${MOD}${ALT}` : ALT}L)`, () =>
      this.toggleInSelection(),
    );
    this.inSelection.className = 'toggle';
    this.inSelection.setAttribute('aria-pressed', 'false');

    const findField = el('div', { className: 'field' });
    findField.append(
      this.find,
      toggle('caseSensitive', 'Aa', 'Match Case', 'C'),
      toggle('wholeWord', 'ab', 'Match Whole Word', 'W'),
      toggle('regex', '.*', 'Use Regular Expression', 'R'),
    );
    const findRow = el('div', { className: 'row' });
    findRow.append(
      findField,
      this.counter,
      button('↑', 'Previous Match (Shift+Enter)', () => this.step(-1)),
      button('↓', 'Next Match (Enter)', () => this.step(1)),
      this.inSelection,
      button('×', 'Close (Esc)', () => this.close(true)),
    );
    const replaceField = el('div', { className: 'field' });
    replaceField.append(this.replace, toggle('preserveCase', 'AB', 'Preserve Case', 'P'));
    this.replaceRow = el('div', { className: 'row', hidden: true });
    const one = button('Replace', 'Replace (Enter)', () => this.replaceOne());
    const all = button('All', `Replace All (${MOD}Enter)`, () => this.replaceAll());
    this.replaceButtons.push(one, all);
    this.replaceRow.append(replaceField, one, all);
    const rows = el('div', { className: 'rows' });
    rows.append(findRow, this.replaceRow);
    this.dom = el('div', { className: 'find-panel', hidden: true });
    this.dom.setAttribute('role', 'search');
    this.dom.append(this.expand, rows);
    this.marks = el('canvas', { className: 'find-marks', hidden: true });
    this.marks.setAttribute('aria-hidden', 'true');
    host.parent.append(this.dom, this.marks);
    this.dom.addEventListener('focusin', () => host.onFocus());

    this.find.addEventListener('input', () => {
      this.history = null;
      this.setQuery({ search: this.find.value }, true);
    });
    this.replace.addEventListener('input', () => this.setQuery({ replace: this.replace.value }));
    this.find.addEventListener('keydown', (e) => this.findKey(e));
    this.replace.addEventListener('keydown', (e) => this.replaceKey(e));
  }

  get isOpen(): boolean {
    return findValue(this.view.state).open;
  }

  query(): FindQuery {
    return findValue(this.view.state).query;
  }

  /** Opens (or refocuses) the panel; `seed` = the selection / word under the cursor. */
  open(seed: string | null, withReplace: boolean): void {
    const state = this.view.state;
    const wasOpen = this.isOpen;
    const q = this.query();
    let search = q.search;
    if (seed) search = q.regex ? seed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : seed;
    if (!wasOpen) this.jumped = false;
    this.searchStart = state.selection.main.from;
    this.history = null;
    this.view.dispatch({ effects: setFind.of({ open: true, query: { ...q, search } }) });
    this.find.value = search;
    this.dom.hidden = false;
    this.marks.hidden = false;
    if (withReplace) this.showReplace(true);
    this.update();
    if (seed) this.selectFrom(this.searchStart, false);
    const target = withReplace && search ? this.replace : this.find;
    target.focus();
    target.select();
  }

  /** Shown with `query` without taking the focus (a tab switch, step 22). */
  carry(query: FindQuery): void {
    this.view.dispatch({ effects: setFind.of({ open: true, query }) });
    this.find.value = query.search;
    this.dom.hidden = false;
    this.marks.hidden = false;
    this.update();
  }

  close(focusEditor: boolean): void {
    if (!this.isOpen) return;
    this.remember();
    clearTimeout(this.refreshTimer);
    this.view.dispatch({ effects: setFind.of({ open: false, scope: null }) });
    this.dom.hidden = true;
    this.marks.hidden = true;
    if (focusEditor) this.host.focusEditor();
  }

  private showReplace(on: boolean): void {
    this.replaceRow.hidden = !on;
    this.expand.textContent = on ? '⌄' : '›';
    this.expand.setAttribute('aria-expanded', String(on));
    this.replace.value = this.query().replace;
  }

  private setQuery(change: Partial<FindQuery>, live = false): void {
    const query = { ...this.query(), ...change };
    this.view.dispatch({ effects: setFind.of({ query }) });
    // Live search: the first match from where the search started (§5.5).
    if (live || 'caseSensitive' in change || 'wholeWord' in change || 'regex' in change) {
      if (currentIndex(this.view.state) < 0) this.selectFrom(this.searchStart, false);
    }
  }

  private setToggle(key: ToggleKey, on: boolean): void {
    this.setQuery({ [key]: on });
  }

  private toggleInSelection(): void {
    const v = findValue(this.view.state);
    this.view.dispatch({
      effects: setFind.of({ scope: v.scope ? null : scopeOf(this.view.state) }),
    });
    if (currentIndex(this.view.state) < 0) this.selectFrom(this.searchStart, false);
  }

  /** Selects the first match at / after `pos` (wrapping); a hint when it wrapped. */
  private selectFrom(pos: number, hint: boolean): void {
    const { matches } = findValue(this.view.state);
    const { index, wrapped } = stepIndex(matches, pos, pos, 1);
    const m = matches[index];
    if (m) this.select(m);
    if (m && wrapped && hint) this.host.hint('Search wrapped');
  }

  select(m: Match): void {
    const state = this.view.state;
    const effects: StateEffect<unknown>[] = [
      EditorView.scrollIntoView(EditorSelection.range(m.from, m.to), {
        y: 'nearest',
        yMargin: Math.round(this.view.scrollDOM.clientHeight / 3),
      }),
    ];
    // The panel's first jump leaves a history stop; the next ones don't (§5.6).
    if (!this.jumped) effects.push(recordStop.of(state.selection.main.head));
    this.jumped = true;
    this.view.dispatch({
      selection: EditorSelection.range(m.from, m.to),
      effects,
      annotations: noStop.of(true),
      userEvent: 'select.search',
    });
  }

  /** Next (`1`) / previous (`-1`) match, wrapping (`F3`, `Enter`). */
  step(dir: 1 | -1): void {
    this.refreshNow();
    const { matches } = findValue(this.view.state);
    const { from, to } = this.view.state.selection.main;
    const { index, wrapped } = stepIndex(matches, from, to, dir);
    const m = matches[index];
    this.remember();
    if (!m) return;
    this.select(m);
    this.searchStart = m.from;
    if (wrapped) this.host.hint('Search wrapped');
  }

  /** `Alt+Enter`: every match becomes a selection; the editor takes the focus. */
  selectAll(): void {
    this.refreshNow();
    const spec = selectAllMatchesSpec(this.view.state);
    this.remember();
    if (!spec) return;
    this.view.dispatch(spec);
    this.host.focusEditor();
  }

  private replaceOne(): void {
    if (this.view.state.readOnly) return;
    this.refreshNow();
    this.remember();
    const spec = replaceOneSpec(this.view.state);
    if (spec) {
      this.view.dispatch(spec);
      this.selectFrom(this.view.state.selection.main.head, true);
    } else this.step(1);
  }

  private replaceAll(): void {
    if (this.view.state.readOnly) return;
    this.remember();
    const spec = replaceAllSpec(this.view.state);
    if (!spec) return;
    const { count, ...tr } = spec;
    this.view.dispatch(tr);
    this.host.hint(`${count} replaced`);
  }

  /** Searches again now if edits made the matches stale. */
  private refreshNow(): void {
    const v = findValue(this.view.state);
    if (v.stale || !v.open) this.view.dispatch({ effects: refreshFind.of(null) });
  }

  private remember(): void {
    const q = this.query().search;
    if (q) this.host.history.add(q);
  }

  private findKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    const mod = mac ? e.metaKey : e.ctrlKey;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.altKey) this.selectAll();
      else this.step(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.close(true);
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !mod && !e.altKey) {
      e.preventDefault();
      this.history ??= new HistoryCursor(this.host.history.list(), this.find.value);
      const q = e.key === 'ArrowUp' ? this.history.up() : this.history.down();
      if (q === null) return;
      this.find.value = q;
      this.setQuery({ search: q }, true);
      this.find.select();
    } else this.optionKey(e);
  }

  private replaceKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    const mod = mac ? e.metaKey : e.ctrlKey;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (mod) this.replaceAll();
      else this.replaceOne();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.close(true);
    } else this.optionKey(e);
  }

  /** Toggle keys: `Alt+C/W/R/P/L`, `⌘⌥C…` on macOS (VS Code). */
  private optionKey(e: KeyboardEvent): void {
    const mod = mac ? e.metaKey : e.ctrlKey;
    if (!e.altKey || e.shiftKey || (mac ? !mod : mod)) return;
    const key = /^Key([CWRPL])$/.exec(e.code)?.[1];
    if (!key) return;
    e.preventDefault();
    if (key === 'L') this.toggleInSelection();
    else {
      const k = ({ C: 'caseSensitive', W: 'wholeWord', R: 'regex', P: 'preserveCase' } as const)[
        key as 'C' | 'W' | 'R' | 'P'
      ];
      this.setToggle(k, !this.query()[k]);
    }
  }

  /** Counter, toggle states, replace availability, marks (every editor update). */
  update(u?: ViewUpdate): void {
    const state = this.view.state;
    const v = findValue(state);
    if (u?.docChanged && v.open && v.stale) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = setTimeout(() => {
        if (findValue(this.view.state).stale) this.view.dispatch({ effects: refreshFind.of(null) });
      }, REFRESH_MS);
    }
    if (!v.open) return;
    for (const [key, b] of this.toggles) b.setAttribute('aria-pressed', String(v.query[key]));
    this.inSelection.setAttribute('aria-pressed', String(v.scope !== null));
    const text = counterText(v.compiled, v.matches.length, v.capped, currentIndex(state, v));
    this.counter.textContent = text;
    this.counter.title = v.compiled && 'error' in v.compiled ? v.compiled.error : '';
    this.dom.classList.toggle('no-results', text === 'No results' || text === 'Invalid regex');
    const ro = state.readOnly;
    for (const b of this.replaceButtons) b.disabled = ro;
    this.replace.disabled = ro;
    if (
      !u ||
      u.docChanged ||
      u.selectionSet ||
      u.geometryChanged ||
      u.heightChanged ||
      findValue(u.startState) !== v
    )
      this.scheduleMarks();
  }

  private scheduleMarks(): void {
    if (this.marksFrame) return;
    this.marksFrame = requestAnimationFrame(() => {
      this.marksFrame = 0;
      this.drawMarks();
    });
  }

  /** Match marks along the scrollbar: one pixel row per line height bucket, the current one in accent. */
  private drawMarks(): void {
    const v = findValue(this.view.state);
    const c = this.marks;
    if (!v.open) return;
    const s = this.view.scrollDOM;
    const parent = this.host.parent.getBoundingClientRect();
    const r = s.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = 6;
    const h = s.clientHeight;
    c.style.top = `${r.top - parent.top}px`;
    c.style.height = `${h}px`;
    c.style.width = `${w}px`;
    c.width = w * dpr;
    c.height = Math.max(1, Math.round(h * dpr));
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    const total = Math.max(1, this.view.contentHeight);
    const css = getComputedStyle(this.host.parent);
    const color = css.getPropertyValue('--find-mark').trim() || '#d4a72c';
    const accent = css.getPropertyValue('--accent').trim() || '#0969da';
    const markH = Math.max(2, Math.round(2 * dpr));
    const y = (pos: number): number =>
      Math.min(c.height - markH, Math.round((this.view.lineBlockAt(pos).top / total) * c.height));
    ctx.fillStyle = color;
    let last = -1;
    for (const m of v.matches) {
      const at = y(m.from);
      if (at === last) continue;
      last = at;
      ctx.fillRect(0, at, c.width, markH);
    }
    const cur = v.matches[currentIndex(this.view.state, v)];
    if (cur) {
      ctx.fillStyle = accent;
      ctx.fillRect(0, y(cur.from), c.width, markH);
    }
  }

  destroy(): void {
    clearTimeout(this.refreshTimer);
    cancelAnimationFrame(this.marksFrame);
    this.dom.remove();
    this.marks.remove();
  }
}

// --- Wiring ---------------------------------------------------------------------

const panels = new WeakMap<EditorView, Panel>();

function extension(host: FindHost): Extension {
  return [
    findField,
    highlighter,
    theme,
    ViewPlugin.define((view) => {
      const panel = new Panel(view, host);
      panels.set(view, panel);
      return {
        update: (u: ViewUpdate) => panel.update(u),
        destroy: () => {
          panel.destroy();
          // Gone with its state (a tab switch, step 22): created again on demand.
          if (panels.get(view) === panel) panels.delete(view);
        },
      };
    }),
    // `Esc` in the editor closes the panel first (VS Code), then collapses cursors.
    Prec.high(
      keymap.of([
        {
          key: 'Escape',
          run: (view) => {
            const p = panels.get(view);
            if (!p?.isOpen) return false;
            p.close(false);
            return true;
          },
        },
      ]),
    ),
  ];
}

function panelFor(view: EditorView, host: FindHost): Panel {
  let p = panels.get(view);
  if (!p) {
    view.dispatch({ effects: StateEffect.appendConfig.of(extension(host)) });
    p = panels.get(view);
    if (!p) throw new Error('find panel not created');
  }
  return p;
}

/** The text to seed the query with: a one-line selection, else the word under the cursor. */
export function seedText(state: EditorState): string | null {
  const sel = state.selection.main;
  if (!sel.empty) {
    const text = state.sliceDoc(sel.from, sel.to);
    return text.includes('\n') ? null : text;
  }
  const word = state.wordAt(sel.head);
  return word ? state.sliceDoc(word.from, word.to) : null;
}

/**
 * `Mod+F` / replace: opens the panel, seeded from the editor (not when the
 * key comes from the panel's own fields, which just get selected).
 */
export function openFind(view: EditorView, host: FindHost, withReplace: boolean): void {
  const p = panelFor(view, host);
  const fromPanel = p.dom.contains(document.activeElement);
  p.open(fromPanel ? null : seedText(view.state), withReplace);
}

/**
 * `F3` / `Shift+F3`, `Cmd+G` / `Cmd+Shift+G`: next / previous match of the
 * last query, the panel open or not; without a query, the panel opens seeded.
 */
export function findStep(view: EditorView, host: FindHost, dir: 1 | -1): void {
  const p = panelFor(view, host);
  if (!p.query().search) {
    const seed = seedText(view.state);
    if (!seed) {
      p.open(null, false);
      return;
    }
    view.dispatch({ effects: setFind.of({ query: { ...p.query(), search: seed } }) });
  }
  p.step(dir);
}

/**
 * A tab switch (the panel belongs to the window, step 22): open in the
 * incoming tab, with the query, if it was open in the outgoing one (`from`);
 * else closed there too.
 */
export function carryFind(view: EditorView, host: FindHost, from: EditorState): void {
  const was = findValue(from);
  if (was.open) panelFor(view, host).carry(was.query);
  else if (findValue(view.state).open)
    view.dispatch({ effects: setFind.of({ open: false, scope: null }) });
}

export function closeFind(view: EditorView): void {
  panels.get(view)?.close(true);
}
