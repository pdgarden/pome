/**
 * Status bar (EDITOR_SPEC §10), 24 px: window root folder, window count (when several), chord hint, cursor position, dirty /
 * read-only indicator, indentation, encoding, line endings, view switcher (Zen | Editor | Rich | Split | Preview), theme toggle. Items run commands;
 * more items come with their features. Buttons never take focus, so the
 * focused pane (and the `when` contexts) stay as they are.
 */
import type { View } from './layout';
import type { ThemeMode } from './theme';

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
  /** Root folder of the window (§4.1), absolute; `''` = none. */
  root: string;
  /** Windows of the process: an item when there are several (§4.1). */
  windows: number;
  /** `rich.enabled` (and a markdown tab): the Rich button is shown (RICH_SPEC §3). */
  richEnabled: boolean;
}

export interface StatusBarOptions {
  run: (command: string) => void;
  /** Shortcut shown in a tooltip, if any. */
  keyFor: (command: string) => string | undefined;
}

const VIEW_BUTTONS: [View, string, string][] = [
  ['editor', 'Editor', 'view.editor'],
  ['rich', 'Rich', 'view.rich'],
  ['split', 'Split', 'view.split'],
  ['preview', 'Preview', 'view.preview'],
];

const TITLES: Record<string, string> = {
  'theme.cycle': 'Cycle theme: auto → light → dark',
  'file.reopenWithEncoding': 'Reopen with encoding',
  'editor.changeIndentation': 'Indentation: spaces or tabs, size, convert',
  'file.toggleEol': 'Line endings: LF ↔ CRLF (applied on save)',
  'view.toggleScrollSync': 'Scroll the editor and the preview together',
  'window.switch': 'Switch window',
  'view.toggleZen': 'Zen: the text alone (Esc twice to leave)',
  'view.rich': 'Rich: the document rendered as you write',
};

/** Last component of a folder path (`/a/b/` → `b`). */
export function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? path;
}

const THEME_LABEL: Record<ThemeMode, string> = { auto: 'Auto', light: 'Light', dark: 'Dark' };

/** `Ln 12, Col 4`, or `3 selections`. */
export function positionText(s: Pick<StatusState, 'line' | 'col' | 'selections'>): string {
  return s.selections > 1 ? `${s.selections} selections` : `Ln ${s.line}, Col ${s.col}`;
}

export class StatusBar {
  private readonly root: HTMLButtonElement;
  private readonly windows: HTMLButtonElement;
  private readonly hint: HTMLElement;
  private readonly position: HTMLElement;
  private readonly fileState: HTMLElement;
  private readonly indentation: HTMLButtonElement;
  private readonly encoding: HTMLButtonElement;
  private readonly eol: HTMLButtonElement;
  private readonly viewButtons = new Map<View, HTMLButtonElement>();
  private readonly theme: HTMLButtonElement;
  private readonly sync: HTMLButtonElement;
  private shown = '';

  constructor(
    private readonly bar: HTMLElement,
    private readonly o: StatusBarOptions,
  ) {
    this.root = this.button('', 'window.revealRoot');
    this.root.classList.add('root');
    this.windows = this.button('', 'window.switch');
    this.windows.classList.add('windows');
    bar.append(this.root, this.windows);
    this.hint = this.span('item hint');
    bar.append(Object.assign(document.createElement('span'), { className: 'spacer' }));
    this.position = this.span('item position');
    this.fileState = this.span('item file-state');
    this.indentation = this.button('', 'editor.changeIndentation');
    this.encoding = this.button('', 'file.reopenWithEncoding');
    this.eol = this.button('', 'file.toggleEol');
    bar.append(this.indentation, this.encoding, this.eol);
    const views = document.createElement('span');
    views.className = 'views';
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', 'View');
    // Zen (§6) leads the views; the bar is hidden in Zen, so it only enters.
    const zenButton = this.button('Zen', 'view.toggleZen');
    zenButton.classList.add('zen');
    zenButton.setAttribute('aria-pressed', 'false');
    views.append(zenButton);
    for (const [view, label, command] of VIEW_BUTTONS) {
      const b = this.button(label, command);
      this.viewButtons.set(view, b);
      views.append(b);
    }
    bar.append(views);
    this.sync = this.button('', 'view.toggleScrollSync');
    bar.append(this.sync);
    this.theme = this.button('', 'theme.cycle');
    bar.append(this.theme);
    // Keep focus in the pane: clicks act without moving it.
    bar.addEventListener('mousedown', (e) => e.preventDefault());
  }

  update(s: StatusState): void {
    const key = JSON.stringify(s);
    if (key === this.shown) return;
    this.shown = key;
    this.root.textContent = s.root ? folderName(s.root) : '';
    this.root.hidden = !s.root;
    this.root.dataset.title = s.root ? `${s.root} — reveal` : '';
    this.windows.textContent = `⧉ ${s.windows} windows`;
    this.windows.hidden = s.windows < 2;
    this.hint.textContent = s.hint ?? '';
    this.position.textContent = positionText(s);
    this.fileState.textContent = s.readOnly ? '🔒 Read-only' : s.dirty ? '● Modified' : '';
    this.fileState.hidden = !s.readOnly && !s.dirty;
    this.indentation.textContent = s.indentation;
    this.indentation.hidden = s.view === 'preview';
    this.encoding.textContent = s.encoding;
    this.eol.textContent = s.eol;
    for (const [view, b] of this.viewButtons)
      b.setAttribute('aria-pressed', String(view === s.view));
    const rich = this.viewButtons.get('rich');
    if (rich) rich.hidden = !s.richEnabled;
    this.sync.textContent = `Sync: ${s.syncScroll ? 'On' : 'Off'}`;
    this.sync.setAttribute('aria-pressed', String(s.syncScroll));
    this.sync.hidden = s.view !== 'split';
    this.theme.textContent = `Theme: ${THEME_LABEL[s.theme]}`;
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
