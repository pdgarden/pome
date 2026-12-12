/**
 * Status bar (EDITOR_SPEC §10), 24 px: window bar (§4.1), selection info, chord hint, cursor position, dirty /
 * read-only indicator, indentation, encoding, line endings, view switcher (the current view's name: a click opens
 * the views menu, Rich gate G1), theme toggle. Items run commands;
 * more items come with their features. Buttons never take focus, so the
 * focused pane (and the `when` contexts) stay as they are.
 */
import type { View } from './layout';
import type { ThemeMode } from './theme';
import { visibleRange, windowNames, type WindowItem } from './window-bar';

export interface StatusState {
  /** Chord hint or message; `null` = none. */
  hint: string | null;
  line: number;
  col: number;
  selections: number;
  dirty: boolean;
  readOnly: boolean;
  /** `UTF-8`, `UTF-8 with BOM`, `Windows 1252`… (`encodingLabel`). */
  encoding: string;
  eol: 'LF' | 'CRLF';
  view: View;
  theme: ThemeMode;
  /** `sync.scroll` (§9), shown in Split only. */
  syncScroll: boolean;
  /** `Spaces: 2` / `Tab Size: 4` (§5.4). */
  indentation: string;
  /** `12 chars, 3 lines` (`selectionText`); `null` = no selection, or Preview view. */
  selection: string | null;
  /** Root folder of the window (§4.1), absolute; `''` = none. */
  root: string;
  /** Windows of the process in opening order (window bar, §4.1). */
  windows: WindowItem[];
  /** This window's label. */
  window: string;
}

export interface StatusBarOptions {
  run: (command: string) => void;
  /** Shortcut shown in a tooltip, if any. */
  keyFor: (command: string) => string | undefined;
  /** The view switcher was clicked: the menu of the views (§6). */
  viewMenu: () => void;
  /** Another window's item was clicked. */
  focusWindow: (label: string) => void;
}

/** Names of the views (switcher, its menu). */
export const VIEW_LABELS: Record<View, string> = {
  editor: 'Editor',
  rich: 'Rich',
  split: 'Split',
  preview: 'Preview',
};

const TITLES: Record<string, string> = {
  'theme.cycle': 'Cycle theme: auto → light → dark',
  'file.reopenWithEncoding': 'Reopen with encoding',
  'editor.changeIndentation': 'Indentation: spaces or tabs, size, convert',
  'file.toggleEol': 'Line endings: LF ↔ CRLF (applied on save)',
  'view.toggleScrollSync': 'Scroll the editor and the preview together',
  'window.switch': 'Switch window',
};

/** Smallest width of a window bar item, in characters (§10). */
const MIN_ITEM_CH = 8;

const THEME_LABEL: Record<ThemeMode, string> = { auto: 'Auto', light: 'Light', dark: 'Dark' };

/** `Ln 12, Col 4`, or `3 selections`. */
export function positionText(s: Pick<StatusState, 'line' | 'col' | 'selections'>): string {
  return s.selections > 1 ? `${s.selections} selections` : `Ln ${s.line}, Col ${s.col}`;
}

export class StatusBar {
  private readonly windowBar: HTMLElement;
  private readonly selection: HTMLElement;
  private windowState: Pick<StatusState, 'root' | 'windows' | 'window'> = {
    root: '',
    windows: [],
    window: '',
  };
  private windowsShown = '';
  private readonly hint: HTMLElement;
  private readonly position: HTMLElement;
  private readonly fileState: HTMLElement;
  private readonly indentation: HTMLButtonElement;
  private readonly encoding: HTMLButtonElement;
  private readonly eol: HTMLButtonElement;
  private readonly viewSwitch: HTMLButtonElement;
  private readonly theme: HTMLButtonElement;
  private readonly sync: HTMLButtonElement;
  private shown = '';

  constructor(
    private readonly bar: HTMLElement,
    private readonly o: StatusBarOptions,
  ) {
    this.windowBar = this.span('window-bar');
    this.selection = this.span('item selection');
    this.hint = this.span('item hint');
    bar.append(Object.assign(document.createElement('span'), { className: 'spacer' }));
    this.position = this.span('item position');
    this.fileState = this.span('item file-state');
    this.indentation = this.button('', 'editor.changeIndentation');
    this.encoding = this.button('', 'file.reopenWithEncoding');
    this.eol = this.button('', 'file.toggleEol');
    bar.append(this.indentation, this.encoding, this.eol);
    // Compact switcher (§6): the view's name, a click lists the views.
    const vs = document.createElement('button');
    vs.type = 'button';
    vs.tabIndex = -1;
    vs.className = 'view-switch';
    vs.title = 'View: choose Editor, Rich, Split or Preview';
    vs.setAttribute('aria-haspopup', 'menu');
    vs.addEventListener('click', () => o.viewMenu());
    this.viewSwitch = vs;
    bar.append(vs);
    this.sync = this.button('', 'view.toggleScrollSync');
    bar.append(this.sync);
    this.theme = this.button('', 'theme.cycle');
    bar.append(this.theme);
    // Keep focus in the pane: clicks act without moving it.
    bar.addEventListener('mousedown', (e) => e.preventDefault());
    // How many window items fit depends on the bar's width.
    if (typeof ResizeObserver !== 'undefined')
      new ResizeObserver(() => this.renderWindows()).observe(bar);
  }

  update(s: StatusState): void {
    const key = JSON.stringify(s);
    if (key === this.shown) return;
    this.shown = key;
    this.windowState = { root: s.root, windows: s.windows, window: s.window };
    this.renderWindows();
    this.selection.textContent = s.selection ?? '';
    this.selection.hidden = !s.selection;
    this.hint.textContent = s.hint ?? '';
    this.position.textContent = positionText(s);
    this.fileState.textContent = s.readOnly ? '🔒 Read-only' : s.dirty ? '● Modified' : '';
    this.fileState.hidden = !s.readOnly && !s.dirty;
    this.indentation.textContent = s.indentation;
    this.indentation.hidden = s.view === 'preview';
    this.encoding.textContent = s.encoding;
    this.eol.textContent = s.eol;
    this.viewSwitch.textContent = VIEW_LABELS[s.view];
    this.viewSwitch.setAttribute('aria-label', `View: ${VIEW_LABELS[s.view]}`);
    this.sync.textContent = `Sync: ${s.syncScroll ? 'On' : 'Off'}`;
    this.sync.setAttribute('aria-pressed', String(s.syncScroll));
    this.sync.hidden = s.view !== 'split';
    this.theme.textContent = `Theme: ${THEME_LABEL[s.theme]}`;
  }

  /**
   * The window bar (§4.1, §10): every window by name, the current one marked;
   * with too many to fit, a run around the current one and `‹ n` / `n ›`
   * counts of the hidden ones (a click: Switch Window…).
   */
  private renderWindows(): void {
    const { root, window: current } = this.windowState;
    // This window first registers after its page starts: never an empty bar.
    let items = this.windowState.windows;
    if (!items.some((w) => w.label === current))
      items = [...items, { label: current, root, title: '', file: null }];
    // Rust's root wins: it can be newer than the list (Open Other Folder…).
    items = items.map((w) => (w.label === current ? { ...w, root } : w));
    const capacity = this.capacity(items.length);
    const key = JSON.stringify([items, current, capacity]);
    if (key === this.windowsShown) return;
    this.windowsShown = key;
    const names = windowNames(items);
    const at = items.findIndex((w) => w.label === current);
    const [start, end] = visibleRange(items.length, at, capacity);
    const nodes: HTMLElement[] = [];
    const count = (n: number, text: string): void => {
      if (!n) return;
      const b = this.button(text, 'window.switch');
      b.classList.add('window-count');
      b.dataset.title = `${n} more window${n === 1 ? '' : 's'} — switch window`;
      nodes.push(b);
    };
    count(start, `‹ ${start}`);
    const several = items.length > 1;
    for (const w of items.slice(start, end)) {
      const mine = w.label === current;
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = 'window-item';
      b.classList.toggle('current', mine && several);
      b.textContent = names.get(w.label) ?? '';
      if (mine) b.setAttribute('aria-current', 'true');
      const where = w.root || w.file || 'Untitled';
      const what = mine ? (w.root ? 'reveal' : '') : 'switch to this window';
      b.title = [where, w.title, what].filter(Boolean).join(' — ');
      b.addEventListener('click', () => {
        if (!mine) this.o.focusWindow(w.label);
        else if (w.root) this.o.run('window.revealRoot');
      });
      nodes.push(b);
    }
    count(items.length - end, `${items.length - end} ›`);
    this.windowBar.replaceChildren(...nodes);
    // One window without a root: nothing to show (as before the bar).
    this.windowBar.hidden = !several && !root;
  }

  /** Window items that fit at their smallest in about a third of the bar. */
  private capacity(n: number): number {
    const width = this.bar.clientWidth;
    if (!width || n < 2) return n;
    const fontSize = parseFloat(getComputedStyle(this.bar).fontSize) || 12;
    // ~0.6 em per character, 12 px of padding, 2 px of gap.
    const item = MIN_ITEM_CH * fontSize * 0.6 + 14;
    const room = width / 3;
    if (n * item <= room) return n;
    const counts = 2 * (3 * fontSize * 0.6 + 14);
    return Math.max(1, Math.floor((room - counts) / item));
  }

  private span(className: string): HTMLElement {
    const el = document.createElement('span');
    el.className = className;
    this.bar.append(el);
    return el;
  }

  private button(label: string, command: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.textContent = label;
    b.addEventListener('click', () => this.o.run(command));
    b.addEventListener('mouseenter', () => {
      const key = this.o.keyFor(command);
      b.title = key ? `${b.dataset.title ?? label} (${key})` : (b.dataset.title ?? label);
    });
    b.dataset.title = TITLES[command] ?? label;
    return b;
  }
}
